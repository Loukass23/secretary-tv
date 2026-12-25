import { stageOf } from "@secretary/nuvio/src/progress.ts";
import { currentOwner, readMine as readJson, sameOwner, storeFor, writeMine as writeJson } from "./owner.ts";
import { kindFor } from "./animeguard.ts";
import { hasAired } from "./episodes.ts";
import { stripSeasonSuffix } from "./cinemeta.ts";
import { mdblistStartOver } from "./mdblist-state.ts";
import { simklStartOver } from "./simkl.ts";
import type { CatalogType, Title, Video } from "./types.ts";

const EDGE_SEC = 5;
const MAX = 20;
/** Kept for each kind: more than is shown, as what is over or hardly begun is left out later (lib/going.ts). */
const KEEP = 40;
/** Within this many seconds of the end counts as finished. */
const FINISHED_SEC = EDGE_SEC * 6;
const ALL_TYPES: readonly CatalogType[] = ["movie", "series", "anime"];
const WATCHED_KEY = "sectv.watched.v1";
/** Watched episodes by title id, as `season:episode` keys, so they match across catalogs and devices. */
const EPISODES_KEY = "sectv.watched.episodes.v1";
/** Shows with every aired episode watched: their posters carry the tick, like a title watched whole. */
const CAUGHT_UP_KEY = "sectv.watched.caughtUp.v1";
/** When the next episode of a show that is caught up airs, where the catalog knows: from then on it is behind again. */
const BACK_KEY = "sectv.watched.backAt.v1";
/** When what is in progress was watched, by film id or `id|season:episode`; -1 for a mark nobody dates. */
const DATES_KEY = "sectv.watched.dates.v1";
const DATES_MAX = 300;

const keyFor = (type: CatalogType) => `sectv.${type}.resume.v2`;

export interface ResumeEntry {
  title: Title;
  /** Series only: the episode to continue with. */
  episode?: Pick<Video, "id" | "season" | "episode" | "name">;
  posSec: number;
  durSec: number;
  updated: number;
}

export interface UnifiedResumeEntry extends ResumeEntry {
  type: CatalogType;
}

export function loadWatchedIds(): string[] {
  const list = readJson<string[]>(WATCHED_KEY);
  return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
}

export function isTitleWatched(id: string): boolean {
  return loadWatchedIds().includes(id);
}

function setWatchedLocal(id: string, watched: boolean): void {
  const current = new Set(loadWatchedIds());
  if (watched) current.add(id);
  else current.delete(id);
  writeJson(WATCHED_KEY, [...current]);
  if (watched) noteDates({ [id]: Date.now() });
}

const loadDates = (): Record<string, number> => readJson<Record<string, number>>(DATES_KEY) ?? {};

function noteDates(more: Readonly<Record<string, number>>): void {
  const all = { ...loadDates(), ...more };
  const keys = Object.keys(all);
  if (keys.length > DATES_MAX) for (const k of keys.sort((a, b) => all[a] - all[b]).slice(0, keys.length - DATES_MAX)) delete all[k];
  writeJson(DATES_KEY, all);
}

const dateKey = (e: Pick<ResumeEntry, "title" | "episode">): string => (e.episode ? `${e.title.id}|${episodeKey(e.episode)}` : e.title.id);

/** What is known to be watched, for lib/going.ts: when, null for a mark without a date, undefined for not watched. */
export interface Marks {
  film(id: string): number | null | undefined;
  episode(id: string, ep: Pick<Video, "season" | "episode">): number | null | undefined;
  episodes(id: string): ReadonlySet<string>;
}

export function loadMarks(): Marks {
  const [films, all, dates] = [new Set(loadWatchedIds()), loadEpisodeMap(), loadDates()];
  const when = (key: string) => (dates[key] > 0 ? dates[key] : null);
  return {
    film: (id) => (films.has(id) ? when(id) : undefined),
    episode: (id, ep) => (all[id]?.includes(episodeKey(ep)) ? when(`${id}|${episodeKey(ep)}`) : undefined),
    episodes: (id) => new Set(all[id] ?? []),
  };
}

/** Changes only this TV's mark (an episode cleared on a show watched whole: the show is no longer watched here). */
export function setTitleWatchedHere(id: string, watched: boolean): void {
  if (id) setWatchedLocal(id, watched);
}

export function markTitleWatched(id: string, watched = true, type?: CatalogType): boolean {
  if (!id) return false;
  setWatchedLocal(id, watched);
  void remote?.watched(id, watched, type);
  // Watched is not in progress any more, here and wherever the profile watches.
  if (watched) void forgetProgress(id);
  for (const t of trackers) void t.watched(id, watched, type).catch(() => {});
  return watched;
}

/** `type` lets trackers that file movies and shows apart (Simkl) send it to the right list. */
export function toggleTitleWatched(id: string, type?: CatalogType): boolean {
  return markTitleWatched(id, !isTitleWatched(id), type);
}

export const episodeKey = (v: Pick<Video, "season" | "episode">): string => `${v.season}:${v.episode}`;

const own = storeFor(currentOwner);
/** The last read, for as long as what is stored is the same: 17,000 episodes took a Chromecast HD 13 ms each time. */
let episodesRead: { raw: string | null; map: Readonly<Record<string, string[]>> } = { raw: null, map: {} };

function loadEpisodeMap(): Readonly<Record<string, string[]>> {
  const raw = own.getItem(EPISODES_KEY);
  if (raw === episodesRead.raw) return episodesRead.map;
  const map: Record<string, string[]> = {};
  const m = readJson<Record<string, unknown>>(EPISODES_KEY);
  if (m && typeof m === "object" && !Array.isArray(m)) {
    for (const [id, keys] of Object.entries(m)) if (Array.isArray(keys)) map[id] = keys.filter((k): k is string => typeof k === "string");
  }
  episodesRead = { raw, map };
  return map;
}

/** The episodes of a title watched to the end, here or (after a sync) on another device. */
export function watchedEpisodes(titleId: string): ReadonlySet<string> {
  return new Set(loadEpisodeMap()[titleId] ?? []);
}

function loadCaughtUp(): string[] {
  const list = readJson<string[]>(CAUGHT_UP_KEY);
  return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
}

/** The first episode still to air, epoch ms; undefined when the catalog names none. */
export function nextAirs(videos: readonly Pick<Video, "season" | "released">[], now = Date.now()): number | undefined {
  const dates = videos.flatMap((v) => (v.season > 0 && v.released ? [Date.parse(v.released)] : [])).filter((t) => t > now);
  return dates.length ? Math.min(...dates) : undefined;
}

/**
 * Records whether a show is caught up, and when its next episode airs (`backAt`) where that is known; true when that
 * changed what its poster shows.
 */
export function setCaughtUp(id: string, yes: boolean, backAt?: number): boolean {
  const back = readJson<Record<string, number>>(BACK_KEY) ?? {};
  if ((yes ? backAt : undefined) !== back[id]) {
    if (yes && backAt) back[id] = backAt;
    else delete back[id];
    writeJson(BACK_KEY, back);
  }
  const all = new Set(loadCaughtUp());
  if (all.has(id) === yes) return false;
  if (yes) all.add(id);
  else all.delete(id);
  writeJson(CAUGHT_UP_KEY, [...all]);
  return true;
}

/** How much this TV has marked watched, for the profile page when no tracker gives numbers. */
export function watchedCounts(): { titles: number; episodes: number; caughtUp: number } {
  const eps = Object.values(loadEpisodeMap()).reduce((n, keys) => n + keys.length, 0);
  return { titles: loadWatchedIds().length, episodes: eps, caughtUp: loadCaughtUp().length };
}

/** The titles whose posters carry the tick: watched whole, or a show caught up with every aired episode. */
export function tickedIds(now = Date.now()): Set<string> {
  const back = readJson<Record<string, number>>(BACK_KEY) ?? {};
  return new Set([...loadWatchedIds(), ...loadCaughtUp().filter((id) => !(back[id] <= now))]);
}

/** Every aired episode (specials aside) is in `watched`, and there is at least one. Pure, so it is unit tested. */
export function isCaughtUp(videos: readonly Pick<Video, "season" | "episode" | "released">[], watched: ReadonlySet<string>, now = Date.now()): boolean {
  const aired = videos.filter((v) => v.season > 0 && hasAired(v as Video, now));
  return aired.length > 0 && aired.every((v) => watched.has(episodeKey(v)));
}

/**
 * Marks or clears episodes of a title on this TV. With `type`, trackers (Simkl) are told too; without it only this
 * TV changes (a sync bringing marks back, or the whole show marked, which trackers hear as one title).
 */
export function markEpisodesWatched(titleId: string, episodes: readonly Pick<Video, "season" | "episode">[], watched = true, type?: CatalogType): void {
  if (!titleId || !episodes.length) return;
  if (type) for (const t of trackers) void t.episodes?.(type, titleId, episodes, watched).catch(() => {});
  const all = { ...loadEpisodeMap() };
  const keys = new Set(all[titleId] ?? []);
  for (const v of episodes) {
    if (watched) keys.add(episodeKey(v));
    else keys.delete(episodeKey(v));
  }
  if (keys.size) all[titleId] = [...keys];
  else delete all[titleId];
  writeJson(EPISODES_KEY, all);
  // Only the one in progress needs its date; a whole season would push the others out.
  const going = ALL_TYPES.flatMap(loadResume).find((e) => e.title.id === titleId)?.episode;
  if (watched && going && episodes.some((v) => episodeKey(v) === episodeKey(going))) noteDates({ [`${titleId}|${episodeKey(going)}`]: Date.now() });
}

/** Two episode maps joined: an episode watched on either side stays watched. Pure, so it is unit tested. */
export function mergeEpisodeMaps(a: Readonly<Record<string, readonly string[]>>, b: Readonly<Record<string, readonly string[]>>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) out[id] = [...new Set([...(a[id] ?? []), ...(b[id] ?? [])])];
  return out;
}

export function badgeForResume(entry: {
  type: CatalogType;
  episode?: ResumeEntry["episode"];
  title?: Pick<Title, "year">;
  posSec?: number;
}): string {
  const kind = entry.type === "movie" ? "Film" : entry.type === "series" ? "Show" : "Anime";
  if (entry.episode) {
    const s = String(entry.episode.season).padStart(2, "0");
    const e = String(entry.episode.episode).padStart(2, "0");
    if (entry.posSec === 0) return `Next · S${s}E${e}`;
    return `${kind} · S${s}E${e}`;
  }
  if (entry.title?.year) return `${kind} · ${entry.title.year}`;
  return kind;
}

export function toContinueTitle(entry: UnifiedResumeEntry): Title {
  const pct =
    entry.durSec > 0 && entry.posSec > EDGE_SEC ? Math.min(100, Math.max(4, Math.round((entry.posSec / entry.durSec) * 100))) : 0;
  return {
    ...entry.title,
    catalogType: entry.type,
    badge: badgeForResume(entry),
    progressPct: pct > 0 ? pct : undefined,
  };
}

export function loadResume(type: CatalogType): ResumeEntry[] {
  const all = readJson<ResumeEntry[]>(keyFor(type));
  return Array.isArray(all) ? all : [];
}

/**
 * Reads and merges local watch progress across Movies, Series, and Anime, newest first. An anime saved or synced as a
 * series is listed as Anime (the anime rule, animeguard.ts).
 */
export function loadAllResume(ids?: ReadonlySet<string>, max = MAX): UnifiedResumeEntry[] {
  const all: UnifiedResumeEntry[] = [];
  for (const stored of ALL_TYPES) {
    for (const entry of loadResume(stored)) if (entry?.title?.id) all.push({ ...entry, type: kindFor(stored, entry.title, ids) });
  }
  // One entry per title, the newest: the same id, or the same name ("Season 2" aside on a show), is the same title.
  const seen = new Set<string>();
  return all
    .sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
    .filter(({ type, title }) => {
      const name = (type === "movie" ? (title.name ?? "") : stripSeasonSuffix(title.name ?? "")).trim().toLowerCase();
      const keys = [`${type}:${title.id}`, `${type}:${name || title.id}`];
      if (keys.some((k) => seen.has(k))) return false;
      for (const k of keys) seen.add(k);
      return true;
    })
    .slice(0, max);
}

/**
 * The catalog home's Continue watching for one kind: the home opened from Secretary's Anime card lists anime only, never
 * a talk show (the kinds as `loadAllResume` gives them, after the anime rule).
 */
export const continueFor = (all: readonly UnifiedResumeEntry[], kind: CatalogType): UnifiedResumeEntry[] => all.filter((e) => e.type === kind);

/** Where to start: nothing in the first or last seconds, or when the duration is unknown. */
export function resumeStart(posSec: number, durSec: number): number {
  if (!(durSec > 0) || posSec <= EDGE_SEC || posSec >= durSec - EDGE_SEC) return 0;
  return posSec;
}

/** While it plays: the last 30 s, or the last 4% of anything over ten minutes, so a long credits roll counts as finished. */
export const isFinished = (posSec: number, durSec: number) =>
  durSec > 0 && (posSec >= durSec - FINISHED_SEC || (durSec >= 600 && posSec / durSec >= 0.96));

/** "16% watched · 38 min left" (or "1 h 51 min left") above a Resume button; empty when there is nothing to resume. */
export function resumeLabel(posSec: number, durSec: number): string {
  if (!resumeStart(posSec, durSec)) return "";
  const pct = Math.max(1, Math.min(99, Math.round((posSec / durSec) * 100)));
  const leftMin = Math.max(1, Math.round((durSec - posSec) / 60));
  const left = leftMin >= 60 ? `${Math.floor(leftMin / 60)} h ${leftMin % 60} min` : `${leftMin} min`;
  return `${pct}% watched · ${left} left`;
}

/** Newest first, one entry per title, finished titles dropped. Pure so it can be tested. */
export function upsert(list: readonly ResumeEntry[], entry: ResumeEntry, drop: boolean): ResumeEntry[] {
  const rest = list.filter((e) => e.title.id !== entry.title.id);
  return (drop ? rest : [entry, ...rest]).slice(0, KEEP);
}

/** Cuts text at a word boundary with an ellipsis, so a stored synopsis never ends mid-word. */
export function clipText(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max >> 1)).replace(/[\s,;:.-]+$/, "")}…`;
}

const slim = (t: Title): Title => ({
  id: t.id,
  name: t.name,
  year: t.year,
  rating: t.rating,
  poster: t.poster,
  background: t.background,
  ...(t.logo ? { logo: t.logo } : {}),
  ...(t.japanese ? { japanese: true } : {}),
  ...(t.description ? { description: clipText(t.description, 320) } : {}),
  ...(t.genre?.length ? { genre: t.genre.slice(0, 3) } : {}),
  ...(t.runtime ? { runtime: t.runtime } : {}),
});
const slimEpisode = (v: Video) => ({ id: v.id, season: v.season, episode: v.episode, name: v.name });

let serverBase = "";

/**
 * Where watch progress syncs when it is not the home server: Nuvio Cloud (lib/cloud.ts). One title per entry here;
 * the remote maps to and from its own rows.
 */
export interface ResumeRemote {
  /** Everything in progress on the profile, all kinds, newest first; null when it cannot be read. `known` gives
   *  the title fields this TV already has for an id. */
  pull(known: (id: string) => Title | undefined): Promise<UnifiedResumeEntry[] | null>;
  /** Saves entries; false when they did not reach it (they are sent again on the next sync). */
  push(entries: UnifiedResumeEntry[]): Promise<boolean>;
  /** A movie or episode was watched to the end: record it and clear its progress. */
  finished(type: CatalogType, title: Title, episode?: Pick<Video, "season" | "episode">): Promise<void>;
  watched(id: string, watched: boolean, type?: CatalogType): Promise<void>;
  /** Clears a title's progress, every episode of it; false when that did not get there. */
  forget?(id: string): Promise<boolean>;
  /** Titles watched whole and episodes watched (by title, `season:episode`), or null when they cannot be read. */
  pullWatched(): Promise<WatchedPull | null>;
}

export interface WatchedPull {
  titles: string[];
  episodes: Record<string, string[]>;
  /** Shows with every aired episode watched, and ones with aired episodes still to watch. */
  caughtUp?: string[];
  behind?: string[];
  /** When, by film id or `id|season:episode`. */
  dates?: Record<string, number>;
}

/**
 * A watch tracker beside the sync backend (Simkl): told what plays and what was watched, and read for watched
 * history on each sync. It never holds Continue Watching. Every call fails soft.
 */
export interface ResumeTracker {
  /** Where playback is: playing (sent every save), paused, or stopped when the player closes. */
  progress(type: CatalogType, title: Title, episode: Pick<Video, "season" | "episode"> | undefined, posSec: number, durSec: number, state: "playing" | "paused" | "stopped"): void;
  finished(type: CatalogType, title: Title, episode?: Pick<Video, "season" | "episode">): Promise<void>;
  watched(id: string, watched: boolean, type?: CatalogType): Promise<void>;
  /** Episodes marked or cleared by hand (one, or a season). */
  episodes?(type: CatalogType, titleId: string, episodes: readonly Pick<Video, "season" | "episode">[], watched: boolean): Promise<void>;
  /** Taken off Continue watching by hand. */
  forget?(entry: UnifiedResumeEntry): Promise<void>;
  pullWatched(): Promise<WatchedPull | null>;
}

let trackers: readonly ResumeTracker[] = [];

export function setResumeTrackers(list: readonly ResumeTracker[]): void {
  trackers = list;
}

/** The player reports where it is; trackers decide what to send. */
export function reportPlayback(
  type: CatalogType,
  title: Title,
  episode: Pick<Video, "season" | "episode"> | undefined,
  posSec: number,
  durSec: number,
  state: "playing" | "paused" | "stopped",
): void {
  for (const t of trackers) {
    try {
      t.progress(type, title, episode, posSec, durSec, state);
    } catch {
      // A tracker never stops playback.
    }
  }
}

/** Pulls every tracker's watched history into this TV's watched lists. */
async function pullTrackers(): Promise<void> {
  const still = sameOwner();
  for (const t of trackers) {
    const w = await t.pullWatched().catch(() => null);
    if (!still()) return;
    if (!w) continue;
    writeJson(WATCHED_KEY, [...new Set([...loadWatchedIds(), ...w.titles])]);
    writeJson(EPISODES_KEY, mergeEpisodeMaps(loadEpisodeMap(), w.episodes));
    for (const id of w.caughtUp ?? []) setCaughtUp(id, true);
    for (const id of w.behind ?? []) setCaughtUp(id, false);
    takeDates(w.dates);
  }
}

let remote: ResumeRemote | null = null;
const LAST_SYNC = "sectv.resume.lastSync";
/** The whole watched history, thousands of rows for some, is read at most this often; the sync runs on every return home. */
const WATCHED_EVERY_MS = 15 * 60_000;
const LAST_WATCHED = "sectv.resume.lastWatched";

export function setResumeRemote(r: ResumeRemote | null): void {
  remote = r;
}

/** Another account or profile took over this TV's app: its lists start from the cloud, not from the last one's. */
export function clearLocalResume(): void {
  for (const type of ALL_TYPES) writeJson(keyFor(type), []);
  writeJson(WATCHED_KEY, []);
  writeJson(EPISODES_KEY, {});
  writeJson(CAUGHT_UP_KEY, []);
  writeJson(BACK_KEY, {});
  writeJson(DATES_KEY, {});
  writeJson(LAST_SYNC, 0);
  writeJson(LAST_WATCHED, 0);
  // Simkl only sends changes: without this, the history just cleared would never come back.
  simklStartOver();
  mdblistStartOver();
}

/**
 * The cloud's list is the truth for everything up to the last sync; entries saved here since then (not yet known to
 * have reached it) win when they are newer. Pure so it can be tested.
 */
export function mergeWithCloud(
  local: readonly ResumeEntry[],
  cloudList: readonly ResumeEntry[],
  lastSync: number,
): ResumeEntry[] {
  return mergeResume(local.filter((e) => (e.updated ?? 0) > lastSync), cloudList);
}

export function setResumeServer(url: string): void {
  serverBase = url.replace(/\/$/, "");
}

/** Merges local and server resume lists by title name/id, keeping the newer `updated` timestamp. */
export function mergeResume(local: readonly ResumeEntry[], remote: readonly ResumeEntry[]): ResumeEntry[] {
  const byKey = new Map<string, ResumeEntry>();
  for (const e of [...remote, ...local]) {
    if (!e?.title?.id) continue;
    const key = (e.title.name || e.title.id).trim().toLowerCase() || e.title.id;
    const prev = byKey.get(key);
    if (!prev || (e.updated ?? 0) >= (prev.updated ?? 0)) byKey.set(key, e);
  }
  return [...byKey.values()].sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0)).slice(0, KEEP);
}

export async function pushResume(
  type: CatalogType,
  list: readonly ResumeEntry[],
  base = serverBase,
  f: typeof fetch = fetch,
): Promise<void> {
  if (!base) return;
  try {
    await f(`${base}/resume/${type}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(list),
    });
  } catch {
    // Offline or server unreachable; localStorage still holds the state.
  }
}

export async function syncResume(
  type: CatalogType,
  base = serverBase,
  f: typeof fetch = fetch,
): Promise<ResumeEntry[]> {
  const local = loadResume(type);
  if (!base) return local;
  try {
    const res = await f(`${base}/resume/${type}`);
    if (!res.ok) return local;
    const { items = [] } = (await res.json()) as { items?: ResumeEntry[] };
    const merged = mergeResume(local, items);
    writeJson(keyFor(type), merged);
    if (local.length > 0 && JSON.stringify(merged) !== JSON.stringify(items)) {
      void pushResume(type, merged, base, f);
    }
    return merged;
  } catch {
    return local;
  }
}

/**
 * Syncs watch progress across all categories (movie, series, anime) with `/resume` on the server,
 * persists each category locally, and returns the unified cross-category list sorted by `updated`.
 */
export async function syncAllResume(
  base = serverBase,
  f: typeof fetch = fetch,
): Promise<UnifiedResumeEntry[]> {
  const still = sameOwner();
  await pullTrackers();
  if (!still()) return loadAllResume();
  if (remote) return syncWithRemote(remote);
  if (!base) return loadAllResume();
  try {
    const res = await f(`${base}/resume`);
    if (!res.ok) return loadAllResume();
    const { items = [] } = (await res.json()) as { items?: UnifiedResumeEntry[] };
    for (const type of ALL_TYPES) {
      const remoteOfType = items
        .filter((e) => e?.type === type)
        .map(({ type: _t, ...rest }) => rest);
      const local = loadResume(type);
      const merged = mergeResume(local, remoteOfType);
      writeJson(keyFor(type), merged);
      if (local.length > 0 && JSON.stringify(merged) !== JSON.stringify(remoteOfType)) {
        void pushResume(type, merged, base, f);
      }
    }
    return loadAllResume();
  } catch {
    return loadAllResume();
  }
}

/** Keeps the dates that matter: of what is in progress, where they are newer. */
function takeDates(given: Readonly<Record<string, number>> = {}): void {
  const known = loadDates();
  const more = ALL_TYPES.flatMap(loadResume).map(dateKey).filter((k) => given[k] > (known[k] ?? 0));
  if (more.length) noteDates(Object.fromEntries(more.map((k) => [k, given[k]])));
}

/** The marks on what is in progress that have no date yet. */
function undated(): string[] {
  const [marks, dates] = [loadMarks(), loadDates()];
  return ALL_TYPES.flatMap(loadResume)
    .filter((e) => (e.episode ? marks.episode(e.title.id, e.episode) : marks.film(e.title.id)) === null && !(dateKey(e) in dates))
    .map(dateKey);
}

async function syncWithRemote(r: ResumeRemote): Promise<UnifiedResumeEntry[]> {
  // What comes back after a switch belongs to the profile that asked: it is dropped, and read again on its return.
  const still = sameOwner();
  const startedAt = Date.now();
  const lastSync = readJson<number>(LAST_SYNC) ?? 0;
  const known = new Map<string, Title>();
  for (const type of ALL_TYPES) for (const e of loadResume(type)) if (e?.title?.id) known.set(e.title.id, e.title);
  const items = await r.pull((id) => known.get(id));
  if (!items || !still()) return loadAllResume();
  const pending: UnifiedResumeEntry[] = [];
  for (const type of ALL_TYPES) {
    const local = loadResume(type);
    pending.push(...local.filter((e) => (e.updated ?? 0) > lastSync).map((e) => ({ ...e, type })));
    const fromCloud = items.filter((e) => e.type === type).map(({ type: _t, ...rest }) => rest);
    writeJson(keyFor(type), mergeWithCloud(local, fromCloud, lastSync));
  }
  const due = !(startedAt - (readJson<number>(LAST_WATCHED) ?? 0) < WATCHED_EVERY_MS);
  const watched = due || undated().length ? await r.pullWatched() : null;
  if (!still()) return loadAllResume();
  if (watched) {
    writeJson(LAST_WATCHED, startedAt);
    writeJson(WATCHED_KEY, [...new Set([...loadWatchedIds(), ...watched.titles])]);
    writeJson(EPISODES_KEY, mergeEpisodeMaps(loadEpisodeMap(), watched.episodes));
    takeDates(watched.dates);
    noteDates(Object.fromEntries(undated().map((k) => [k, -1])));
  }
  if ((await r.push(pending)) && still()) writeJson(LAST_SYNC, startedAt);
  return loadAllResume();
}

export interface HandoffResult {
  title: Title;
  autoPlay: boolean;
}

export async function consumeHandoff(
  type: CatalogType,
  base = serverBase,
  f: typeof fetch = fetch,
): Promise<HandoffResult | null> {
  if (!base) return null;
  try {
    const res = await f(`${base}/handoff/${type}`);
    if (!res.ok) return null;
    const { title = null, autoPlay = false } = (await res.json()) as {
      title?: Title | null;
      autoPlay?: boolean;
    };
    return title?.id ? { title, autoPlay: Boolean(autoPlay) } : null;
  } catch {
    return null;
  }
}

/** What was last played to its end, until it plays again: the player saves on through the credits. */
let over = "";

/**
 * Saves where the viewer is. A finished movie is dropped and marked watched; a finished episode
 * moves the entry to `next` at 0:00 (or drops it, the show being caught up, when it was the last one).
 * Hardly begun (lib/going.ts), nothing is saved: what was there before stays. `leaving`: the player closes, which
 * counts as finished a little earlier, from the last tenth or the credits (`creditsSec`). True when it was finished.
 */
export function saveProgress(
  type: CatalogType,
  title: Title,
  episode: Video | undefined,
  posSec: number,
  durSec: number,
  next?: Video | null,
  { leaving = false, creditsSec }: { leaving?: boolean; creditsSec?: number | null } = {},
): boolean {
  const list = loadResume(type);
  // The player reports 0 while the duration is unknown: keep what was saved rather than losing the progress bar.
  const prev = list.find((e) => e.title.id === title.id);
  if (!(durSec > 0) && prev && prev.episode?.id === episode?.id && posSec > 0) durSec = prev.durSec;
  const finished = isFinished(posSec, durSec) || (leaving && (stageOf(posSec, durSec) === "done" || (creditsSec != null && creditsSec > 0 && posSec >= creditsSec)));
  const playing = `${type}|${title.id}|${episode?.id ?? ""}`;
  if (finished && over === playing) return true;
  over = finished ? playing : "";
  if (!finished && stageOf(posSec, durSec) === "barely") return false;
  let entry: ResumeEntry = {
    title: slim(title),
    episode: episode && slimEpisode(episode),
    posSec,
    durSec,
    updated: Date.now(),
  };
  let drop = false;
  if (finished && episode) markEpisodesWatched(title.id, [episode]);
  if (finished) {
    if (episode && next) {
      entry = { ...entry, episode: slimEpisode(next), posSec: 0, durSec: 0 };
    } else {
      drop = true;
      // The last one there is, not the last one there will be: a new episode brings the show back.
      if (episode) setCaughtUp(title.id, true);
      else setWatchedLocal(title.id, true);
    }
  } else {
    // Watched before, some time or other, and playing again: in progress from here on.
    const marks = loadMarks();
    if ((episode ? marks.episode(title.id, episode) : marks.film(title.id)) === null) noteDates({ [dateKey(entry)]: entry.updated - 1 });
  }
  const nextList = upsert(list, entry, drop);
  writeJson(keyFor(type), nextList);
  if (finished) for (const t of trackers) void t.finished(type, slim(title), episode).catch(() => {});
  if (!remote) {
    void pushResume(type, nextList);
    return finished;
  }
  // The next episode first, so the title never drops out of Continue Watching on other devices.
  const r = remote;
  void (async () => {
    if (!drop) await r.push([{ ...entry, type }]);
    if (finished) await r.finished(type, slim(title), episode);
  })();
  return finished;
}

/** The list without a title's entries (every episode of it is one entry per title). Pure, so it is unit tested. */
export const withoutTitle = (list: readonly ResumeEntry[], id: string): ResumeEntry[] => list.filter((e) => e.title.id !== id);

/** Takes a title off Continue Watching on this device (the catalog's own stores, and the server's when one is set). */
export function removeResume(id: string): void {
  for (const type of ALL_TYPES) {
    const list = loadResume(type);
    const next = withoutTitle(list, id);
    if (next.length === list.length) continue;
    writeJson(keyFor(type), next);
    void pushResume(type, next);
  }
}

/** Takes a title off Continue watching everywhere it is kept; false when the profile's own copy may still be there. */
export async function forgetProgress(id: string): Promise<boolean> {
  const entry = loadAllResume(undefined, Infinity).find((e) => e.title.id === id);
  removeResume(id);
  if (entry) for (const t of trackers) void t.forget?.(entry).catch(() => {});
  return (await remote?.forget?.(id).catch(() => false)) ?? true;
}
