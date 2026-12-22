// Kitsu numbers every season of an anime apart; the trackers and the TV's ticks use one IMDb id for the
// whole show. The table is made at build time (scripts/idmap.ts) from Fribb/anime-lists.

/** TMDB id (0 unknown), Kitsu id, IMDb id, TheTVDB season (-1 unknown), 1 for a film. */
export type IdRow = [tmdb: number, kitsu: number, imdb: string, season: number, film: 0 | 1];

export interface Title {
  imdb: string;
  season: number;
  film: boolean;
  /** No other entry shares this show and season, so its episode 1 is the season's episode 1. */
  alone: boolean;
}

export interface Ids {
  tmdb(kind: "tv" | "movie", id: number): string | undefined;
  kitsu(id: number): Title | undefined;
  isAnime(imdb: string): boolean;
}

export function createIds(rows: readonly IdRow[]): Ids {
  const shared = new Map<string, number>();
  const at = (r: IdRow) => `${r[2]}:${r[3]}`;
  for (const r of rows) shared.set(at(r), (shared.get(at(r)) ?? 0) + 1);
  const tmdb = new Map<string, { imdb: string; season: number }>();
  const kitsu = new Map<number, Title>();
  const imdb = new Set<string>();
  for (const r of rows) {
    const t: Title = { imdb: r[2], season: r[3], film: r[4] === 1, alone: shared.get(at(r)) === 1 };
    // Specials can have an IMDb id of their own under the same TMDB show: the first season speaks for the show.
    const at0 = `${t.film ? "movie" : "tv"}:${r[0]}`;
    if (r[0] && (!tmdb.has(at0) || (t.season === 1 && tmdb.get(at0)!.season !== 1))) tmdb.set(at0, t);
    if (r[1]) kitsu.set(r[1], t);
    imdb.add(r[2]);
  }
  return { tmdb: (kind, id) => tmdb.get(`${kind}:${id}`)?.imdb, kitsu: (id) => kitsu.get(id), isAnime: (id) => imdb.has(id) };
}

interface Listed {
  type?: string;
  kitsu_id?: number;
  imdb_id?: string | string[];
  themoviedb_id?: { tv?: number; movie?: number[] };
  season?: { tvdb?: number };
}

/** The table's rows from the published list. Entries without an IMDb id cannot be matched and are left out. */
export function compact(list: readonly Listed[]): IdRow[] {
  return list.flatMap((x): IdRow[] => {
    const imdb = [x.imdb_id ?? []].flat().find((id) => /^tt\d+$/.test(id));
    const films = x.themoviedb_id?.movie ?? [];
    // Several films in one entry: which IMDb id goes with which is not said.
    const tmdb = x.themoviedb_id?.tv ?? (films.length === 1 ? films[0] : 0);
    if (!imdb || (!tmdb && !x.kitsu_id)) return [];
    const film = films.length ? true : x.themoviedb_id?.tv ? false : x.type === "MOVIE";
    return [[tmdb, x.kitsu_id ?? 0, imdb, x.season?.tvdb ?? -1, film ? 1 : 0]];
  });
}
