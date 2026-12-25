// MDBList's API (docs/mdblist.md), for the TV, Secretary Edge and the family manager. The key goes in the address, as
// MDBList takes it, so an address is never shown: errors name the path only.
const API = "https://api.mdblist.com";

export class MdblistError extends Error {
  readonly status: number;
  constructor(path: string, status: number) {
    super(`MDBList ${path} ${status}`);
    this.status = status;
  }
}

export interface MdbIds {
  imdb?: string | null;
  tmdb?: number;
  tvdb?: number | null;
}
export interface MdbEpisode {
  last_watched_at?: string | null;
  episode?: { season?: number; number?: number; ids?: { tmdb?: number; tvdb?: number | null }; show?: { title?: string; ids?: MdbIds }; tvdb_ids?: { series?: number; season?: number; episode?: number } | null };
}
export interface MdbMovie {
  last_watched_at?: string | null;
  movie?: { title?: string; ids?: MdbIds };
}
export interface MdbShow {
  last_watched_at?: string | null;
  show?: { title?: string; ids?: MdbIds; total_aired_episodes?: number | null; watched_episodes?: number | null };
}
export interface MdbWatched {
  movies: MdbMovie[];
  shows: MdbShow[];
  episodes: MdbEpisode[];
}
export interface MdbListItem {
  title?: string;
  imdb_id?: string;
  ids?: MdbIds;
  mediatype?: string;
  release_year?: number;
  poster?: string;
  description?: string;
  watchlist_at?: string;
  added_at?: string;
}
/** What plays: a film, or an episode by TMDB's numbers. */
export type MdbTarget = { movie: { ids: MdbIds } } | { show: { ids: MdbIds; season: number; episode: number } };
export interface MdbEntries {
  movies?: { ids: MdbIds; watched_at?: string }[];
  shows?: { ids: MdbIds; seasons?: { number: number; episodes?: { number: number; watched_at?: string }[] }[] }[];
}
export interface MdbTitle {
  title?: string;
  ids?: MdbIds;
  score?: number | null;
  ratings?: unknown;
}
export interface MdbMap {
  episodes?: { season: number; episode: number; tmdb_season: number; tmdb_episode: number; show_tmdb?: number; spans?: number }[];
  tvdb_only?: { season: number; episode: number }[];
}
/** The last change of each kind, ISO dates; `server_time` is MDBList's own clock. */
export type MdbActivities = Partial<Record<"watchlisted_at" | "watched_at" | "season_watched_at" | "episode_watched_at" | "server_time", string | null>>;

export interface MdblistOptions {
  key: string;
  fetch?: typeof fetch;
  now?: () => number;
}

export function createMdblist({ key, fetch: f = fetch, now = Date.now }: MdblistOptions) {
  // Over a limit, asking again would only be refused again: nothing is asked until the time MDBList gave is up.
  let closedUntil = 0;

  async function call<T>(path: string, query: Record<string, string>, init?: RequestInit): Promise<T> {
    if (now() < closedUntil) throw new MdblistError(path, 429);
    const res = await f(`${API}${path}?${new URLSearchParams({ ...query, apikey: key })}`, init);
    if (res.status === 429) closedUntil = now() + Math.min(86_400, Math.max(60, Number(res.headers.get("Retry-After")) || 0)) * 1000;
    if (!res.ok) throw new MdblistError(path, res.status);
    return (await res.json()) as T;
  }
  const get = <T>(path: string, query: Record<string, string> = {}) => call<T>(path, query);
  const post = <T = Record<string, unknown>>(path: string, body: unknown, query: Record<string, string> = {}) =>
    call<T>(path, query, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  return {
    get,
    /** Whether the key works, and whose it is. */
    user: () => get<{ username?: string; name?: string }>("/user"),
    activities: () => get<MdbActivities>("/sync/last_activities"),

    addWatched: (body: unknown) => post("/sync/watched", body),
    removeWatched: (body: unknown) => post("/sync/watched/remove", body),
    pause: (body: unknown) => post("/scrobble/pause", body),
    /** `minProgress`: from what percent a stop counts as watched. */
    scrobble: (state: "start" | "pause" | "stop", body: unknown, minProgress: number) => post(`/v2/scrobble/${state}`, body, { min_progress: String(minProgress) }),
    clear: (body: unknown) => post("/scrobble/clear", body),

    /** The whole history, or what was watched since an ISO date. */
    async watched(since?: string): Promise<MdbWatched> {
      const all: MdbWatched = { movies: [], shows: [], episodes: [] };
      let cursor: string | undefined;
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const r = await get<Partial<MdbWatched> & { pagination?: { next_cursor?: string | null } }>("/sync/watched", { limit: "1000", append_to_response: "tvdb", ...(since ? { since } : {}), ...(cursor ? { cursor } : {}) });
        all.movies.push(...(r.movies ?? []));
        all.shows.push(...(r.shows ?? []));
        all.episodes.push(...(r.episodes ?? []));
        cursor = r.pagination?.next_cursor ?? undefined;
        if (!cursor) return all;
        if (seen.has(cursor)) break;
        seen.add(cursor);
      }
      throw new Error("MDBList history did not end");
    },
    playback: () => get<Record<string, unknown>[]>("/sync/playback"),

    watchlistItems: (language?: string) =>
      get<{ movies?: MdbListItem[]; shows?: MdbListItem[] }>("/watchlist/items", { limit: "1000", append_to_response: "poster,description", ...(language ? { lang: language } : {}) }),
    changeWatchlist: (what: "add" | "remove", body: MdbEntries) => post(`/watchlist/items/${what}`, body),

    /** A title by its IMDb id, with the ratings of every source. */
    title: (kind: "movie" | "show", imdb: string) => get<MdbTitle>(`/imdb/${kind}/${imdb}/`),
    /** How a show's episodes sit in TheTVDB's order; null when both number them alike. */
    async tvdbMap(tmdb: number): Promise<MdbMap | null> {
      try {
        return await get<MdbMap>(`/shows/${tmdb}/tvdb-map`);
      } catch (e) {
        if (e instanceof MdblistError && e.status === 404) return null;
        throw e;
      }
    },
  };
}
export type MdblistClient = ReturnType<typeof createMdblist>;

/** MDBList gives TMDB picture paths, or whole addresses. */
export const mdbPicture = (p: string | undefined, size: string) => (!p ? undefined : /^https:/.test(p) ? p : `https://image.tmdb.org/t/p/${size}${p}`);
