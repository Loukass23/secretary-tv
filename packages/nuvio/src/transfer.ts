import type { NuvioClient } from "./http.ts";
import type { LibraryRow } from "./library.ts";
import { listProfiles, type Profile } from "./profiles.ts";
import { type ProgressRow, progressKey, type WatchedRow } from "./progress.ts";

// Copies one account's watch progress, watched history and library to another account, profile by profile
// (packages/nuvio/scripts/copy-account.ts). Rows are copied as the server stores them, not through the apps' slimmer
// types, so library descriptions, genres and art survive. Nothing is deleted: rows the target already has are left
// alone, and progress the target has watched more recently is not overwritten.

const WATCHED_PAGE = 1000;
const LIBRARY_PAGE = 500;
const PUSH_PROGRESS = 100;
const PUSH_WATCHED = 500;

export interface ProfileData {
  progress: ProgressRow[];
  watched: WatchedRow[];
  library: LibraryRow[];
}

export interface ProfilePlan {
  from: Profile;
  to: Profile;
  /** What the source has, and what of it the target is missing. */
  source: { progress: number; watched: number; library: number };
  copy: ProfileData;
}

export interface TransferPlan {
  profiles: ProfilePlan[];
  /** Source profiles with nowhere to go (no matching profile on the target and no mapping). */
  unmatched: Profile[];
}

const progressKeyOf = (r: ProgressRow) => r.progress_key || progressKey(r.content_id, r.season, r.episode);
const watchedKeyOf = (r: WatchedRow) => `${r.content_id}|${r.season ?? ""}|${r.episode ?? ""}`;
const libraryKeyOf = (r: LibraryRow) => `${r.content_type}|${r.content_id}`;

/** Only the fields the push RPCs take, so server-side columns (ids, user ids, timestamps) never go back. */
function cleanProgress(r: ProgressRow): ProgressRow {
  return {
    content_id: r.content_id,
    content_type: r.content_type,
    video_id: r.video_id || r.content_id,
    ...(r.season != null && r.episode != null ? { season: r.season, episode: r.episode } : {}),
    position: r.position ?? 0,
    duration: r.duration ?? 0,
    last_watched: r.last_watched,
  };
}

function cleanWatched(r: WatchedRow): WatchedRow {
  return {
    content_id: r.content_id,
    content_type: r.content_type,
    ...(r.title ? { title: r.title } : {}),
    ...(r.season != null ? { season: r.season } : {}),
    ...(r.episode != null ? { episode: r.episode } : {}),
    watched_at: r.watched_at,
  };
}

function cleanLibrary(r: LibraryRow): LibraryRow {
  const keep: (keyof LibraryRow)[] = [
    "content_id",
    "content_type",
    "name",
    "poster",
    "poster_shape",
    "background",
    "description",
    "release_info",
    "imdb_rating",
    "genres",
    "addon_base_url",
    "added_at",
  ];
  const out: Record<string, unknown> = {};
  for (const k of keep) if (r[k] !== undefined) out[k] = r[k];
  return out as unknown as LibraryRow;
}

/** Every watched row, page by page; stops if the server hands the same page back. */
async function pullAllWatched(c: NuvioClient, profile: number): Promise<WatchedRow[]> {
  const seen = new Map<string, WatchedRow>();
  for (let page = 1; page <= 200; page++) {
    const rows =
      (await c.rpc<WatchedRow[] | null>("sync_pull_watched_items", {
        p_profile_id: profile,
        p_page: page,
        p_page_size: WATCHED_PAGE,
      })) ?? [];
    const before = seen.size;
    for (const r of rows) if (r?.content_id) seen.set(watchedKeyOf(r), r);
    if (rows.length < WATCHED_PAGE || seen.size === before) break;
  }
  return [...seen.values()];
}

async function pullAllLibrary(c: NuvioClient, profile: number): Promise<LibraryRow[]> {
  const out: LibraryRow[] = [];
  for (let offset = 0; ; offset += LIBRARY_PAGE) {
    const page =
      (await c.rpc<LibraryRow[] | null>("sync_pull_library", { p_profile_id: profile, p_limit: LIBRARY_PAGE, p_offset: offset })) ?? [];
    out.push(...page.filter((r) => r?.content_id));
    if (page.length < LIBRARY_PAGE) return out;
  }
}

export async function readProfile(c: NuvioClient, profile: number): Promise<ProfileData> {
  const progress = ((await c.rpc<ProgressRow[] | null>("sync_pull_watch_progress", { p_profile_id: profile })) ?? []).filter(
    (r) => r?.content_id,
  );
  return { progress, watched: await pullAllWatched(c, profile), library: await pullAllLibrary(c, profile) };
}

/** What of `source` the target lacks. Progress counts as lacking when the target's row is older. */
export function missing(source: ProfileData, target: ProfileData): ProfileData {
  const targetProgress = new Map(target.progress.map((r) => [progressKeyOf(r), r.last_watched ?? 0]));
  const targetWatched = new Set(target.watched.map(watchedKeyOf));
  const targetLibrary = new Set(target.library.map(libraryKeyOf));
  return {
    progress: source.progress
      .filter((r) => (targetProgress.get(progressKeyOf(r)) ?? -1) < (r.last_watched ?? 0))
      .map(cleanProgress),
    watched: source.watched.filter((r) => !targetWatched.has(watchedKeyOf(r))).map(cleanWatched),
    library: source.library.filter((r) => !targetLibrary.has(libraryKeyOf(r))).map(cleanLibrary),
  };
}

/** "2:1,3:1" → {2→1, 3→1}. Throws on anything else. */
export function parseProfileMap(spec: string): Map<number, number> {
  const map = new Map<number, number>();
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d):(\d)$/.exec(part);
    if (!m) throw new Error(`bad profile mapping "${part}" (expected from:to, e.g. 2:1)`);
    map.set(Number(m[1]), Number(m[2]));
  }
  return map;
}

/** Reads both accounts and works out what each target profile is missing. Writes nothing. */
export async function planTransfer(
  from: NuvioClient,
  to: NuvioClient,
  mapping: ReadonlyMap<number, number> = new Map(),
  /** Source profiles to copy; all of them when absent. */
  only?: ReadonlySet<number>,
): Promise<TransferPlan> {
  const [allFrom, toProfiles] = await Promise.all([listProfiles(from), listProfiles(to)]);
  const fromProfiles = only ? allFrom.filter((p) => only.has(p.index)) : allFrom;
  const toByIndex = new Map(toProfiles.map((p) => [p.index, p]));
  const plan: TransferPlan = { profiles: [], unmatched: [] };
  const targetCache = new Map<number, ProfileData>();
  for (const src of fromProfiles) {
    const dest = toByIndex.get(mapping.get(src.index) ?? src.index);
    if (!dest) {
      plan.unmatched.push(src);
      continue;
    }
    const source = await readProfile(from, src.index);
    if (!targetCache.has(dest.index)) targetCache.set(dest.index, await readProfile(to, dest.index));
    const target = targetCache.get(dest.index)!;
    const copy = missing(source, target);
    // Two source profiles mapped onto one target: the second must not copy what the first already will.
    target.progress.push(...copy.progress);
    target.watched.push(...copy.watched);
    target.library.push(...copy.library);
    plan.profiles.push({
      from: src,
      to: dest,
      source: { progress: source.progress.length, watched: source.watched.length, library: source.library.length },
      copy,
    });
  }
  return plan;
}

async function inChunks<T>(rows: readonly T[], size: number, send: (chunk: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += size) await send(rows.slice(i, i + size));
}

/** Writes a plan to the target account: watched history and library first, progress last. */
export async function applyTransfer(to: NuvioClient, plan: TransferPlan, log: (line: string) => void = () => {}): Promise<void> {
  for (const p of plan.profiles) {
    const id = p.to.index;
    await inChunks(p.copy.watched, PUSH_WATCHED, (chunk) => to.rpc("sync_push_watched_items", { p_profile_id: id, p_items: chunk }));
    await inChunks(p.copy.library, LIBRARY_PAGE, (chunk) => to.rpc("sync_push_library_items", { p_profile_id: id, p_items: chunk }));
    await inChunks(p.copy.progress, PUSH_PROGRESS, (chunk) => to.rpc("sync_push_watch_progress", { p_profile_id: id, p_entries: chunk }));
    log(`  ${p.from.name} → ${p.to.name}: done`);
  }
}
