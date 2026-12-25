import type { MdbMap } from "./client.ts";

// MDBList takes TMDB's episode numbers. A title page has them from wherever its episodes came: TMDB, TheTVDB, or a
// catalog that does not say. Where the two number a show alike there is nothing to do. Where they do not, the page's own
// list of episodes gives away whose numbers they are; when it does not, only an episode both call the same is placed.
// Nothing is guessed: what cannot be placed for certain comes back empty. Pure.

export interface EpisodeNumber {
  season: number;
  episode: number;
}
export interface TmdbEpisode extends EpisodeNumber {
  /** The TMDB show it belongs to, when that is another one (a sequel TMDB lists apart). */
  show?: number;
}

const key = (e: EpisodeNumber) => `${e.season}:${e.episode}`;

function tmdbOf(rows: NonNullable<MdbMap["episodes"]>): TmdbEpisode[] {
  return rows.flatMap((r) => Array.from({ length: Math.max(1, r.spans ?? 1) }, (_, i) => ({ season: r.tmdb_season, episode: r.tmdb_episode + i, ...(r.show_tmdb ? { show: r.show_tmdb } : {}) })));
}

/** Whose numbers `mine` are, by those only one of the two has; null when that does not tell. */
export function numberingOf(mine: readonly EpisodeNumber[], map: MdbMap): "tmdb" | "tvdb" | null {
  const rows = map.episodes ?? [];
  const tvdb = new Set([...rows, ...(map.tvdb_only ?? [])].map(key));
  const tmdb = new Set(tmdbOf(rows).filter((e) => !e.show).map(key));
  const regular = mine.filter((e) => e.season > 0).map(key);
  const [a, b] = [regular.some((k) => tvdb.has(k) && !tmdb.has(k)), regular.some((k) => tmdb.has(k) && !tvdb.has(k))];
  return a === b ? null : a ? "tvdb" : "tmdb";
}

/** `ep` by TMDB's numbers: one, several where TMDB splits it, or none. `map` null: both number the show alike. */
export function toTmdb(ep: EpisodeNumber, map: MdbMap | null, mine: readonly EpisodeNumber[]): TmdbEpisode[] {
  if (!map) return [{ season: ep.season, episode: ep.episode }];
  // Specials are in no order two services share.
  if (ep.season < 1) return [];
  const whose = numberingOf(mine, map);
  if (whose === "tmdb") return [{ season: ep.season, episode: ep.episode }];
  const found = tmdbOf((map.episodes ?? []).filter((r) => key(r) === key(ep)));
  return whose === "tvdb" || (found.length === 1 && !found[0].show && key(found[0]) === key(ep)) ? found : [];
}
