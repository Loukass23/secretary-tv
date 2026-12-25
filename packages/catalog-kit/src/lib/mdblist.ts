// MDBList on the TV (docs/mdblist.md): what plays is sent as it happens, what was watched elsewhere comes back, its
// watchlist is shown with My List, and its ratings go on title pages. The key is the profile's own, from Nuvio.
import { isImdb, type MdbEntries, MdblistError, type MdblistClient, type MdbListItem, type MdbMap, mdbMarks, mdbPicture, type MdbTarget, type Rating, ratingsOf, type TmdbEpisode, toTmdb } from "@secretary/mdblist";
import { stageOf } from "@secretary/nuvio/src/progress.ts";
import { fetchMeta } from "./cinemeta.ts";
import type { LibraryChange, LibraryEntry, LibraryRemote } from "./library.ts";
import { CURSOR, LAST_LIST, LAST_PULL, LAST_SYNC } from "./mdblist-state.ts";
import { kvNow } from "./owner.ts";
import type { ResumeTracker } from "./resume.ts";
import type { CatalogType, Video } from "./types.ts";

export { createMdblist } from "@secretary/mdblist";

/** A stop counts as watched from here, as on this TV (nuvio progress.ts stageOf). */
const DONE_PERCENT = 90;
const APP = "Secretary";
/** At most one look for changes this often: a free account has 1,000 requests a day, for everything that uses the key. */
const PULL_EVERY_MS = 15 * 60_000;
/** Read again from this much earlier: MDBList counts a show's episodes a moment after one is watched. */
const OVERLAP_MS = 10 * 60_000;
const RATINGS = "sectv.mdblist.ratings";
const RATINGS_MS = 7 * 86_400_000;
const RATINGS_MAX = 200;

type Numbered = Pick<Video, "season" | "episode">;
type VideosOf = (type: CatalogType, id: string) => Promise<readonly Numbered[] | undefined>;
const videosFromMeta: VideosOf = (type, id) => fetchMeta(type, id).then((t) => t?.videos);

const same = (a: { id: string; ep?: Numbered } | null, id: string, ep?: Numbered) => !!a && a.id === id && a.ep?.season === ep?.season && a.ep?.episode === ep?.episode;

/** A show's episodes by TMDB's numbers, which is what MDBList takes; empty when that is not certain. */
function createPlacer(c: MdblistClient, videosOf: VideosOf) {
  const shows = new Map<string, Promise<{ map: MdbMap | null; mine: readonly Numbered[] }>>();
  const look = async (type: CatalogType, id: string) => {
    const tmdb = (await c.title("show", id)).ids?.tmdb;
    if (!tmdb) throw new Error("MDBList does not place this show");
    const map = await c.tvdbMap(tmdb);
    return { map, mine: map ? ((await videosOf(type, id)) ?? []) : [] };
  };
  return async (type: CatalogType, id: string, eps: readonly Numbered[]): Promise<TmdbEpisode[]> => {
    let show = shows.get(id);
    if (!show) {
      show = look(type, id);
      shows.set(id, show);
      // Not known now: asked again the next time.
      show.catch(() => shows.delete(id));
    }
    const { map, mine } = await show;
    return eps.flatMap((e) => toTmdb(e, map, mine));
  };
}

const target = (id: string, ep?: TmdbEpisode): MdbTarget => (ep ? { show: { ids: ep.show ? { tmdb: ep.show } : { imdb: id }, season: ep.season, episode: ep.episode } } : { movie: { ids: { imdb: id } } });

/** Episodes as MDBList's history takes them, each one named: a season alone would mark all of it. Pure. */
export function episodeEntries(id: string, eps: readonly TmdbEpisode[], at?: string): MdbEntries {
  const shows = new Map<string, NonNullable<MdbEntries["shows"]>[number]>();
  for (const e of eps) {
    const key = String(e.show ?? id);
    let show = shows.get(key);
    if (!show) shows.set(key, (show = { ids: e.show ? { tmdb: e.show } : { imdb: id }, seasons: [] }));
    let season = show.seasons!.find((s) => s.number === e.season);
    if (!season) show.seasons!.push((season = { number: e.season, episodes: [] }));
    season.episodes!.push({ number: e.episode, ...(at ? { watched_at: at } : {}) });
  }
  return { shows: [...shows.values()] };
}

export interface MdblistTrackerOptions {
  now?: () => number;
  /** Settings › Accounts "Send what I watch". */
  sending?: () => boolean;
  videosOf?: VideosOf;
}

export function mdblistTracker(c: MdblistClient, { now = Date.now, sending = () => true, videosOf = videosFromMeta }: MdblistTrackerOptions = {}): ResumeTracker {
  // Made again for each profile (Secretary, startTrackers): what comes back late still lands with its own.
  const kv = kvNow();
  const place = createPlacer(c, videosOf);
  let current: { id: string; ep?: Numbered; type: CatalogType; pct: number } | null = null;
  let sent: "start" | "pause" | null = null;
  // One after the other: a stop must not overtake the start whose episode is still being placed.
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = (what: () => Promise<unknown>): Promise<void> => {
    const done = turn.then(what).then(
      () => kv.set(LAST_SYNC, now()),
      // 409: watched within the last day, and recorded then.
      (e) => void (e instanceof MdblistError && e.status === 409 ? undefined : console.warn("[mdblist]", e instanceof Error ? e.message : "failed")),
    );
    turn = done;
    return done;
  };
  const scrobble = (state: "start" | "pause" | "stop", p: { id: string; ep?: Numbered; type: CatalogType }, pct: number) =>
    inTurn(async () => {
      const [ep] = p.ep ? await place(p.type, p.id, [p.ep]) : [];
      if (p.ep && !ep) return;
      await c.scrobble(state, { ...target(p.id, ep), progress: Math.round(pct * 100) / 100, app_name: APP }, DONE_PERCENT);
    });
  const mark = (type: CatalogType, id: string, eps: readonly Numbered[], watched: boolean) =>
    inTurn(async () => {
      const placed = await place(type, id, eps);
      if (!placed.length) return;
      await (watched ? c.addWatched(episodeEntries(id, placed, new Date(now()).toISOString())) : c.removeWatched(episodeEntries(id, placed)));
    });
  return {
    progress(type, title, episode, posSec, durSec, state) {
      if (!sending() || !isImdb(title.id)) return;
      const pct = durSec > 0 ? Math.min(100, (posSec / durSec) * 100) : 0;
      if (current && !same(current, title.id, episode)) {
        void scrobble("stop", current, current.pct);
        current = null;
        sent = null;
      }
      if (!current) {
        // Only glanced at so far, or closed without having played: MDBList need not hear of it.
        if (state !== "playing" || stageOf(posSec, durSec) === "barely") return;
        current = { id: title.id, ep: episode, type, pct };
      }
      current.pct = pct;
      if (state === "stopped") {
        void scrobble("stop", current, pct);
        current = null;
        sent = null;
      } else if ((state === "playing" ? "start" : "pause") !== sent) {
        sent = state === "playing" ? "start" : "pause";
        void scrobble(sent, current, pct);
      }
    },
    async finished(type, title, episode) {
      if (!sending() || !isImdb(title.id)) return;
      if (same(current, title.id, episode)) {
        const p = current!;
        current = null;
        sent = null;
        return scrobble("stop", p, 100);
      }
      if (episode) return mark(type, title.id, [episode], true);
      return inTurn(() => c.addWatched({ movies: [{ ids: { imdb: title.id }, watched_at: new Date(now()).toISOString() }] }));
    },
    async watched(id, watched, type) {
      if (!sending() || !isImdb(id)) return;
      const entry = [{ ids: { imdb: id }, ...(watched ? { watched_at: new Date(now()).toISOString() } : {}) }];
      // Without the kind the id is a film's or a show's: MDBList leaves out the one it is not.
      const body: MdbEntries = { ...(type === undefined || type === "movie" ? { movies: entry } : {}), ...(type !== "movie" ? { shows: entry } : {}) };
      return inTurn(() => (watched ? c.addWatched(body) : c.removeWatched(body)));
    },
    async episodes(type, titleId, episodes, watched) {
      if (!sending() || !isImdb(titleId) || type === "movie" || !episodes.length) return;
      return mark(type, titleId, episodes, watched);
    },
    async forget(entry) {
      if (!sending() || !isImdb(entry.title.id)) return;
      return inTurn(async () => {
        const [ep] = entry.episode ? await place(entry.type, entry.title.id, [entry.episode]) : [];
        if (!entry.episode || ep) await c.clear({ ...target(entry.title.id, ep), app_name: APP });
      });
    },
    async pullWatched() {
      if (now() - (kv.get<number>(LAST_PULL) ?? 0) < PULL_EVERY_MS) return null;
      kv.set(LAST_PULL, now());
      try {
        const a = await c.activities();
        const cursor = kv.get<string>(CURSOR);
        const changed = [a.watched_at, a.season_watched_at, a.episode_watched_at].map((t) => (t ? Date.parse(t) : 0)).reduce((x, y) => Math.max(x, y), 0);
        const upTo = new Date((a.server_time ? Date.parse(a.server_time) : now()) - OVERLAP_MS).toISOString();
        const marks = cursor && changed <= Date.parse(cursor) ? null : mdbMarks(await c.watched(cursor ?? undefined));
        // The lists were cleared while this ran: these are only the changes, so the next one reads everything.
        if (!cursor || kv.get<string>(CURSOR)) kv.set(CURSOR, upTo);
        kv.set(LAST_SYNC, now());
        return marks;
      } catch (e) {
        console.warn("[mdblist]", e instanceof Error ? e.message : "failed");
        return null;
      }
    },
  };
}

/** MDBList's watchlist as entries of My List. Those without a date keep MDBList's order, after the others. Pure. */
export function watchlistEntries(list: { movies?: readonly MdbListItem[]; shows?: readonly MdbListItem[] }): LibraryEntry[] {
  const of = (type: CatalogType) => (x: MdbListItem, i: number): LibraryEntry[] => {
    const id = x.imdb_id ?? x.ids?.imdb;
    if (!isImdb(id) || !x.title) return [];
    const at = Date.parse(x.watchlist_at ?? x.added_at ?? "");
    const poster = mdbPicture(x.poster, "w500");
    return [{ type, addedAt: at > 0 ? at : -i, title: { id, name: x.title, year: x.release_year ? String(x.release_year) : "", rating: "", ...(poster ? { poster } : {}), ...(x.description ? { description: x.description } : {}) } }];
  };
  return [...(list.movies ?? []).flatMap(of("movie")), ...(list.shows ?? []).flatMap(of("series"))];
}

const listBody = (type: CatalogType, id: string): MdbEntries => (type === "movie" ? { movies: [{ ids: { imdb: id } }] } : { shows: [{ ids: { imdb: id } }] });

/** The watchlist beside My List (lib/library.ts). `language`: of its titles, as MDBList names it. */
export function mdblistWatchlist(c: MdblistClient, { now = Date.now, language = () => undefined }: { now?: () => number; language?: () => string | undefined } = {}): LibraryRemote {
  const kv = kvNow();
  return {
    async pull() {
      if (now() - (kv.get<number>(LAST_LIST) ?? 0) < PULL_EVERY_MS) return null;
      kv.set(LAST_LIST, now());
      return c.watchlistItems(language()).then(watchlistEntries, () => null);
    },
    async apply(changes: readonly LibraryChange[]) {
      // The last word on each title: added and taken off again is no news.
      const last = new Map<string, { op: "add" | "remove"; type: CatalogType }>();
      for (const ch of changes) last.set(ch.op === "add" ? ch.entry.title.id : ch.id, { op: ch.op, type: ch.op === "add" ? ch.entry.type : ch.type });
      try {
        for (const op of ["remove", "add"] as const) {
          const mine = [...last].filter(([id, ch]) => ch.op === op && isImdb(id)).map(([id, ch]) => listBody(ch.type, id));
          if (mine.length) await c.changeWatchlist(op, { movies: mine.flatMap((b) => b.movies ?? []), shows: mine.flatMap((b) => b.shows ?? []) });
        }
        return true;
      } catch (e) {
        // Refused for what it says: sending it again would only be refused again.
        return e instanceof MdblistError && e.status === 400;
      }
    },
  };
}

let ratings: MdblistClient | null = null;
/** Whose ratings title pages show; null for none. */
export const setRatings = (c: MdblistClient | null): void => {
  ratings = c;
};

/** Whether a title's page is to keep room for them: they come after the page shows. */
export const hasRatings = (id: string): boolean => ratings !== null && isImdb(id);

type KeptRatings = Record<string, { at: number; r: Rating[] }>;

/** A title's ratings, kept for a week; empty when there are none, or no key. */
export async function titleRatings(type: CatalogType, id: string, now = Date.now()): Promise<Rating[]> {
  const c = ratings;
  if (!c || !isImdb(id)) return [];
  const kv = kvNow();
  const have = kv.get<KeptRatings>(RATINGS)?.[id];
  if (have && now - have.at < RATINGS_MS) return have.r;
  try {
    const r = ratingsOf(await c.title(type === "movie" ? "movie" : "show", id));
    const all: KeptRatings = { ...kv.get<KeptRatings>(RATINGS), [id]: { at: now, r } };
    for (const old of Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(RATINGS_MAX)) delete all[old];
    kv.set(RATINGS, all);
    return r;
  } catch {
    return have?.r ?? [];
  }
}
