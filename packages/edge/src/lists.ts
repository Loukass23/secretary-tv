import type { createTmdb, TmdbItem } from "@secretary/meta/src/tmdb.ts";
import { image } from "@secretary/meta/src/tmdb.ts";
import { MetaError, pooled, TTL } from "@secretary/meta/src/http.ts";
import type { Ids } from "./ids.ts";
import { forUnderSeven } from "./kids.ts";
import type { FixedAsk, TmdbAsk } from "./rows.ts";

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

type Found = TmdbItem & { vote_count?: number; vote_average?: number; popularity?: number; genre_ids?: number[]; original_language?: string };
type Deps = { tmdb: ReturnType<typeof createTmdb>; ids: Ids; language: string; today: string; region?: string };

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

/** Has a name in our alphabet: one without was never translated. */
const READABLE = /\p{Script=Latin}|\d/u;
const isAnime = (x: Found) => x.original_language === "ja" && (x.genre_ids ?? []).includes(16);

/** A page of series and films together, in the row's order. Titles without an IMDb id are left out: nothing would play. */
export async function readPage(ask: TmdbAsk, page: number, { tmdb, ids, language, today, region }: Deps): Promise<Page> {
  const field = ask.sort.replace(/\.desc$/, "") as "vote_count" | "vote_average" | "popularity";
  const read = async (kind: "tv" | "movie") => {
    if (!(kind === "tv" ? ask.tv : ask.film)) return { kind, list: [] as Found[], end: true };
    const r = ask.trending ? await tmdb.page(`/trending/${kind}/week`, { language, page }) : await tmdb.page(`/discover/${kind}`, { ...params(ask, kind, page, today, region), language });
    return { kind, list: ((r.results ?? []) as Found[]).filter((x) => !ask.noAnime || (!isAnime(x) && READABLE.test(x.title ?? x.name ?? ""))), end: page >= (r.total_pages ?? page) };
  };
  const both = await Promise.all([read("tv"), read("movie")]);
  const all = both.flatMap(({ kind, list }) => list.map((x) => ({ kind, x }))).sort((a, b) => (b.x[field] ?? 0) - (a.x[field] ?? 0));
  // The table knows most of them; the rest are asked for, at most 40 to a page.
  const imdb = await pooled(all, 6, async ({ kind, x }) => {
    if (!ask.kids) {
      const id = await idOf(kind, x.id, { tmdb, ids });
      // The table has what is anime by other counts than TMDB's.
      return id && ask.noAnime && ids.isAnime(id) ? null : id;
    }
    const { imdb, ratings } = await tmdb.ratingsOf(kind, x.id);
    return forUnderSeven(kind, ratings) ? imdb : null;
  });
  return {
    end: both.every((b) => b.end),
    items: all.flatMap(({ kind, x }, i): Preview[] => {
      const id = imdb[i];
      return id ? preview(id, kind, x) : [];
    }),
  };
}

/** Past these a search has only near misses, and a child's would look each of them up. */
const SEARCH_PAGES = 3;
/** A page of what TMDB finds, in its order, under the same rules as the profile's lists. */
export async function readSearch(kind: "tv" | "movie", query: string, page: number, only: { kids?: boolean; noAnime?: boolean }, { tmdb, ids, language }: Pick<Deps, "tmdb" | "ids" | "language">): Promise<Page> {
  const r = await tmdb.page(`/search/${kind}`, { query, language, page, include_adult: "false" });
  const list = ((r.results ?? []) as Found[]).filter((x) => !only.noAnime || !isAnime(x));
  const imdb = await pooled(list, 6, async (x) => {
    if (only.kids) {
      const { imdb, ratings } = await tmdb.ratingsOf(kind, x.id);
      return forUnderSeven(kind, ratings) ? imdb : null;
    }
    const id = await idOf(kind, x.id, { tmdb, ids });
    return id && only.noAnime && ids.isAnime(id) ? null : id;
  });
  return { items: list.flatMap((x, i) => (imdb[i] ? preview(imdb[i], kind, x) : [])), end: page >= Math.min(SEARCH_PAGES, r.total_pages ?? page) };
}

function preview(id: string, kind: "tv" | "movie", x: Found): Preview[] {
  const name = x.title ?? x.name;
  if (!name) return [];
  const poster = image(x.poster_path, "w500");
  const background = image(x.backdrop_path, "w1280");
  const year = (x.release_date ?? x.first_air_date)?.slice(0, 4);
  return [{ id, type: kind === "movie" ? "movie" : "series", name, ...(poster ? { poster } : {}), ...(background ? { background } : {}), ...(x.overview ? { description: x.overview } : {}), ...(year ? { releaseInfo: year } : {}) }];
}

const idOf = async (kind: "tv" | "movie", id: number, { tmdb, ids }: Pick<Deps, "tmdb" | "ids">) => ids.tmdb(kind, id) ?? (await tmdb.imdbOf(kind, id).catch((e: unknown) => {
  // Only "there is no such title" is an answer. Anything else fails the page, which is then not kept with a hole in it.
  if (e instanceof MetaError && e.status === 404) return null;
  throw e;
}));

const BY = 20;
/** A page of a list that is not a search. Films only, unless it says otherwise, and none that is not out yet. */
export async function readFixed(ask: FixedAsk, page: number, { tmdb, ids, language, today }: Deps): Promise<Page> {
  const at = (page - 1) * BY;
  if (ask.kind === "titles") {
    const some = ask.imdb.slice(at, at + BY);
    const found = await pooled(some, 6, (id) => tmdb.find(id, language));
    return { items: found.flatMap((x, i) => (x && (ask.series || x.kind === "movie") ? preview(some[i], x.kind, x.item) : [])), end: at + BY >= ask.imdb.length };
  }
  const out = (x: Found) => Boolean(x.release_date) && x.release_date! <= today;
  let all: Found[];
  if (ask.kind === "saga") {
    const { parts = [] } = await tmdb.get<{ parts?: Found[] }>(`/collection/${ask.id}`, { language }, TTL.title);
    all = parts.filter(out).sort((a, b) => a.release_date!.localeCompare(b.release_date!));
  } else {
    const { crew = [] } = await tmdb.get<{ crew?: (Found & { job?: string })[] }>(`/person/${ask.id}/movie_credits`, { language }, TTL.title);
    // Enough votes to leave out shorts and films about films.
    all = [...new Map(crew.filter((x) => x.job === "Director" && out(x) && (x.vote_count ?? 0) >= 40).map((x) => [x.id, x])).values()].sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0));
  }
  const some = all.slice(at, at + BY);
  const imdb = await pooled(some, 6, (x) => idOf("movie", x.id, { tmdb, ids }));
  return { items: some.flatMap((x, i) => (imdb[i] ? preview(imdb[i], "movie", x) : [])), end: at + BY >= all.length };
}

export const PAGE = 25;
const PAGES_MAX = 12;

/** `PAGE` titles after `skip`, and none past `top`. Some are left out, so pages are read from the first and counted again. */
export async function titles(read: (page: number) => Promise<Page>, skip: number, top = Infinity): Promise<Preview[]> {
  const all = new Map<string, Preview>();
  const last = Math.min(skip + PAGE, top);
  for (let page = 1; page <= PAGES_MAX && all.size < last; page++) {
    const { items, end } = await read(page);
    for (const x of items) if (!all.has(x.id)) all.set(x.id, x);
    if (end) break;
  }
  return [...all.values()].slice(skip, last);
}
