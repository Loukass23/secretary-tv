import { kvNow, readMine as readJson, writeMine as writeJson } from "./owner.ts";
import {
  type Activities,
  addHistory,
  type Kind,
  type Played,
  removeHistory,
  scrobble,
  type ScrobbleState,
  type SimklClient,
  SimklError,
  type SimklStats,
  stats,
  syncWatched,
} from "@secretary/simkl";
import type { ResumeTracker } from "./resume.ts";
import type { CatalogType } from "./types.ts";

/** At most one check for changes this often; the sync runs on every return to the home. */
const PULL_EVERY_MS = 15 * 60_000;
const LAST_PULL = "sectv.simkl.lastPull";
/** Simkl's activity timestamps as of the last history this TV took in; without them the whole history is read. */
const SNAPSHOT = "sectv.simkl.snapshot";
const STATS = "sectv.simkl.stats";
const LAST_SYNC = "sectv.simkl.lastSync";

const kindOf = (type: CatalogType): Kind => (type === "movie" ? "movie" : type === "anime" ? "anime" : "show");

const percent = (pos: number, dur: number) => (dur > 0 ? (pos / dur) * 100 : 0);

const same = (a: Played | null, b: Played) => !!a && a.id === b.id && a.season === b.season && a.episode === b.episode;

/**
 * Simkl as a watch tracker (docs/simkl.md): scrobbles what plays (start, pause, stop; Simkl marks it watched past
 * 80 %), adds finished titles and toggled ones to the history, and brings the history back on sync.
 */
export function simklTracker(c: SimklClient, { now = Date.now }: { now?: () => number } = {}): ResumeTracker {
  // Made again for each profile (Secretary, startTrackers): what comes back late still lands with its own.
  const kv = kvNow();
  let current: Played | null = null;
  let sent: ScrobbleState | null = null;
  let lastPct = 0;
  const send = (state: ScrobbleState, p: Played, pct: number) => {
    sent = state;
    void scrobble(c, state, p, pct).catch(() => {});
  };
  return {
    progress(type, title, episode, posSec, durSec, state) {
      if (!c.signedIn()) return;
      const p: Played = { id: title.id, kind: kindOf(type), title: title.name, season: episode?.season, episode: episode?.episode };
      const pct = percent(posSec, durSec);
      // Closed, and nothing was playing for Simkl: it was over, and said so.
      if (!current && state === "stopped") return;
      if (!same(current, p)) {
        if (current && sent !== "stop") send("stop", current, lastPct);
        current = p;
        sent = null;
      }
      lastPct = pct;
      const want: ScrobbleState = state === "playing" ? "start" : state === "paused" ? "pause" : "stop";
      if (want !== sent && !(want === "pause" && sent === null)) send(want, p, pct);
      if (want === "stop") current = null;
    },
    async finished(type, title, episode) {
      if (!c.signedIn()) return;
      const p: Played = { id: title.id, kind: kindOf(type), title: title.name, season: episode?.season, episode: episode?.episode };
      // Playing to the end: the scrobble's stop at 100 % records it, so it is not added twice.
      if (same(current, p)) {
        send("stop", p, 100);
        current = null;
        return;
      }
      await addHistory(c, [p]);
      kv.set(LAST_SYNC, now());
    },
    async watched(id, watched, type) {
      if (!c.signedIn()) return;
      // Without the kind, an IMDb id may be a film or a show: Simkl ignores the list it is not on.
      const kinds: Kind[] = type ? [kindOf(type)] : id.startsWith("kitsu:") ? ["anime"] : ["movie", "show"];
      await (watched ? addHistory : removeHistory)(c, kinds.map((kind) => ({ id, kind })));
      kv.set(LAST_SYNC, now());
    },
    async episodes(type, titleId, episodes, watched) {
      if (!c.signedIn() || type === "movie" || !episodes.length) return;
      const items: Played[] = episodes.map((v) => ({ id: titleId, kind: kindOf(type), season: v.season, episode: v.episode }));
      await (watched ? addHistory : removeHistory)(c, items);
      kv.set(LAST_SYNC, now());
    },
    async pullWatched() {
      if (!c.signedIn()) return null;
      const last = kv.get<number>(LAST_PULL) ?? 0;
      if (now() - last < PULL_EVERY_MS) return null;
      try {
        const since = kv.get<Activities>(SNAPSHOT);
        const { snapshot, watched } = await syncWatched(c, since);
        kv.set(LAST_PULL, now());
        kv.set(LAST_SYNC, now());
        // The lists were cleared while this ran: these are only the changes, so the next sync must read everything.
        if (since && !kv.get<Activities>(SNAPSHOT)) return watched;
        kv.set(SNAPSHOT, snapshot);
        return watched;
      } catch (e) {
        // Over a limit: asking again on the next return home would only extend it.
        if (e instanceof SimklError && e.status === 429) kv.set(LAST_PULL, now());
        return null;
      }
    },
  };
}

/** Makes the next sync ask Simkl for changes without waiting (Settings › Accounts › Sync now). */
export function simklPullSoon(): void {
  writeJson(LAST_PULL, 0);
}

/** Makes the next sync read the whole history: another account signed in, or this TV's watched lists were cleared. */
export function simklStartOver(): void {
  writeJson(SNAPSHOT, null);
  writeJson(LAST_PULL, 0);
}

export function simklLastSync(): number {
  return readJson<number>(LAST_SYNC) ?? 0;
}

/** The viewer's Simkl numbers for the profile page, kept for a day; the cached ones while offline. */
export async function simklStats(c: SimklClient, { now = Date.now }: { now?: () => number } = {}): Promise<SimklStats | null> {
  const kv = kvNow();
  const cached = kv.get<{ at: number; stats: SimklStats }>(STATS);
  if (!c.signedIn()) return null;
  if (cached && now() - cached.at < 86_400_000) return cached.stats;
  try {
    const s = await stats(c);
    kv.set(STATS, { at: now(), stats: s });
    return s;
  } catch {
    return cached?.stats ?? null;
  }
}

/** Signing out forgets the token and what this TV kept from the account. */
export function simklSignOut(c: SimklClient): void {
  c.setToken(null);
  simklStartOver();
  writeJson(LAST_SYNC, 0);
  writeJson(STATS, null);
}
