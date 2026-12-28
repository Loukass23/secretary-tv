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
