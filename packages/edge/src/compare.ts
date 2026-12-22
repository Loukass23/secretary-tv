import type { WatchedRow } from "@secretary/nuvio";
import type { Ids } from "./ids.ts";
import type { MdbWatched } from "./mdblist.ts";

// What each service says was watched, brought to one key: the IMDb id, with TheTVDB's episode numbers, as the TV's title
// pages number them. Nothing here is guessed: what cannot be placed for certain is counted apart.

export const keyOf = (imdb: string, season?: number | null, episode?: number | null) => (season == null || episode == null ? imdb : `${imdb}:${season}:${episode}`);

export interface Side {
  keys: Map<string, number>;
  /** Whole-title rows of series: the only thing that puts a tick on a series poster. */
  series: Set<string>;
  unplaced: string[];
}
const side = (): Side => ({ keys: new Map(), series: new Set(), unplaced: [] });
const time = (s?: string | null) => (s ? Date.parse(s) || 0 : 0);

/** A season's own number for an anime entry, only when that entry is the whole season. */
function fromKitsu(id: string, season: number | null | undefined, episode: number | null | undefined, ids: Ids): string | null {
  const t = ids.kitsu(Number(id.slice(6)));
  if (!t) return null;
  if (t.film) return t.imdb;
  if (episode == null || !t.alone || t.season < 1 || (season != null && season !== 1)) return null;
  return keyOf(t.imdb, t.season, episode);
}

export function fromNuvio(rows: readonly WatchedRow[], ids: Ids): Side & { kitsu: number } {
  const out = { ...side(), kitsu: 0 };
  for (const r of rows) {
    if (r.content_id.startsWith("kitsu:")) {
      out.kitsu++;
      const k = fromKitsu(r.content_id, r.season, r.episode, ids);
      if (k) out.keys.set(k, r.watched_at);
      else out.unplaced.push(keyOf(r.content_id, r.season, r.episode));
    } else if (!/^tt\d+$/.test(r.content_id)) out.unplaced.push(keyOf(r.content_id, r.season, r.episode));
    else if (r.content_type === "series" && (r.season == null || r.episode == null)) out.series.add(r.content_id);
    else out.keys.set(keyOf(r.content_id, r.season, r.episode), r.watched_at);
  }
  return out;
}

export function fromMdblist(w: MdbWatched): Side & { renumbered: number } {
  const out = { ...side(), renumbered: 0 };
  for (const m of w.movies) {
    const id = m.movie?.ids?.imdb;
    if (id) out.keys.set(id, time(m.last_watched_at));
    else out.unplaced.push(m.movie?.title ?? "?");
  }
  for (const { episode: e, last_watched_at } of w.episodes) {
    const show = e?.show;
    const id = show?.ids?.imdb;
    const name = `${show?.title ?? "?"} ${e?.season}x${e?.number}`;
    if (!id || e?.season == null || e.number == null) {
      out.unplaced.push(name);
      continue;
    }
    const t = e.tvdb_ids;
    // TheTVDB keeps some revivals inside the older series: those numbers belong to another show.
    const other = t?.series != null && show?.ids?.tvdb != null && t.series !== show.ids.tvdb;
    if (other) {
      out.unplaced.push(name);
      continue;
    }
    const [s, n] = t?.season != null && t.episode != null ? [t.season, t.episode] : [e.season, e.number];
    if (s !== e.season || n !== e.number) out.renumbered++;
    out.keys.set(keyOf(id, s, n), time(last_watched_at));
  }
  for (const { show: s } of w.shows) {
    const id = s?.ids?.imdb;
    if (id && s.total_aired_episodes && (s.watched_episodes ?? 0) >= s.total_aired_episodes) out.series.add(id);
  }
  return out;
}

export interface Gap {
  count: number;
  sample: string[];
}
/** What `has` has and `lacks` does not. */
export function gap(has: Iterable<string>, lacks: { has(k: string): boolean }): Gap {
  const missing = [...has].filter((k) => !lacks.has(k));
  return { count: missing.length, sample: missing.slice(0, 20) };
}
