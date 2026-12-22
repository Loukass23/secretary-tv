import { type Cache, createCached, memoryCache, MetaError, pooled, TTL } from "./http.ts";
import { createTmdb, image, type TmdbItem, type TmdbKind } from "./tmdb.ts";
import { createTvdb, type TvdbEpisode } from "./tvdb.ts";

export { type Cache, MAX_AGE, memoryCache, MetaError } from "./http.ts";
export { TMDB_API } from "./tmdb.ts";
export { TVDB_API } from "./tvdb.ts";

export type Lang = "en" | "fr";
export type Media = "movie" | "series";

/** A title in a row, as Stremio-protocol addons give it. */
export interface Preview {
  id: string;
  type: Media;
  name: string;
  poster?: string;
  background?: string;
  description?: string;
  releaseInfo?: string;
}

export interface Episode {
  id: string;
  title: string;
  season: number;
  episode: number;
  released?: string;
  overview?: string;
  thumbnail?: string;
}

export interface Meta extends Preview {
  logo?: string;
  released?: string;
  runtime?: string;
  genres?: string[];
  cast?: string[];
  director?: string[];
  trailers?: { source: string; type: "Trailer" }[];
  videos?: Episode[];
}

/** A page of titles to ask for. Values are TMDB's own discover parameters, dates and region already filled in. */
export type Question = { kind: "discover"; type: Media; sort: string; params: Record<string, string | number> } | { kind: "trending"; type: Media } | { kind: "list"; type: Media; imdb: readonly string[] };

export const PAGE = 20;
/** 500 titles are enough for a row on a TV. */
const PAGES_MAX = 25;
const LANGUAGE: Record<Lang, string> = { en: "en-US", fr: "fr-FR" };
const kindOf = (t: Media): TmdbKind => (t === "movie" ? "movie" : "tv");
const iso = (day: string | null | undefined) => (day && /^\d{4}-\d\d-\d\d$/.test(day) ? `${day}T00:00:00.000Z` : undefined);
/** Without the fields that have no value: some apps show an empty string as text. */
const tidy = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length))) as T;

function toPreview(id: string, type: Media, x: TmdbItem): Preview {
  return tidy({
    id, type, name: x.title ?? x.name ?? "", poster: image(x.poster_path, "w500"), background: image(x.backdrop_path, "w1280"), description: x.overview,
    releaseInfo: (x.release_date ?? x.first_air_date)?.slice(0, 4),
  });
}

interface Details extends TmdbItem {
  runtime?: number;
  episode_run_time?: number[];
  genres?: { name: string }[];
  last_air_date?: string;
  status?: string;
  created_by?: { name: string }[];
  credits?: { cast?: { name: string }[]; crew?: { name: string; job: string }[] };
  images?: { logos?: { file_path: string; iso_639_1: string | null }[] };
  videos?: { results?: { key: string; site: string; type: string; iso_639_1: string }[] };
  external_ids?: { tvdb_id?: number | null };
  seasons?: { season_number: number; episode_count: number }[];
}
interface TmdbEpisode {
  season_number: number;
  episode_number: number;
  name?: string;
  overview?: string;
  still_path?: string | null;
  air_date?: string | null;
}

export function createMeta({ tmdbKey, tvdbKey = "", tvdbPin = "", cache, fetch: f = fetch, now = Date.now }: {
  tmdbKey: string;
  tvdbKey?: string;
  tvdbPin?: string;
  cache?: Cache;
  fetch?: typeof fetch;
  now?: () => number;
}) {
  const cached = createCached(cache ?? memoryCache(now), now);
  const tmdb = createTmdb({ key: tmdbKey, cached, fetch: f });
  const tvdb = tvdbKey ? createTvdb({ key: tvdbKey, pin: tvdbPin, cached, fetch: f, now }) : null;

  /**
   * The next titles of a row after `skip` of them. Titles without an IMDb id are left out (nothing could be played for
   * them), so TMDB's pages are read from the first one and counted again: an app that asks "after 40" gets the 41st,
   * neither a title twice nor a hole. The earlier pages come from the cache.
   */
  async function row(q: Question, lang: Lang, skip: number): Promise<Preview[]> {
    const all = new Map<string, Preview>();
    for (let page = 1; page <= PAGES_MAX && all.size < skip + PAGE; page++) {
      const { items, end } = await onePage(q, lang, page);
      for (const x of items) if (!all.has(x.id)) all.set(x.id, x);
      if (end) break;
    }
    return [...all.values()].slice(skip, skip + PAGE);
  }

  async function onePage(q: Question, lang: Lang, page: number): Promise<{ items: Preview[]; end: boolean }> {
    const language = LANGUAGE[lang];
    if (q.kind === "list") {
      const found = await pooled(q.imdb.slice((page - 1) * PAGE, page * PAGE), 6, async (id) => {
        // One title TMDB cannot give does not take the row with it.
        const x = await tmdb.find(id, language).catch(() => null);
        return x && toPreview(id, x.kind === "movie" ? "movie" : "series", x.item);
      });
      return { items: found.filter((x): x is Preview => x !== null && x.type === q.type), end: page * PAGE >= q.imdb.length };
    }
    const kind = kindOf(q.type);
    const answer = q.kind === "trending"
      ? await tmdb.page(`/trending/${kind}/week`, { language, page })
      : await tmdb.page(`/discover/${kind}`, { ...q.params, sort_by: q.sort, include_adult: "false", language, page });
    const items = answer.results ?? [];
    const ids = await pooled(items, 6, (x) => tmdb.imdbOf(kind, x.id).catch(() => null));
    return {
      items: items.flatMap((x, i) => (ids[i] ? [toPreview(ids[i], q.type, x)] : [])),
      end: !items.length || page >= (answer.total_pages ?? page),
    };
  }

  async function tmdbEpisodes(id: number, d: Details, language: string): Promise<TmdbEpisode[]> {
    const seasons = (d.seasons ?? []).map((s) => s.season_number);
    const out: TmdbEpisode[] = [];
    // TMDB adds up to 20 parts to one answer.
    for (let i = 0; i < seasons.length; i += 20) {
      const parts = seasons.slice(i, i + 20).map((n) => `season/${n}`);
      const r = await tmdb.get<Record<string, { episodes?: TmdbEpisode[] } | undefined>>(`/tv/${id}`, { language, append_to_response: parts.join(",") }, TTL.title / 7);
      for (const p of parts) out.push(...(r[p]?.episodes ?? []));
    }
    return out;
  }

  /** Numbered as TheTVDB does when it knows the series, and named in the language from whichever has a name. */
  async function episodes(imdb: string, id: number, d: Details, lang: Lang): Promise<Episode[]> {
    const tvdbId = d.external_ids?.tvdb_id;
    const [theirs, own, english] = await Promise.all([
      tvdb && tvdbId ? tvdb.episodes(tvdbId, lang === "fr" ? "fra" : "eng").catch(() => null) : null,
      tmdbEpisodes(id, d, LANGUAGE[lang]).catch(() => [] as TmdbEpisode[]),
      tvdb && tvdbId && lang !== "en" ? tvdb.episodes(tvdbId, "eng").catch(() => [] as TvdbEpisode[]) : ([] as TvdbEpisode[]),
    ]);
    const at = (s: number, e: number) => `${s}:${e}`;
    const make = (season: number, episode: number, x: { title?: string | null; overview?: string | null; day?: string | null; thumbnail?: string | null }): Episode =>
      tidy({ id: `${imdb}:${season}:${episode}`, title: x.title || (lang === "fr" ? `Épisode ${episode}` : `Episode ${episode}`), season, episode, released: iso(x.day), overview: x.overview ?? undefined, thumbnail: x.thumbnail ?? undefined });
    // Specials last, as the apps list them.
    const inOrder = (a: Episode, b: Episode) => (a.season || 1e6) - (b.season || 1e6) || a.episode - b.episode;
    if (!theirs?.length) return own.map((e) => make(e.season_number, e.episode_number, { title: e.name, overview: e.overview, day: e.air_date, thumbnail: image(e.still_path, "w300") })).sort(inOrder);

    const mine = new Map(own.map((e) => [at(e.season_number, e.episode_number), e]));
    const eng = new Map(english.map((e) => [at(e.seasonNumber, e.number), e]));
    const count = <T>(list: readonly T[], season: (x: T) => number) => list.reduce((m, x) => m.set(season(x), (m.get(season(x)) ?? 0) + 1), new Map<number, number>());
    const [a, b] = [count(theirs, (e) => e.seasonNumber), count(own, (e) => e.season_number)];
    return theirs.map((e) => {
      const key = at(e.seasonNumber, e.number);
      // TMDB's words only where both count the season alike: elsewhere the same number is another episode.
      const m = a.get(e.seasonNumber) === b.get(e.seasonNumber) ? mine.get(key) : undefined;
      const x = eng.get(key);
      return make(e.seasonNumber, e.number, { title: e.name || m?.name || x?.name, overview: e.overview || m?.overview || x?.overview, day: e.aired, thumbnail: image(m?.still_path, "w300") ?? e.image });
    }).sort(inOrder);
  }

  /** A title's page; null when TMDB does not know the id, or knows it as the other kind. */
  async function title(type: Media, imdb: string, lang: Lang): Promise<Meta | null> {
    const kind = kindOf(type);
    const language = LANGUAGE[lang];
    const found = await tmdb.find(imdb, language);
    if (!found || found.kind !== kind) return null;
    const { id } = found.item;
    const extra = { append_to_response: `credits,images,videos,external_ids`, include_image_language: `${lang},en,null`, include_video_language: `${lang},en` };
    const d = await tmdb.get<Details>(`/${kind}/${id}`, { language, ...extra }, TTL.title / 7);
    const overview = d.overview || (lang === "en" ? "" : (await tmdb.get<Details>(`/${kind}/${id}`, { language: "en-US" }, TTL.title).catch(() => null))?.overview);
    const by = <T extends { iso_639_1: string | null }>(list: T[] | undefined) => [...(list ?? [])].sort((x, y) => Number(y.iso_639_1 === lang) - Number(x.iso_639_1 === lang));
    const minutes = d.runtime ?? d.episode_run_time?.[0];
    const from = (d.release_date ?? d.first_air_date)?.slice(0, 4);
    const ended = d.status === "Ended" || d.status === "Canceled";
    return tidy({
      ...toPreview(imdb, type, { ...d, overview }),
      releaseInfo: type === "series" && from ? (ended ? (d.last_air_date?.slice(0, 4) === from ? from : `${from}-${d.last_air_date?.slice(0, 4) ?? ""}`) : `${from}-`) : from,
      released: iso(d.release_date ?? d.first_air_date),
      logo: image(by(d.images?.logos)[0]?.file_path, "w500"),
      runtime: minutes ? `${minutes} min` : undefined,
      genres: d.genres?.map((g) => g.name),
      cast: d.credits?.cast?.slice(0, 10).map((c) => c.name),
      director: type === "movie" ? d.credits?.crew?.filter((c) => c.job === "Director").map((c) => c.name) : d.created_by?.map((c) => c.name),
      trailers: by(d.videos?.results?.filter((v) => v.site === "YouTube" && v.type === "Trailer")).slice(0, 2).map((v) => ({ source: v.key, type: "Trailer" as const })),
      videos: type === "series" ? await episodes(imdb, id, d, lang) : undefined,
    });
  }

  return { row, title, services: tmdb.services, nameOf: tmdb.nameOf };
}

export type MetaSource = ReturnType<typeof createMeta>;
export const isMetaError = (e: unknown): e is MetaError => e instanceof MetaError;
