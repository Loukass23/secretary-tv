import type { SimklClient } from "./client.ts";

export type Kind = "movie" | "show" | "anime";

/** Simkl's ids for a title, from the catalog's own id (IMDb `tt…`, `tmdb:…`, `kitsu:…`, `mal:…`). */
export type SimklIds = Partial<Record<"imdb" | "tmdb" | "kitsu" | "mal" | "simkl", string | number>>;

export function toIds(id: string): SimklIds | null {
  if (/^tt\d+$/.test(id)) return { imdb: id };
  const m = /^(tmdb|kitsu|mal|simkl):(\d+)$/.exec(id);
  if (!m) return null;
  return { [m[1]]: Number(m[2]) } as SimklIds;
}

/** The catalog id back from Simkl's ids, in the order the catalog prefers. */
export function fromIds(ids: SimklIds | undefined, kind: Kind): string | null {
  if (!ids) return null;
  if (kind === "anime" && ids.kitsu) return `kitsu:${ids.kitsu}`;
  if (ids.imdb && /^tt\d+$/.test(String(ids.imdb))) return String(ids.imdb);
  if (ids.tmdb) return `tmdb:${ids.tmdb}`;
  if (ids.kitsu) return `kitsu:${ids.kitsu}`;
  return null;
}

export interface Played {
  id: string;
  kind: Kind;
  title?: string;
  season?: number;
  episode?: number;
}

/** The body Simkl's history and scrobble calls take for one movie or episode. */
export function itemBody(p: Played): Record<string, unknown> | null {
  const ids = toIds(p.id);
  if (!ids) return null;
  if (p.kind === "movie") return { movie: { title: p.title, ids } };
  const show = { title: p.title, ids };
  if (p.season == null || p.episode == null) return { show };
  return { show, episode: { season: p.season, number: p.episode } };
}

/** History add/remove bodies group by kind: movies, shows (with seasons and episodes). */
export function historyBody(items: readonly Played[], at = new Date()): Record<string, unknown[]> {
  const movies: unknown[] = [];
  const shows = new Map<string, { title?: string; ids: SimklIds; seasons: Map<number, number[]> }>();
  const watched_at = at.toISOString();
  for (const p of items) {
    const ids = toIds(p.id);
    if (!ids) continue;
    if (p.kind === "movie") {
      movies.push({ title: p.title, ids, watched_at });
      continue;
    }
    const s = shows.get(p.id) ?? { title: p.title, ids, seasons: new Map() };
    shows.set(p.id, s);
    if (p.season != null && p.episode != null) s.seasons.set(p.season, [...(s.seasons.get(p.season) ?? []), p.episode]);
  }
  const out: Record<string, unknown[]> = {};
  if (movies.length) out.movies = movies;
  if (shows.size) {
    out.shows = [...shows.values()].map((s) =>
      s.seasons.size
        ? { title: s.title, ids: s.ids, seasons: [...s.seasons].map(([number, eps]) => ({ number, episodes: eps.map((n) => ({ number: n, watched_at })) })) }
        : { title: s.title, ids: s.ids, watched_at },
    );
  }
  return out;
}

export const addHistory = (c: SimklClient, items: readonly Played[]) => c.call("/sync/history", { method: "POST", body: historyBody(items) });
export const removeHistory = (c: SimklClient, items: readonly Played[]) => c.call("/sync/history/remove", { method: "POST", body: historyBody(items) });

export type ScrobbleState = "start" | "pause" | "stop";

/** Tells Simkl what is playing; `stop` at 80 % or more marks it watched there. */
export async function scrobble(c: SimklClient, state: ScrobbleState, p: Played, progress: number): Promise<void> {
  const body = itemBody(p);
  if (!body) return;
  await c.call(`/scrobble/${state}`, { method: "POST", body: { ...body, progress: Math.round(Math.max(0, Math.min(100, progress)) * 100) / 100 } });
}

interface AllItemsEntry {
  status?: string;
  movie?: { ids?: SimklIds };
  show?: { ids?: SimklIds };
  seasons?: { number?: number; episodes?: { number?: number }[] }[];
  total_episodes_count?: number;
  watched_episodes_count?: number;
  not_aired_episodes_count?: number;
}

export interface WatchedPull {
  titles: string[];
  episodes: Record<string, string[]>;
  /** Shows with every aired episode watched (a running show can be caught up without being "completed"). */
  caughtUp: string[];
  /** Shows with aired episodes still to watch: a tick kept from before goes. */
  behind: string[];
}

/** Titles watched whole and episodes watched (`season:episode` by title), from Simkl's all-items lists. Pure. */
export function watchedFrom(lists: Partial<Record<"movies" | "shows" | "anime", AllItemsEntry[]>>): WatchedPull {
  const titles = new Set<string>();
  const episodes: Record<string, string[]> = {};
  const caughtUp = new Set<string>();
  const behind = new Set<string>();
  for (const e of lists.movies ?? []) {
    const id = fromIds(e.movie?.ids, "movie");
    if (id && e.status === "completed") titles.add(id);
  }
  for (const [key, kind] of [["shows", "show"], ["anime", "anime"]] as const) {
    for (const e of lists[key] ?? []) {
      const id = fromIds(e.show?.ids, kind);
      if (!id) continue;
      if (e.status === "completed") titles.add(id);
      const aired = (e.total_episodes_count ?? 0) - (e.not_aired_episodes_count ?? 0);
      if (aired > 0 && e.watched_episodes_count != null) (e.watched_episodes_count >= aired ? caughtUp : behind).add(id);
      const keys = (e.seasons ?? []).flatMap((s) => (s.episodes ?? []).filter((x) => x.number != null).map((x) => `${s.number ?? 1}:${x.number}`));
      if (keys.length) episodes[id] = [...new Set([...(episodes[id] ?? []), ...keys])];
    }
  }
  return { titles: [...titles], episodes, caughtUp: [...caughtUp], behind: [...behind] };
}

type ItemLists = Partial<Record<"movies" | "shows" | "anime", AllItemsEntry[]>>;

/** When each part of the account last changed, as `/sync/activities` answers it. Kept whole and sent back untouched. */
export interface Activities {
  all?: string;
  tv_shows?: Record<string, string | null | undefined>;
  anime?: Record<string, string | null | undefined>;
  movies?: Record<string, string | null | undefined>;
}

const LISTS = ["watching", "plantowatch", "hold", "completed", "dropped", "notinteresting"] as const;

/** Whether any watchlist moved between two snapshots; ratings, playback and settings alone do not count. */
export const listsMoved = (from: Activities, to: Activities): boolean =>
  (["tv_shows", "anime", "movies"] as const).some((kind) => LISTS.some((l) => (from[kind]?.[l] ?? null) !== (to[kind]?.[l] ?? null)));

export interface WatchedSync {
  /** What to pass as `since` next time. Store it only once `watched` has been taken in. */
  snapshot: Activities;
  /** Null when no watchlist changed since the last snapshot. */
  watched: WatchedPull | null;
}

/**
 * The watched history the way Simkl requires it (api.simkl.org/guides/sync): the activity timestamps first, then the
 * whole library once, then only what changed. Polling all-items without this check gets a client id suspended.
 * The timestamps are read before the lists, so a change made meanwhile comes with the next sync. Throws when any
 * call fails; the caller then keeps its old snapshot and nothing is missed.
 */
export async function syncWatched(c: SimklClient, since: Activities | null): Promise<WatchedSync> {
  const snapshot = (await c.call<Activities | null>("/sync/activities")) ?? {};
  // No activity at all: an account with nothing in it yet, so there is no library to read.
  if (!snapshot.all) return { snapshot, watched: null };
  const flags = "extended=full&episode_watched_at=yes";
  if (since?.all) {
    if (snapshot.all === since.all || !listsMoved(since, snapshot)) return { snapshot, watched: null };
    const changed = await c.call<ItemLists | null>(`/sync/all-items?date_from=${encodeURIComponent(since.all)}&${flags}`);
    return { snapshot, watched: watchedFrom(changed ?? {}) };
  }
  // One kind after the other: Simkl asks for no parallel pulls, and a large library may not fit in one answer.
  const lists: ItemLists = {};
  for (const kind of ["shows", "movies", "anime"] as const) {
    lists[kind] = (await c.call<ItemLists | null>(`/sync/all-items/${kind}?${flags}`))?.[kind] ?? [];
  }
  return { snapshot, watched: watchedFrom(lists) };
}

export interface SimklStats {
  name?: string;
  avatar?: string;
  /** Minutes watched, all kinds. */
  minutes: number;
  movies: number;
  episodes: number;
  shows: number;
}

type Status = "watching" | "completed" | "hold" | "dropped" | "plantowatch";
type Lists = { total_mins?: number } & Partial<Record<Status, { count?: number; watched_episodes_count?: number }>>;

interface StatsAnswer {
  total_mins?: number;
  movies?: Lists;
  tv?: Lists;
  anime?: Lists;
}

const STATUSES: readonly Status[] = ["watching", "completed", "hold", "dropped", "plantowatch"];

/** Pure: Simkl's stats answer summed into the numbers the profile page shows. */
export function statsFrom(a: StatsAnswer, user?: { name?: string; avatar?: string }): SimklStats {
  const n = (x?: number) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return {
    name: user?.name,
    avatar: user?.avatar,
    minutes: n(a.total_mins) || n(a.movies?.total_mins) + n(a.tv?.total_mins) + n(a.anime?.total_mins),
    movies: n(a.movies?.completed?.count),
    // Episodes watched on every list (a show on hold or dropped still had episodes watched); shows started or done.
    episodes: [a.tv, a.anime].reduce((sum, l) => sum + STATUSES.reduce((k, st) => k + n(l?.[st]?.watched_episodes_count), 0), 0),
    shows: [a.tv, a.anime].reduce((sum, l) => sum + n(l?.completed?.count) + n(l?.watching?.count) + n(l?.hold?.count), 0),
  };
}

export async function stats(c: SimklClient): Promise<SimklStats> {
  // Both are GETs: a POST to either is refused (settings with 403, stats as out of the token's scope).
  const me = await c.call<{ user?: { name?: string; avatar?: string }; account?: { id?: number } }>("/users/settings");
  const id = me?.account?.id;
  if (!id) return statsFrom({}, me?.user);
  return statsFrom((await c.call<StatsAnswer>(`/users/${id}/stats`)) ?? {}, me?.user);
}
