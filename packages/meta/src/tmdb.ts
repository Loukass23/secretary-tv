import { createCached, MetaError, TTL } from "./http.ts";

export const TMDB_API = "https://api.themoviedb.org/3";
const IMAGE = "https://image.tmdb.org/t/p";
export const image = (path: string | null | undefined, size: string) => (path ? `${IMAGE}/${size}${path}` : undefined);

export interface TmdbItem {
  id: number;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
}

export type TmdbKind = "movie" | "tv";
type Params = Record<string, string | number>;

export function createTmdb({ key, cached, fetch: f }: { key: string; cached: ReturnType<typeof createCached>; fetch: typeof fetch }) {
  // The long "read access token" goes in a header, the short v3 key in the address.
  const bearer = key.startsWith("ey");

  async function ask<T>(path: string, params: Params): Promise<T> {
    const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    if (!bearer) q.set("api_key", key);
    for (let again = true; ; again = false) {
      let res: Response;
      try {
        res = await f(`${TMDB_API}${path}?${q}`, { headers: { accept: "application/json", ...(bearer ? { authorization: `Bearer ${key}` } : {}) } });
      } catch {
        throw new MetaError("TMDB", 0);
      }
      if (res.ok) return (await res.json()) as T;
      const wait = Number(res.headers.get("retry-after"));
      if (res.status !== 429 || !again || !(wait <= 5)) throw new MetaError("TMDB", res.status);
      await new Promise((r) => setTimeout(r, Math.max(1, wait) * 1000));
    }
  }
  const get = <T>(path: string, params: Params, ttl: number) => cached<T>(`tmdb:${path}?${new URLSearchParams(Object.entries(params).map(([k, v]): [string, string] => [k, String(v)]).sort())}`, ttl, () => ask<T>(path, params));

  return {
    get,
    page: (path: string, params: Params) => get<{ results?: TmdbItem[]; total_pages?: number }>(path, params, TTL.list),
    /** The title's IMDb id, the one streams are found by; null when TMDB has none. */
    imdbOf: async (kind: TmdbKind, id: number): Promise<string | null> => {
      const x = await cached(`imdb:${kind}:${id}`, TTL.name, async () => (await ask<{ imdb_id?: string | null }>(`/${kind}/${id}/external_ids`, {})).imdb_id ?? null);
      return x && /^tt\d+$/.test(x) ? x : null;
    },
    /** Its IMDb id and its ratings in the US, France and Britain. No such title: neither. */
    ratingsOf: (kind: TmdbKind, id: number): Promise<{ imdb: string | null; ratings: Record<string, string[]> }> =>
      cached(`ratings:${kind}:${id}`, TTL.title, async () => {
        type By = { results?: { iso_3166_1: string; rating?: string; release_dates?: { certification?: string }[] }[] };
        let x: { content_ratings?: By; release_dates?: By; external_ids?: { imdb_id?: string | null } };
        try {
          x = await ask(`/${kind}/${id}`, { append_to_response: `${kind === "tv" ? "content_ratings" : "release_dates"},external_ids` });
        } catch (e) {
          if (e instanceof MetaError && e.status === 404) return { imdb: null, ratings: {} };
          throw e;
        }
        const ratings: Record<string, string[]> = {};
        for (const r of (x.content_ratings ?? x.release_dates)?.results ?? []) {
          if (!["US", "FR", "GB"].includes(r.iso_3166_1)) continue;
          const all = [r.rating, ...(r.release_dates ?? []).map((d) => d.certification)].flatMap((c) => (c?.trim() ? [c.trim()] : []));
          ratings[r.iso_3166_1] = [...new Set([...(ratings[r.iso_3166_1] ?? []), ...all])];
        }
        const imdb = x.external_ids?.imdb_id;
        return { imdb: imdb && /^tt\d+$/.test(imdb) ? imdb : null, ratings };
      }),
    /** The title behind an IMDb id, in a language. */
    find: async (imdb: string, language: string): Promise<{ kind: TmdbKind; item: TmdbItem } | null> => {
      const r = await get<{ movie_results?: TmdbItem[]; tv_results?: TmdbItem[] }>(`/find/${imdb}`, { external_source: "imdb_id", language }, TTL.title);
      if (r.movie_results?.[0]) return { kind: "movie", item: r.movie_results[0] };
      return r.tv_results?.[0] ? { kind: "tv", item: r.tv_results[0] } : null;
    },
    services: async (region: string): Promise<Map<number, string>> => {
      const lists = await Promise.all((["movie", "tv"] as const).map((k) => get<{ results?: { provider_id: number; provider_name: string }[] }>(`/watch/providers/${k}`, { watch_region: region }, TTL.title)));
      return new Map(lists.flatMap((l) => (l.results ?? []).map((p) => [p.provider_id, p.provider_name] as const)));
    },
    /** What TMDB calls a studio or saga; "" when it has none by that number. */
    nameOf: (kind: "company" | "collection", id: number): Promise<string> =>
      cached(`name:${kind}:${id}`, TTL.name, async () => {
        try {
          return (await ask<{ name?: string }>(`/${kind}/${id}`, { language: "en-US" })).name ?? "";
        } catch (e) {
          if (e instanceof MetaError && e.status === 404) return "";
          throw e;
        }
      }),
  };
}
export type Tmdb = ReturnType<typeof createTmdb>;
