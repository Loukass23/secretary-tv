import type { Page, Preview } from "./lists.ts";

const API = "https://api.mdblist.com";

interface ShowIds {
  imdb?: string | null;
  tmdb?: number;
  tvdb?: number;
}
export interface MdbEpisode {
  last_watched_at?: string | null;
  episode?: { season?: number; number?: number; ids?: { tmdb?: number; tvdb?: number | null }; show?: { title?: string; ids?: ShowIds }; tvdb_ids?: { series?: number; season?: number; episode?: number } | null };
}
export interface MdbMovie {
  last_watched_at?: string | null;
  movie?: { title?: string; ids?: ShowIds };
}
export interface MdbShow {
  last_watched_at?: string | null;
  show?: { title?: string; ids?: ShowIds; total_aired_episodes?: number | null; watched_episodes?: number | null };
}
export interface MdbWatched {
  movies: MdbMovie[];
  shows: MdbShow[];
  episodes: MdbEpisode[];
}

export function createMdblist({ key, fetch: f = fetch }: { key: string; fetch?: typeof fetch }) {
  async function get<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const res = await f(`${API}${path}?${new URLSearchParams({ ...query, apikey: key })}`);
    // The address has the key in it, so only the path is named.
    if (!res.ok) throw new Error(`MDBList ${path} ${res.status}`);
    return (await res.json()) as T;
  }

  async function post<T>(path: string, body: unknown): Promise<T> {
    const res = await f(`${API}${path}?${new URLSearchParams({ apikey: key })}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`MDBList ${path} ${res.status}`);
    return (await res.json()) as T;
  }

  return {
    addWatched: (body: unknown) => post<Record<string, unknown>>("/sync/watched", body),
    pause: (body: unknown) => post<Record<string, unknown>>("/scrobble/pause", body),
    async watched(): Promise<MdbWatched> {
      const all: MdbWatched = { movies: [], shows: [], episodes: [] };
      let cursor: string | undefined;
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const r = await get<Partial<MdbWatched> & { pagination?: { next_cursor?: string | null } }>("/sync/watched", { limit: "1000", append_to_response: "tvdb", ...(cursor ? { cursor } : {}) });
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
    async watchlist(): Promise<Page> {
      type Item = { title?: string; imdb_id?: string; ids?: ShowIds; mediatype?: string; release_year?: number; poster?: string; description?: string };
      const r = await get<{ movies?: Item[]; shows?: Item[] }>("/watchlist/items", { limit: "1000", append_to_response: "poster,description" });
      const make = (type: Preview["type"]) => (x: Item) => preview(x.imdb_id ?? x.ids?.imdb, type, x.title, x.release_year, x.poster, undefined, x.description);
      return { items: [...(r.shows ?? []).flatMap(make("series")), ...(r.movies ?? []).flatMap(make("movie"))], end: true };
    },
    async watching(isAnime: (imdb: string) => boolean): Promise<Page> {
      type Item = { show?: { title?: string; year?: number; ids?: ShowIds; poster?: string } };
      const items: Item[] = [];
      for (let offset = 0; offset < 500; offset += 100) {
        const r = await get<{ items?: Item[] }>("/upnext", { limit: "100", offset: String(offset) });
        items.push(...(r.items ?? []));
        if ((r.items?.length ?? 0) < 100) break;
      }
      return { items: items.flatMap(({ show: s }) => (s?.ids?.imdb && isAnime(s.ids.imdb) ? preview(s.ids.imdb, "series", s.title, s.year, s.poster) : [])), end: true };
    },
  };
}
export type Mdblist = ReturnType<typeof createMdblist>;

/** MDBList gives TMDB picture paths, or whole addresses. */
const picture = (p: string | undefined, size: string) => (!p ? undefined : /^https:/.test(p) ? p : `https://image.tmdb.org/t/p/${size}${p}`);
function preview(id: string | null | undefined, type: Preview["type"], name?: string, year?: number, poster?: string, background?: string, description?: string): Preview[] {
  if (!id || !/^tt\d+$/.test(id) || !name) return [];
  const p = picture(poster, "w500");
  const b = picture(background, "w1280");
  return [{ id, type, name, ...(p ? { poster: p } : {}), ...(b ? { background: b } : {}), ...(description ? { description } : {}), ...(year ? { releaseInfo: String(year) } : {}) }];
}
