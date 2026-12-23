// The anime lists, and what each asks of TMDB. A row's id is part of the address the TV keeps: do not rename one.

import { KIDS } from "./kids.ts";
import { type Collection, type Folder, w } from "./kit.ts";
import { SET_ROWS } from "./sets.ts";
import { timelineFolders, timelineRows, TIMELINES_ID, TIMELINES_TITLE } from "./timelines.ts";

type Params = Readonly<Record<string, string | number>>;
export interface TmdbAsk {
  kind: "tmdb";
  tv?: Params;
  film?: Params;
  sort: "vote_count.desc" | "vote_average.desc" | "popularity.desc";
  /** Every title, not only Japanese animation. */
  world?: true;
  /** Japanese animation is left out, title by title: TMDB cannot be asked for that. */
  noAnime?: true;
  /** Only titles rated for under sevens, each one checked. */
  kids?: true;
  /** This week's, by TMDB's own count; the filters do not apply. */
  trending?: true;
  /** The list ends here: a Top 10 has ten. */
  top?: number;
  /** The studio the number stands for, checked by name before a collection uses it. */
  company?: { id: number; name: RegExp };
}
export type Ask = TmdbAsk | { kind: "watchlist"; only?: "movie" } | { kind: "watching" } | FixedAsk;
/** Lists that are not a search: a saga in order, a director's films, and titles by IMDb id (films, unless `series`). */
export type FixedAsk = { kind: "saga"; id: number } | { kind: "director"; id: number } | { kind: "titles"; imdb: readonly string[]; series?: true };

export interface Row {
  id: string;
  name: string;
  /** The name in French, for the few an app shows by it. */
  fr?: string;
  /** The catalog's type, which a collection names together with its id. */
  type: "anime" | "movie" | "series";
  /** Shown on the home screen by itself. Some apps hide a list there when a collection uses it, so these are their own. */
  home?: true;
  /** A child's profile reads these and no other. */
  kids?: true;
  ask: Ask;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** TMDB counts votes over all time, the nearest it has to a list's "most popular". */
const KNOWN = "vote_count.desc";
const row = (group: string, name: string, tv: Params | undefined, film: Params | undefined, more: Partial<TmdbAsk> = {}): Row => ({ id: `${group}.${slug(name)}`, name, type: "anime", ask: { kind: "tmdb", tv, film, sort: KNOWN, ...more } });

/** Any of these TMDB keywords. */
const words = (name: string, ...ids: number[]) => row("genre", name, { with_keywords: ids.join("|") }, { with_keywords: ids.join("|") });
/** TMDB's own genres, which it numbers differently for series and films. */
const genre = (name: string, tv: number, film?: number) => row("genre", name, { with_genres: tv }, film ? { with_genres: film } : undefined);

const GENRES: readonly Row[] = [
  genre("Action", 10759, 28), genre("Adventure", 10759, 12), genre("Comedy", 35, 35), genre("Drama", 18, 18), genre("Fantasy", 10765, 14), genre("Kids", 10762, 10751), genre("Mystery", 9648, 9648), genre("Sci-Fi", 10765, 878),
  words("Anthropomorphic", 338226, 11477), words("Boys Love", 289844, 384569, 365317), words("CGDCT", 367215, 377898), words("Childcare", 347901, 193237, 11093, 15025), words("Combat Sports", 192790, 209476, 5970, 4505),
  words("Crossdressing", 12090), words("Delinquents", 4779, 6147), words("Detective", 703), words("Ecchi", 195669), words("Educational", 18257), words("Gag Humor", 9253, 159812, 317374, 386752), words("Girls Love", 383699, 214564),
  words("Gore", 10292), words("Gourmet", 209125, 10637, 1918), words("Harem", 9194, 379635), words("High Stakes Game", 395, 295702), words("Historical", 15126), words("Horror", 315058), words("Idols (Female)", 287664, 251523),
  words("Isekai", 237451), words("Iyashikei", 291483), words("Josei", 229074), words("Love Polygon", 239884, 128), words("Magical Sex Shift", 232592, 274334, 33721), words("Mahou Shoujo", 292887), words("Martial Arts", 779),
  words("Mecha", 384065, 10046), words("Medical", 258786, 1279, 208788, 13005), words("Military", 162365), words("Music", 283297), words("Mythology", 2035), words("Organized Crime", 10291, 10391, 1794, 367575), words("Otaku Culture", 320963, 243843),
  words("Parody", 9755), words("Performing Arts", 221287, 208586, 197915, 208783), words("Pets", 208152, 18165), words("Psychological", 272553), words("Racing", 10039, 286354), words("Reincarnation", 5484), words("Reverse Harem", 238374, 286323),
  words("Romance", 9840), words("Samurai", 1462), words("School", 10873), words("Seinen", 195668), words("Shoujo", 206437), words("Shounen", 207826), words("Showbiz", 390410, 208586, 33490, 173242, 837, 192185), words("Slice of Life", 9914), words("Space", 9882),
  words("Sports", 6075), words("Strategy Game", 224986, 239067, 171957, 10090), words("Super Power", 33637), words("Supernatural", 6152), words("Survival", 10349), words("Suspense", 288394, 316362), words("Team Sports", 300423, 390254, 5605, 6496),
  words("Time Travel", 4379, 220800), words("Urban Fantasy", 298549), words("Vampire", 3133), words("Video Game", 282), words("Villainess", 9990), words("Visual Arts", 2131, 13151, 217970, 6025), words("Workplace", 6282, 3640, 1438),
];

/** `any`: other numbers of the same studio. */
const studio = (name: string, id: number, check: RegExp, ...any: number[]) => {
  const p = { with_companies: [id, ...any].join("|") };
  return row("studio", name, p, p, { company: { id, name: check } });
};
const STUDIOS: readonly Row[] = [
  studio("Studio Ghibli", 10342, /ghibli/i), studio("Kyoto Animation", 5438, /^kyoto animation$/i), studio("Madhouse", 3464, /^madhouse$/i), studio("Bones", 2849, /^bones$/i), studio("ufotable", 5887, /^ufotable$/i),
  studio("WIT Studio", 31058, /^wit studio$/i), studio("MAPPA", 21444, /^mappa$/i), studio("Production I.G", 529, /^production i\.g$/i), studio("Sunrise", 3153, /^sunrise$/i), studio("Trigger", 50908, /^trigger$/i),
  studio("Science SARU", 99494, /^science saru$/i), studio("CloverWorks", 121589, /^cloverworks$/i), studio("A-1 Pictures", 13113, /^a-1 pictures$/i), studio("Shaft", 6689, /^shaft$/i), studio("Toei Animation", 5542, /^toei animation$/i),
  studio("Pierrot", 3234, /pierrot$/i), studio("White Fox", 12569, /^white fox$/i), studio("David Production", 45188, /^david production$/i), studio("Orange", 61406, /^orange$/i), studio("TMS Entertainment", 7164, /^tms entertainment$/i),
  studio("P.A. Works", 20867, /^p\.? ?a\.? ?works$/i), studio("Bandai Namco Pictures", 74440, /^bn pictures$/i), studio("Gainax", 3041, /^gainax$/i), studio("Studio Deen", 6075, /^studio deen$/i), studio("Kadokawa", 2073, /^kadokawa$/i),
  studio("Crunchyroll", 98553, /^crunchyroll$/i, 198847, 201119), studio("Funimation", 3964, /^funimation/i),
];

/** Enough votes that a handful of fans cannot make a "best". */
const decade = (from: number) => {
  const votes = from < 2000 ? 50 : 200;
  return row("decade", `${from}s`,
    { "first_air_date.gte": `${from}-01-01`, "first_air_date.lte": `${from + 9}-12-31`, "vote_count.gte": votes },
    { "primary_release_date.gte": `${from}-01-01`, "primary_release_date.lte": `${from + 9}-12-31`, "vote_count.gte": votes }, { sort: "vote_average.desc" });
};

/** Of the last year and a half: by popularity alone, the shows that never end are always first. */
const RECENT = {
  tv: { "first_air_date.gte": "$today-540", "first_air_date.lte": "$today", "vote_count.gte": 5 },
  film: { "primary_release_date.gte": "$today-540", "primary_release_date.lte": "$today", "vote_count.gte": 5 },
};
const DISCOVER: readonly Row[] = [
  { id: "discover.watchlist", name: "Watchlist", type: "anime", ask: { kind: "watchlist" } },
  { id: "discover.watching", name: "Watching", type: "anime", ask: { kind: "watching" } },
  row("discover", "Trending", RECENT.tv, RECENT.film, { sort: "popularity.desc" }),
  row("discover", "Popular", {}, {}),
  row("discover", "Upcoming", { "first_air_date.gte": "$today" }, { "primary_release_date.gte": "$today" }, { sort: "popularity.desc" }),
];

/** One kind only, as the collections with a row for films and a row for series ask. */
const films = (group: string, name: string, p: Params, more: Partial<TmdbAsk> = {}): Row => ({ ...row(group, name, undefined, p, more), type: "movie" });
const series = (group: string, name: string, p: Params, more: Partial<TmdbAsk> = {}): Row => ({ ...row(group, name, p, undefined, more), type: "series" });
const BEST = "vote_average.desc";
const NOW = "popularity.desc";

const TOP: readonly Row[] = [
  films("top", "Trending films", {}, { world: true, trending: true, sort: NOW }), series("top", "Trending series", {}, { world: true, trending: true, sort: NOW }),
  films("top", "New films", { "primary_release_date.gte": "$today-90", "primary_release_date.lte": "$today", "vote_count.gte": 20 }, { world: true, sort: NOW }),
  series("top", "New series", { "first_air_date.gte": "$today-120", "first_air_date.lte": "$today", "vote_count.gte": 5 }, { world: true, sort: NOW }),
  films("top", "Best films", { "vote_count.gte": 5000 }, { world: true, sort: BEST }), series("top", "Best series", { "vote_count.gte": 1500 }, { world: true, sort: BEST }),
];
const ANIME: readonly Row[] = [
  series("anime", "Popular series", {}, { sort: NOW }), series("anime", "Best series", { "vote_count.gte": 400 }, { sort: BEST }), series("anime", "New series", { "first_air_date.gte": "$today-120", "first_air_date.lte": "$today" }, { sort: NOW }),
  films("anime", "Popular films", {}, { sort: NOW }), films("anime", "Best films", { "vote_count.gte": 400 }, { sort: BEST }),
];
const service = (id: string, provider: number): Row[] => {
  const on = { watch_region: "$region", with_watch_providers: provider, with_watch_monetization_types: "flatrate|free|ads|rent|buy" };
  return [
    films(`service.${id}`, "Films", on, { world: true, sort: NOW }), series(`service.${id}`, "Series", on, { world: true, sort: NOW }),
    films(`service.${id}`, "Best films", { ...on, "vote_count.gte": 500 }, { world: true, sort: BEST }), series(`service.${id}`, "Best series", { ...on, "vote_count.gte": 200 }, { world: true, sort: BEST }),
  ];
};
const SERVICES: readonly Row[] = [["netflix", 8], ["prime", 119], ["disney", 337], ["apple", 350], ["max", 1899], ["canal", 381], ["paramount", 531], ["arte", 234], ["crunchyroll", 283]].flatMap(([id, n]) => service(String(id), Number(n)));

const HOME: readonly Row[] = [
  { ...row("home", "Airing now", { "air_date.gte": "$today-7", "air_date.lte": "$today" }, undefined, { sort: "popularity.desc" }), name: "Anime airing now", home: true },
  { ...row("home", "Trending", RECENT.tv, RECENT.film, { sort: "popularity.desc" }), name: "Trending anime", home: true },
];

/** Best by score, one kind to a list: two kinds would be put in order page by page only. */
const RANKED: readonly Row[] = [
  series("rank", "Top 10 series now", RECENT.tv, { sort: NOW, top: 10 }), films("rank", "Top 10 films now", RECENT.film, { sort: NOW, top: 10 }),
  series("rank", "Top 100 series", { "vote_count.gte": 200 }, { sort: BEST, top: 100 }), films("rank", "Top 50 films", { "vote_count.gte": 200 }, { sort: BEST, top: 50 }),
  ...[1980, 1990, 2000, 2010, 2020].flatMap((from) => {
    const votes = from < 1990 ? 15 : from < 2000 ? 30 : 100;
    return [
      series("rank", `Top 50 series ${from}s`, { "first_air_date.gte": `${from}-01-01`, "first_air_date.lte": `${from + 9}-12-31`, "vote_count.gte": votes }, { sort: BEST, top: 50 }),
      films("rank", `Top 50 films ${from}s`, { "primary_release_date.gte": `${from}-01-01`, "primary_release_date.lte": `${from + 9}-12-31`, "vote_count.gte": votes }, { sort: BEST, top: 50 }),
    ];
  }),
];
const [FILMS_TAB, SERIES_TAB] = [w("Films"), w("Series", "Séries")];
/** What the anime kit has beside the collections it was converted from: scripts/heroes.ts adds them. */
export const ANIME_EXTRA: readonly Collection[] = [
  { id: "sectv:rankings", title: w("Rankings", "Classements"), view: "TABBED_GRID", folders: [
    { id: "now", title: w("Top 10 right now", "Top 10 du moment"), emoji: "🔥", rows: [["rank.top-10-series-now", SERIES_TAB], ["rank.top-10-films-now", FILMS_TAB]] },
    { id: "series", title: w("Top 100 series", "Top 100 des séries"), emoji: "🏆", rows: [["rank.top-100-series", SERIES_TAB]] },
    { id: "films", title: w("Top 50 films", "Top 50 des films"), emoji: "🎬", rows: [["rank.top-50-films", FILMS_TAB]] },
    ...[2020, 2010, 2000, 1990, 1980].map((d): Folder => ({ id: `${d}s`, title: w(`Top 50 of the ${d}s`, `Top 50 des années ${d}`), emoji: "📼", rows: [[`rank.top-50-series-${d}s`, SERIES_TAB], [`rank.top-50-films-${d}s`, FILMS_TAB]] })),
  ] },
  { id: TIMELINES_ID, title: TIMELINES_TITLE, view: "TABBED_GRID", folders: timelineFolders("anime") },
];

export const ROWS: readonly Row[] = [...HOME, ...DISCOVER, ...STUDIOS, ...GENRES, ...[1980, 1990, 2000, 2010, 2020].map(decade), ...TOP, ...ANIME, ...SERVICES, ...RANKED, ...timelineRows("anime")];
export const rowById: ReadonlyMap<string, Row> = new Map([...ROWS, ...KIDS, ...SET_ROWS].map((r) => [r.id, r]));
export const rowId = (group: string, title: string) => `${group}.${slug(title)}`;
