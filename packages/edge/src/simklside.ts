import type { SimklSide } from "./sync.ts";
import { epKey } from "./sync.ts";

interface Ids {
  imdb?: string;
}
export interface SimklEntry {
  status?: string;
  last_watched_at?: string | null;
  anime_type?: string | null;
  movie?: { ids?: Ids };
  show?: { ids?: Ids };
  mapped_tvdb_seasons?: number[];
  total_episodes_count?: number;
  watched_episodes_count?: number;
  not_aired_episodes_count?: number;
  seasons?: { number?: number; episodes?: { number?: number; watched_at?: string | null; tvdb?: { season?: number; episode?: number } | null }[] }[];
}
export type SimklLists = Partial<Record<"movies" | "shows" | "anime", SimklEntry[]>>;

const ms = (s?: string | null) => (s ? Math.max(0, Date.parse(s) || 0) : 0);

/**
 * Adds Simkl's lists to what is known of it. Its later answers have only what changed, so nothing is taken out here.
 * A completed show comes without its episodes, and an anime is one entry for each season: `whole` holds a show, or
 * `show:season`.
 */
export function addSimkl(to: SimklSide, lists: SimklLists): SimklSide {
  const out: SimklSide = { films: { ...to.films }, episodes: { ...to.episodes }, whole: [] };
  const whole = new Set(to.whole);
  const film = (id: string | undefined, e: SimklEntry) => {
    if (id && e.status === "completed") out.films[id] = ms(e.last_watched_at);
  };
  for (const e of lists.movies ?? []) film(e.movie?.ids?.imdb, e);
  for (const kind of ["shows", "anime"] as const) {
    for (const e of lists[kind] ?? []) {
      const id = (e.show ?? e.movie)?.ids?.imdb;
      if (!id || !/^tt\d+$/.test(id)) continue;
      if (kind === "anime" && e.anime_type === "movie") {
        film(id, e);
        continue;
      }
      const aired = (e.total_episodes_count ?? 0) - (e.not_aired_episodes_count ?? 0);
      if (e.status === "completed" || (aired > 0 && (e.watched_episodes_count ?? 0) >= aired)) {
        if (kind === "anime" && e.mapped_tvdb_seasons?.length) for (const s of e.mapped_tvdb_seasons) whole.add(`${id}:${s}`);
        else whole.add(id);
      }
      for (const s of e.seasons ?? []) {
        for (const x of s.episodes ?? []) {
          // An anime's own numbers start again with each entry: only TheTVDB's say which episode it is.
          const [season, number] = x.tvdb?.season != null && x.tvdb.episode != null ? [x.tvdb.season, x.tvdb.episode] : kind === "anime" ? [] : [s.number, x.number];
          if (season != null && number != null) out.episodes[epKey(id, season, number)] = ms(x.watched_at);
        }
      }
    }
  }
  out.whole = [...whole];
  return out;
}
