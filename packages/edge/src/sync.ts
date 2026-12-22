import type { ProgressRow, WatchedRow } from "@secretary/nuvio";
import type { MdbWatched } from "./mdblist.ts";

// What to write where, so that Nuvio, MDBList and Simkl agree. Pure: it reads three pictures and answers with a plan.
//
// - MDBList is the reference: its dates and its idea of a finished series count.
// - Nothing is deleted, and what someone took away is not put back: it is listed.
// - Nothing is guessed: an episode whose number cannot be trusted elsewhere is listed too.
// - Dates made up for the TV's ticks never leave Nuvio.

/** A key is the IMDb id, or `id:season:episode` with TheTVDB's numbers, as title pages have them. */
export const epKey = (id: string, s: number, e: number) => `${id}:${s}:${e}`;
const showOf = (k: string) => k.split(":")[0];
const isEpisode = (k: string) => k.includes(":");

/** How many of the newest rows the TV app reads, and where a tick is too near the end. */
export const TV_ROWS = 2700;
const REDATE_FROM = 2400;

export interface NuvioSide {
  /** Episodes, with when. */
  episodes: Record<string, number>;
  /** Whole-title rows: when, the place from the newest, and whether it is a film. */
  titles: Record<string, [at: number, place: number, film: 0 | 1]>;
  /** Rows with ids of other catalogs. */
  other: number;
}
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
export interface SimklSide {
  films: Record<string, number>;
  episodes: Record<string, number>;
  /** Shows (or `show:season`) watched to the end: Simkl gives no episodes for them. */
  whole: string[];
}
/** What each had when the last sync ended. */
export interface Base {
  nuvio: string[];
  mdblist: string[];
}

const ms = (s?: string | null) => (s ? Math.max(0, Date.parse(s) || 0) : 0);
const imdb = (id: unknown): id is string => typeof id === "string" && /^tt\d+$/.test(id);

export function nuvioSide(rows: readonly WatchedRow[]): NuvioSide {
  const out: NuvioSide = { episodes: {}, titles: {}, other: 0 };
  [...rows].sort((a, b) => b.watched_at - a.watched_at).forEach((r, place) => {
    if (!imdb(r.content_id)) out.other++;
    else if (r.season == null || r.episode == null) out.titles[r.content_id] ??= [r.watched_at, place, r.content_type === "movie" ? 1 : 0];
    else out.episodes[epKey(r.content_id, r.season, r.episode)] ??= r.watched_at;
  });
  return out;
}

export function mdbSide(w: MdbWatched): MdbSide {
  const out: MdbSide = { films: {}, episodes: {}, names: {}, finished: [], renumbered: [], alias: [] };
  const renumbered = new Set<string>();
  for (const m of w.movies) if (imdb(m.movie?.ids?.imdb)) out.films[m.movie.ids.imdb] = [ms(m.last_watched_at), m.movie.title ?? ""];
  for (const { episode: e, last_watched_at } of w.episodes) {
    const id = e?.show?.ids?.imdb;
    if (!imdb(id) || e?.season == null || e.number == null) continue;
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
    if (!imdb(s?.ids?.imdb)) continue;
    out.names[s.ids.imdb] ??= s.title ?? "";
    if (s.total_aired_episodes && (s.watched_episodes ?? 0) >= s.total_aired_episodes) out.finished.push(s.ids.imdb);
  }
  out.renumbered = [...renumbered];
  return out;
}

/** Everything a service has or ever had, so that what was taken away stays away however many syncs later. */
export function remember(old: Base | null, n: NuvioSide, m: MdbSide, sent: Base): Base {
  const all = (...lists: readonly string[][]) => [...new Set(lists.flat())];
  return {
    nuvio: all(old?.nuvio ?? [], sent.nuvio, Object.keys(n.episodes), Object.keys(n.titles)),
    mdblist: all(old?.mdblist ?? [], sent.mdblist, Object.keys(m.films), Object.keys(m.episodes)),
  };
}

export interface Resume {
  key: string;
  /** 0 to 100. */
  percent: number;
  at: number;
  /** Seconds; 0 when not known. */
  duration: number;
  name: string;
}
export const resumeOfNuvio = (rows: readonly ProgressRow[]): Resume[] =>
  rows.flatMap((r) => (imdb(r.content_id) && r.duration > 0 ? [{ key: r.season != null && r.episode != null ? epKey(r.content_id, r.season, r.episode) : r.content_id, percent: (100 * r.position) / r.duration, at: r.last_watched, duration: r.duration / 1000, name: "" }] : []));

interface Playback {
  progress?: string | number;
  updated_at?: string;
  runtime?: number;
  type?: string;
  movie?: { title?: string; ids?: { imdb?: string } } | null;
  show?: { title?: string; ids?: { imdb?: string } } | null;
  episode?: { season?: number; number?: number } | null;
}
export const resumeOfMdblist = (rows: readonly Playback[]): Resume[] =>
  rows.flatMap((p) => {
    const id = (p.type === "movie" ? p.movie : p.show)?.ids?.imdb;
    if (!imdb(id) || (p.type !== "movie" && (p.episode?.season == null || p.episode.number == null))) return [];
    return [{ key: p.type === "movie" ? id : epKey(id, p.episode!.season!, p.episode!.number!), percent: Number(p.progress) || 0, at: ms(p.updated_at), duration: (p.runtime ?? 0) * 60, name: (p.type === "movie" ? p.movie : p.show)?.title ?? "" }];
  });

export interface Entry {
  key: string;
  name: string;
  /** When it was watched; for a tick, 0: the time of writing. */
  at: number;
}
export interface Plan {
  /** Episodes MDBList has and Nuvio does not. */
  nuvio: Entry[];
  /** Whole-title rows to add, and to date again because the TV is about to lose them. */
  ticks: Entry[];
  redate: Entry[];
  mdblist: Entry[];
  simkl: Entry[];
  resumeNuvio: Resume[];
  resumeMdblist: Resume[];
  /** For a person to decide; nothing is done about these. */
  removed: (Entry & { from: "nuvio" | "mdblist" })[];
  unsure: (Entry & { why: "numbers" | "no-date" | "special" | "not-a-film" })[];
  /** Accepted by Simkl, which does not show it. */
  unseen: Entry[];
  /** Ticked here, but new episodes have aired since. */
  stale: Entry[];
}

const DAY = 86_400_000;
const FINISHED = 80;

export function plan({ nuvio: n, mdblist: m, simkl: s, base, ours, resume, isAnime, now, asked = new Set() }: {
  nuvio: NuvioSide;
  mdblist: MdbSide;
  simkl: SimklSide;
  base: Base | null;
  /** Ticks this Worker wrote, with the date it made up. */
  ours: Readonly<Record<string, number>>;
  resume: { nuvio: readonly Resume[]; mdblist: readonly Resume[] };
  isAnime: (id: string) => boolean;
  now: number;
  /** What Simkl has accepted before, whether or not it shows it. */
  asked?: ReadonlySet<string>;
}): Plan {
  const out: Plan = { nuvio: [], ticks: [], redate: [], mdblist: [], simkl: [], resumeNuvio: [], resumeMdblist: [], removed: [], unsure: [], unseen: [], stale: [] };
  const name = (k: string) => m.names[showOf(k)] || m.films[k]?.[1] || "";
  const was = { nuvio: new Set(base?.nuvio), mdblist: new Set(base?.mdblist) };
  const finished = new Set(m.finished);
  const renumbered = new Set(m.renumbered);
  const alias = new Set(m.alias);
  const whole = new Set(s.whole);

  for (const [key, at] of Object.entries(m.episodes)) {
    if (key in n.episodes) continue;
    if (was.nuvio.has(key)) out.removed.push({ key, name: name(key), at, from: "nuvio" });
    else out.nuvio.push({ key, name: name(key), at });
  }

  // Some rows call a series a film: the id gives it away when any of its episodes is known, or was being watched.
  const series = new Set([n.episodes, m.episodes, s.episodes].flatMap((x) => Object.keys(x)).concat(resume.nuvio.map((r) => r.key).filter(isEpisode)).map(showOf).concat(Object.keys(m.names)));

  // To MDBList, from Nuvio first: it has dates of its own.
  const offered = new Map<string, number>();
  for (const [id, [at, , film]] of Object.entries(n.titles)) if (film && ours[id] !== at) offered.set(id, at);
  for (const [k, at] of [...Object.entries(n.episodes), ...Object.entries(s.films), ...Object.entries(s.episodes)]) if (!offered.get(k)) offered.set(k, at);
  for (const [key, at] of offered) {
    if (key in m.films || key in m.episodes || alias.has(key)) continue;
    const show = showOf(key);
    // Every aired episode is there already: one more is the same episode under another number.
    if (isEpisode(key) && finished.has(show)) continue;
    const e = { key, name: name(key), at };
    if (was.mdblist.has(key)) out.removed.push({ ...e, from: "mdblist" });
    else if (!isEpisode(key) && series.has(key)) out.unsure.push({ ...e, why: "not-a-film" });
    else if (key.split(":")[1] === "0") out.unsure.push({ ...e, why: "special" });
    else if (isEpisode(key) && (renumbered.has(show) || isAnime(show))) out.unsure.push({ ...e, why: "numbers" });
    // MDBList would date it today.
    else if (at < DAY) out.unsure.push({ ...e, why: "no-date" });
    else out.mdblist.push(e);
  }

  for (const [key, at] of [...Object.entries(m.films).map(([k, v]) => [k, v[0]] as const), ...Object.entries(m.episodes)]) {
    if (key in s.films || key in s.episodes || whole.has(showOf(key)) || whole.has(key.split(":").slice(0, 2).join(":")) || key.split(":")[1] === "0" || at < DAY) continue;
    (asked.has(key) ? out.unseen : out.simkl).push({ key, name: name(key), at });
  }

  for (const id of [...Object.keys(m.films), ...m.finished]) {
    const t = n.titles[id];
    if (t && t[1] < REDATE_FROM) continue;
    const e = { key: id, name: name(id), at: 0 };
    if (t) out.redate.push(e);
    else if (was.nuvio.has(id)) out.removed.push({ ...e, from: "nuvio" });
    else out.ticks.push(e);
  }
  for (const id of Object.keys(ours)) if (n.titles[id] && !(id in m.films) && !finished.has(id)) out.stale.push({ key: id, name: name(id), at: ours[id] });

  // Resume points: the newest wins; one for something watched since is over.
  const watchedAt = (k: string) => Math.max(m.films[k]?.[0] ?? 0, m.episodes[k] ?? 0);
  const live = (r: Resume) => r.percent >= 1 && r.percent < FINISHED && watchedAt(r.key) <= r.at;
  const at = (list: readonly Resume[]) => new Map(list.map((r) => [r.key, r]));
  const [rn, rm] = [at(resume.nuvio), at(resume.mdblist)];
  const MINUTE = 60_000;
  // A point sent to MDBList comes back dated then: the same place is the same point.
  const same = (r: Resume) => Math.abs((rn.get(r.key)?.percent ?? -9) - (rm.get(r.key)?.percent ?? -99)) < 1.5;
  for (const r of rm.values()) if (live(r) && !same(r) && r.duration > 0 && !renumbered.has(showOf(r.key)) && r.at > (rn.get(r.key)?.at ?? 0) + MINUTE) out.resumeNuvio.push(r);
  // MDBList keeps them 30 days; older ones would only come back to life.
  for (const r of rn.values()) if (live(r) && !same(r) && r.at > now - 30 * DAY && r.at > (rm.get(r.key)?.at ?? 0) + MINUTE && !renumbered.has(showOf(r.key))) out.resumeMdblist.push({ ...r, name: name(r.key) });
  return out;
}
