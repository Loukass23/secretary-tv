// Which episodes of a show are new, and what a notification says of them (docs/phone.md, "Notifications"). Used by the
// phone's page and, for the notification itself, by the app's site. Pure.

export interface Episode {
  season: number;
  episode: number;
  name?: string;
  /** Epoch ms. */
  at: number;
}
type Listed = { season?: unknown; episode?: unknown; number?: unknown; name?: unknown; title?: unknown; released?: unknown };

/** A show's episodes with a date, the first aired first; without its specials. */
export function episodesOf(videos: readonly Listed[] | undefined): Episode[] {
  return (videos ?? [])
    .flatMap((v) => {
      const [season, episode] = [Number(v.season), Number(v.episode ?? v.number)];
      const at = typeof v.released === "string" ? Date.parse(v.released) : Number.NaN;
      if (!(season > 0) || !(episode > 0) || Number.isNaN(at)) return [];
      const name = [v.name, v.title].find((n): n is string => typeof n === "string" && n !== "");
      return [{ season, episode, at, ...(name && { name }) }];
    })
    .sort((a, b) => a.at - b.at || a.season - b.season || a.episode - b.episode);
}

/** The ones that came out after `from`, up to now. */
export const newOnes = (list: readonly Episode[], from: number, now: number): Episode[] => list.filter((e) => e.at > from && e.at <= now);
/** The next one to come. */
export const comingOne = (list: readonly Episode[], now: number): Episode | undefined => list.find((e) => e.at > now);

export interface News {
  name: string;
  episodes: readonly Pick<Episode, "season" | "episode">[];
}
export type NoteLang = "en" | "fr";
const NAMES_MAX = 4;

/** What the notification says: of one show its episodes, of several their names. Null when there is nothing. */
export function noteOf(news: readonly News[], lang: NoteLang): { title: string; body: string } | null {
  const some = news.filter((n) => n.episodes.length);
  if (!some.length) return null;
  const fr = lang === "fr";
  if (some.length === 1) {
    const [{ name, episodes }] = some;
    const [a, b] = [episodes[0], episodes[episodes.length - 1]];
    const season = fr ? `saison ${a.season}` : `season ${a.season}`;
    const what =
      episodes.length === 1
        ? fr ? `${season}, épisode ${a.episode}` : `${season}, episode ${a.episode}`
        : a.season !== b.season
          ? fr ? `${episodes.length} épisodes` : `${episodes.length} episodes`
          : fr ? `${season}, épisodes ${a.episode} à ${b.episode}` : `${season}, episodes ${a.episode} to ${b.episode}`;
    return { title: name, body: fr ? `Nouveau\u00a0: ${what}` : `New: ${what}` };
  }
  const names = some.slice(0, NAMES_MAX).map((n) => n.name);
  const more = some.length - names.length;
  return {
    title: fr ? `Nouveaux épisodes de ${some.length} séries` : `New episodes of ${some.length} shows`,
    body: names.join(", ") + (more ? (fr ? ` et ${more} de plus` : ` and ${more} more`) : ""),
  };
}

// --- Once a day --------------------------------------------------------------------------------------------------------

/** What was told of a show: everything up to an episode, or for a show only just added, up to a time. */
export interface Mark {
  since: number;
  last?: readonly [season: number, episode: number];
}
const OLD_MS = 14 * 86_400_000;
const after = (e: Pick<Episode, "season" | "episode">, [season, episode]: readonly [number, number]) => e.season > season || (e.season === season && e.episode > episode);

/**
 * The episodes that came out since the last look, and the mark for the next one. By number and not by date alone: catalogs
 * add an episode after its day, or move it, and it is told of once all the same. What is older than two weeks is no news.
 */
export function freshOnes(list: readonly Episode[], mark: Mark, now: number): { news: Episode[]; mark: Mark } {
  const aired = list.filter((e) => e.at <= now);
  const last = mark.last ?? topOf(aired.filter((e) => e.at <= mark.since)) ?? [0, 0];
  const news = aired.filter((e) => after(e, last) && e.at > now - OLD_MS);
  return { news, mark: { since: mark.since, last: topOf(aired.filter((e) => after(e, last))) ?? last } };
}
const topOf = (list: readonly Episode[]): readonly [number, number] | undefined =>
  list.length ? list.reduce<readonly [number, number]>((top, e) => (after(e, top) ? [e.season, e.episode] : top), [0, 0]) : undefined;

const clocks = new Map<string, Intl.DateTimeFormat>();
/** A clock of a time zone; throws for one there is none of. */
function clockOf(zone: string): Intl.DateTimeFormat {
  let c = clocks.get(zone);
  if (!c) clocks.set(zone, (c = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })));
  return c;
}
export function isZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone.length > 60) return false;
  try {
    return Boolean(clockOf(zone));
  } catch {
    return false;
  }
}

const QUARTER = 15 * 60_000;
/** The next time that it is `hour` o'clock there, also when the clocks change; an hour that a night skips is a day later. */
export function nextAt(hour: number, zone: string, now: number): number {
  const want = `${String(hour).padStart(2, "0")}:00`;
  for (let t = (Math.floor(now / QUARTER) + 1) * QUARTER, i = 0; i < 200; i++, t += QUARTER) if (clockOf(zone).format(t) === want) return t;
  return now + 86_400_000;
}
