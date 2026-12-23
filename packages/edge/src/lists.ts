import type { createTmdb, TmdbItem } from "@secretary/meta/src/tmdb.ts";
import { image } from "@secretary/meta/src/tmdb.ts";
import { MetaError, pooled } from "@secretary/meta/src/http.ts";
import type { Ids } from "./ids.ts";
import { forUnderSeven } from "./kids.ts";
import type { TmdbAsk } from "./rows.ts";

export interface Preview {
  id: string;
  type: "movie" | "series";
  name: string;
  poster?: string;
  background?: string;
  description?: string;
  releaseInfo?: string;
}

export interface Page {
  items: Preview[];
  end: boolean;
}

type Found = TmdbItem & { vote_count?: number; vote_average?: number; popularity?: number };

/** Japanese animation, as TMDB files it. */
const JAPAN = { with_genres: "16", with_original_language: "ja", include_adult: "false" };

function fill(v: string | number, today: string, region: string): string | number {
  if (v === "$region") return region;
  const m = typeof v === "string" ? /^\$today(?:-(\d+))?$/.exec(v) : null;
  return m ? new Date(Date.parse(today) - Number(m[1] ?? 0) * 86_400_000).toISOString().slice(0, 10) : v;
}

/** In the anime lists genres are added to animation, never put in its place. */
export function params(ask: TmdbAsk, kind: "tv" | "movie", page: number, today: string, region = "FR"): Record<string, string | number> {
  const { with_genres, ...own } = (kind === "tv" ? ask.tv : ask.film) ?? {};
  const filled = Object.fromEntries(Object.entries(own).map(([k, v]) => [k, fill(v, today, region)]));
  return { ...(ask.world ? { include_adult: "false" } : JAPAN), ...filled, ...(with_genres ? { with_genres: ask.world ? with_genres : `16,${with_genres}` } : {}), sort_by: ask.sort, page };
}

/** A page of series and films together, in the row's order. Titles without an IMDb id are left out: nothing would play. */
export async function readPage(ask: TmdbAsk, page: number, { tmdb, ids, language, today, region }: { tmdb: ReturnType<typeof createTmdb>; ids: Ids; language: string; today: string; region?: string }): Promise<Page> {
  const field = ask.sort.replace(/\.desc$/, "") as "vote_count" | "vote_average" | "popularity";
  const read = async (kind: "tv" | "movie") => {
    if (!(kind === "tv" ? ask.tv : ask.film)) return { kind, list: [] as Found[], end: true };
    const r = ask.trending ? await tmdb.page(`/trending/${kind}/week`, { language, page }) : await tmdb.page(`/discover/${kind}`, { ...params(ask, kind, page, today, region), language });
    return { kind, list: (r.results ?? []) as Found[], end: page >= (r.total_pages ?? page) };
  };
  const both = await Promise.all([read("tv"), read("movie")]);
  const all = both.flatMap(({ kind, list }) => list.map((x) => ({ kind, x }))).sort((a, b) => (b.x[field] ?? 0) - (a.x[field] ?? 0));
  // The table knows most of them; the rest are asked for, at most 40 to a page.
  const idOf = async (kind: "tv" | "movie", id: number) => ids.tmdb(kind, id) ?? (await tmdb.imdbOf(kind, id).catch((e: unknown) => {
    // Only "there is no such title" is an answer. Anything else fails the page, which is then not kept with a hole in it.
    if (e instanceof MetaError && e.status === 404) return null;
    throw e;
  }));
  const imdb = await pooled(all, 6, async ({ kind, x }) => {
    if (!ask.kids) return idOf(kind, x.id);
    const { imdb, ratings } = await tmdb.ratingsOf(kind, x.id);
    return forUnderSeven(kind, ratings) ? imdb : null;
  });
  return {
    end: both.every((b) => b.end),
    items: all.flatMap(({ kind, x }, i): Preview[] => {
      const id = imdb[i];
      const name = x.title ?? x.name;
      if (!id || !name) return [];
      const poster = image(x.poster_path, "w500");
      const background = image(x.backdrop_path, "w1280");
      const year = (x.release_date ?? x.first_air_date)?.slice(0, 4);
      return [{ id, type: kind === "movie" ? "movie" : "series", name, ...(poster ? { poster } : {}), ...(background ? { background } : {}), ...(x.overview ? { description: x.overview } : {}), ...(year ? { releaseInfo: year } : {}) }];
    }),
  };
}

export const PAGE = 25;
const PAGES_MAX = 12;

/** `PAGE` titles after `skip`. Some are left out, so pages are read from the first and counted again. */
export async function titles(read: (page: number) => Promise<Page>, skip: number): Promise<Preview[]> {
  const all = new Map<string, Preview>();
  for (let page = 1; page <= PAGES_MAX && all.size < skip + PAGE; page++) {
    const { items, end } = await read(page);
    for (const x of items) if (!all.has(x.id)) all.set(x.id, x);
    if (end) break;
  }
  return [...all.values()].slice(skip, skip + PAGE);
}
