import type { MdbWatched } from "./client.ts";

// MDBList's watched history as one list by key, with TheTVDB's episode numbers, for the family's manual sync
// (packages/edge/src/sync.ts) and for the watched marks on the TV. Pure.

/** A key is the IMDb id, or `id:season:episode` with TheTVDB's numbers, as title pages have them. */
export const epKey = (id: string, s: number, e: number) => `${id}:${s}:${e}`;
const ms = (s?: string | null) => (s ? Math.max(0, Date.parse(s) || 0) : 0);
export const isImdb = (id: unknown): id is string => typeof id === "string" && /^tt\d+$/.test(id);

export interface MdbSide {
  films: Record<string, [at: number, name: string]>;
  episodes: Record<string, number>;
  names: Record<string, string>;
  finished: string[];
  /** Shows whose TMDB and TheTVDB numbers differ somewhere, or could not be placed. */
  renumbered: string[];
  /** TMDB's own numbers of the episodes that have another key. */
  alias: string[];
}
export function mdbSide(w: MdbWatched): MdbSide {
  const out: MdbSide = { films: {}, episodes: {}, names: {}, finished: [], renumbered: [], alias: [] };
  const renumbered = new Set<string>();
  for (const m of w.movies) if (isImdb(m.movie?.ids?.imdb)) out.films[m.movie.ids.imdb] = [ms(m.last_watched_at), m.movie.title ?? ""];
  for (const { episode: e, last_watched_at } of w.episodes) {
    const id = e?.show?.ids?.imdb;
    if (!isImdb(id) || e?.season == null || e.number == null) continue;
    out.names[id] ??= e.show?.title ?? "";
    const t = e.tvdb_ids;
    const elsewhere = t?.series != null && e.show?.ids?.tvdb != null && t.series !== e.show.ids.tvdb;
    if (elsewhere) {
      renumbered.add(id);
      out.alias.push(epKey(id, e.season, e.number));
      continue;
    }
    const [s, n] = t?.season != null && t.episode != null ? [t.season, t.episode] : [e.season, e.number];
    if (s !== e.season || n !== e.number) {
      renumbered.add(id);
      out.alias.push(epKey(id, e.season, e.number));
    }
    out.episodes[epKey(id, s, n)] = ms(last_watched_at);
  }
  for (const { show: s } of w.shows) {
    if (!isImdb(s?.ids?.imdb)) continue;
    out.names[s.ids.imdb] ??= s.title ?? "";
    if (s.total_aired_episodes && (s.watched_episodes ?? 0) >= s.total_aired_episodes) out.finished.push(s.ids.imdb);
  }
  out.renumbered = [...renumbered];
  return out;
}

/** The same as the TV keeps it: films, episodes by show (`season:episode`), shows with nothing left to see and the others. */
export function mdbMarks(w: MdbWatched): { titles: string[]; episodes: Record<string, string[]>; caughtUp: string[]; behind: string[]; dates: Record<string, number> } {
  const side = mdbSide(w);
  const episodes: Record<string, string[]> = {};
  const dates: Record<string, number> = Object.fromEntries(Object.entries(side.films).map(([id, [at]]) => [id, at]));
  for (const [key, at] of Object.entries(side.episodes)) {
    const [id, s, e] = key.split(":");
    (episodes[id] ??= []).push(`${s}:${e}`);
    dates[`${id}|${s}:${e}`] = at;
  }
  const done = new Set(side.finished);
  // A count MDBList has not made yet says nothing.
  const behind = w.shows.flatMap(({ show: s }) => (isImdb(s?.ids?.imdb) && s.total_aired_episodes && s.watched_episodes != null && !done.has(s.ids.imdb) ? [s.ids.imdb] : []));
  return { titles: Object.keys(side.films), episodes, caughtUp: side.finished, behind, dates };
}
