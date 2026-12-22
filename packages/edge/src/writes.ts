import type { ProgressRow, WatchedRow } from "@secretary/nuvio";
import type { Entry, Resume } from "./sync.ts";

// A plan's entries as each service takes them. Pure.

const parts = (key: string): [id: string, season?: number, episode?: number] => {
  const [id, s, e] = key.split(":");
  return s === undefined ? [id] : [id, Number(s), Number(e)];
};
const iso = (at: number) => new Date(at).toISOString();

export function nuvioRows(list: readonly Entry[]): WatchedRow[] {
  return list.map(({ key, name, at }) => {
    const [content_id, season, episode] = parts(key);
    return { content_id, content_type: season === undefined ? "movie" : "series", title: name, ...(season === undefined ? {} : { season, episode }), watched_at: at };
  });
}

/** Whole-title rows, dated now and one second apart. */
export const tickRows = (list: readonly Entry[], films: { has(id: string): boolean }, now: number): WatchedRow[] =>
  list.map(({ key, name }, i) => ({ content_id: key, content_type: films.has(key) ? "movie" : "series", title: name, watched_at: now - i * 1000 }));

export function progressRows(list: readonly Resume[]): ProgressRow[] {
  return list.map((r) => {
    const [content_id, season, episode] = parts(r.key);
    return { content_id, content_type: season === undefined ? "movie" : "series", video_id: r.key, ...(season === undefined ? {} : { season, episode }), position: Math.round(r.duration * 10 * r.percent), duration: Math.round(r.duration * 1000), last_watched: r.at };
  });
}

export interface HistoryBody {
  movies: { ids: { imdb: string }; watched_at: string }[];
  shows: { ids: { imdb: string }; use_tvdb_anime_seasons?: true; seasons: { number: number; episodes: { number: number; watched_at: string }[] }[] }[];
}

/** MDBList and Simkl take the same shape. Every episode is named: a show or season alone would mark all of it. */
export function historyBody(list: readonly Entry[], isAnime?: (id: string) => boolean): HistoryBody {
  const out: HistoryBody = { movies: [], shows: [] };
  const shows = new Map<string, HistoryBody["shows"][number]>();
  for (const { key, at } of list) {
    if (!(at > 0)) throw new Error(`${key} has no date`);
    const [imdb, season, episode] = parts(key);
    if (season === undefined) {
      out.movies.push({ ids: { imdb }, watched_at: iso(at) });
      continue;
    }
    let show = shows.get(imdb);
    if (!show) {
      show = { ids: { imdb }, ...(isAnime?.(imdb) ? { use_tvdb_anime_seasons: true as const } : {}), seasons: [] };
      shows.set(imdb, show);
      out.shows.push(show);
    }
    let s = show.seasons.find((x) => x.number === season);
    if (!s) show.seasons.push((s = { number: season, episodes: [] }));
    s.episodes.push({ number: episode!, watched_at: iso(at) });
  }
  return out;
}

export function pauseBody(r: Resume): Record<string, unknown> {
  const [imdb, season, episode] = parts(r.key);
  const target = season === undefined ? { movie: { ids: { imdb } } } : { show: { ids: { imdb }, season, episode } };
  return { ...target, progress: Math.round(r.percent * 100) / 100, app_name: "Secretary Edge" };
}

export const chunks = <T>(list: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
