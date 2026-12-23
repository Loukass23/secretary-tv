// Sets of collections a profile can have in place of the anime one: `films` (films only, no anime), `balanced`
// (films, series and some anime) and `general` (the balanced one without anime). Their lists are here too, beside the
// anime ones they share.
import { AWARDS } from "@secretary/presets/src/awards.ts";
import { type Collection, type Folder, w, type Words } from "./kit.ts";
import type { Row, TmdbAsk } from "./rows.ts";
import { timelineFolders, timelineRows, TIMELINES_ID, TIMELINES_TITLE } from "./timelines.ts";

type P = Readonly<Record<string, string | number>>;
type Sort = TmdbAsk["sort"];
const POPULAR = "popularity.desc", BEST = "vote_average.desc", KNOWN = "vote_count.desc";
const FILMS = w("Films"), SERIES = w("Series", "Séries"), TOP = w("Best", "Meilleurs"), TOP_F = w("Best", "Meilleures"), HOT = w("Popular", "Populaires"), HOT_F = HOT;

const film = (id: string, name: string, sort: Sort, p: P, more: Partial<TmdbAsk> = {}): Row => ({ id: `film.${id}`, name, type: "movie", ask: { kind: "tmdb", film: p, sort, world: true, noAnime: true, ...more } });
const show = (id: string, name: string, sort: Sort, p: P, more: Partial<TmdbAsk> = {}): Row => ({ id: `show.${id}`, name, type: "series", ask: { kind: "tmdb", tv: p, sort, world: true, noAnime: true, ...more } });
/** Popular, and best: with enough votes that a handful of fans cannot make one. */
const filmPair = (id: string, name: string, p: P, votes: number, sort: Sort = POPULAR): Row[] => [film(id, name, sort, { "vote_count.gte": 50, ...p }), film(`${id}-best`, `${name}, best`, BEST, { ...p, "vote_count.gte": votes })];
const showPair = (id: string, name: string, p: P, votes: number): Row[] => [show(id, name, POPULAR, { "vote_count.gte": 20, ...p }), show(`${id}-best`, `${name}, best`, BEST, { ...p, "vote_count.gte": votes })];

const NEW_FILM = { "primary_release_date.gte": "$today-90", "primary_release_date.lte": "$today", "vote_count.gte": 20 };
const NEW_SHOW = { "first_air_date.gte": "$today-120", "first_air_date.lte": "$today", "vote_count.gte": 10 };
const HOT_ASK = { trending: true } as const;

const GENRES = [
  ["action", w("Action"), "💥", 28], ["adventure", w("Adventure", "Aventure"), "🧭", 12], ["comedy", w("Comedy", "Comédie"), "😂", 35], ["drama", w("Drama", "Drame"), "🎭", 18],
  ["thriller", w("Thriller"), "🔪", 53], ["crime", w("Crime", "Policier"), "🕵️", 80], ["mystery", w("Mystery", "Mystère"), "🔎", 9648], ["scifi", w("Sci-Fi", "Science-fiction"), "🚀", 878],
  ["fantasy", w("Fantasy", "Fantastique"), "🐉", 14], ["romance", w("Romance"), "💘", 10749], ["horror", w("Horror", "Horreur"), "👻", 27], ["animation", w("Animation"), "🎨", 16],
  ["family", w("Family", "Famille"), "🍿", 10751], ["history", w("History", "Histoire"), "🏛️", 36], ["war", w("War", "Guerre"), "🎖️", 10752], ["western", w("Western"), "🤠", 37], ["documentary", w("Documentary", "Documentaire"), "🌍", 99],
] as const;
const SERVICES = [["netflix", "Netflix", 8], ["prime", "Prime Video", 119], ["disney", "Disney+", 337], ["apple", "Apple TV+", 350], ["max", "HBO Max", 1899], ["canal", "Canal+", 381], ["paramount", "Paramount+", 531], ["arte", "ARTE", 234]] as const;

/** TMDB's number for each, and the name it must have: scripts/sets.ts checks them all. */
export const STUDIOS = [
  ["disney", "Disney", 2, /walt disney pictures/i], ["pixar", "Pixar", 3, /pixar/i], ["dreamworks", "DreamWorks Animation", 521, /dreamworks animation/i], ["illumination", "Illumination", 6704, /illumination/i],
  ["marvel", "Marvel Studios", 420, /marvel studios/i], ["dc", "DC Studios", 184898, /dc studios/i], ["lucasfilm", "Lucasfilm", 1, /lucasfilm/i], ["warner", "Warner Bros.", 174, /warner bros/i],
  ["universal", "Universal", 33, /universal pictures/i], ["paramount", "Paramount", 4, /paramount/i], ["columbia", "Columbia", 5, /columbia/i], ["fox", "20th Century Studios", 25, /20th century/i],
  ["a24", "A24", 41077, /^a24$/i], ["blumhouse", "Blumhouse", 3172, /blumhouse/i], ["gaumont", "Gaumont", 9, /gaumont/i], ["studiocanal", "StudioCanal", 694, /studiocanal/i],
] as const;
export const DIRECTORS = [
  ["Steven Spielberg", 488], ["Christopher Nolan", 525], ["Martin Scorsese", 1032], ["Quentin Tarantino", 138], ["David Fincher", 7467], ["Stanley Kubrick", 240], ["Alfred Hitchcock", 2636], ["Denis Villeneuve", 137427],
  ["Ridley Scott", 578], ["James Cameron", 2710], ["Clint Eastwood", 190], ["Francis Ford Coppola", 1776], ["Tim Burton", 510], ["Joel Coen", 1223], ["Wes Anderson", 5655], ["Sergio Leone", 4385],
  ["Bong Joon Ho", 21684], ["Pedro Almodóvar", 309], ["Luc Besson", 59], ["Jean-Pierre Jeunet", 2419], ["François Truffaut", 1650], ["Agnès Varda", 6817],
] as const;
export const SAGAS = [
  ["star-wars", w("Star Wars"), 10, /star wars/i], ["harry-potter", w("Harry Potter"), 1241, /harry potter/i], ["fantastic-beasts", w("Fantastic Beasts", "Les Animaux fantastiques"), 435259, /fantastic beasts/i],
  ["lotr", w("The Lord of the Rings", "Le Seigneur des anneaux"), 119, /lord of the rings/i], ["hobbit", w("The Hobbit", "Le Hobbit"), 121938, /hobbit/i], ["avengers", w("Avengers"), 86311, /avengers/i],
  ["spider-man", w("Spider-Man"), 531241, /spider-?man/i], ["x-men", w("X-Men"), 748, /x-men/i], ["dark-knight", w("The Dark Knight"), 263, /dark knight/i], ["bond", w("James Bond"), 645, /james bond/i],
  ["mission-impossible", w("Mission: Impossible"), 87359, /mission: ?impossible/i], ["indiana-jones", w("Indiana Jones"), 84, /indiana jones/i], ["pirates", w("Pirates of the Caribbean", "Pirates des Caraïbes"), 295, /pirates of the caribbean/i],
  ["back-to-the-future", w("Back to the Future", "Retour vers le futur"), 264, /back to the future/i], ["jurassic", w("Jurassic Park"), 328, /jurassic/i], ["fast-furious", w("Fast & Furious"), 9485, /fast/i], ["matrix", w("Matrix"), 2344, /matrix/i],
  ["dune", w("Dune"), 726871, /dune/i], ["avatar", w("Avatar"), 87096, /avatar/i], ["alien", w("Alien"), 8091, /alien/i], ["hunger-games", w("Hunger Games"), 131635, /hunger games/i], ["rocky", w("Rocky"), 1575, /rocky/i],
  ["oceans", w("Ocean's"), 304, /ocean/i], ["john-wick", w("John Wick"), 404609, /john wick/i], ["asterix", w("Asterix & Obelix", "Astérix et Obélix"), 2396, /ast[eé]rix/i], ["toy-story", w("Toy Story"), 10194, /toy story/i],
  ["shrek", w("Shrek"), 2150, /shrek/i], ["ice-age", w("Ice Age", "L'Âge de glace"), 8354, /ice age/i], ["despicable-me", w("Despicable Me", "Moi, moche et méchant"), 86066, /despicable me/i], ["dragon", w("How to Train Your Dragon", "Dragons"), 89137, /train your dragon/i],
] as const;
const DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1960, 1950];
const FRENCH = { with_original_language: "fr", with_origin_country: "FR" };
const SHOWS = [
  ["drama", w("Drama", "Drames"), "🎭", { with_genres: 18 }, 400], ["comedy", w("Comedy", "Comédies"), "😂", { with_genres: 35 }, 400], ["crime", w("Crime", "Policières"), "🕵️", { with_genres: 80 }, 400],
  ["scifi", w("Sci-Fi and fantasy", "SF et fantastique"), "🚀", { with_genres: 10765 }, 400], ["action", w("Action", "Action"), "💥", { with_genres: 10759 }, 400], ["animation", w("Animation"), "🎨", { with_genres: 16 }, 300],
  ["documentary", w("Documentary", "Documentaires"), "🌍", { with_genres: 99 }, 50], ["french", w("French", "Françaises"), "🥖", FRENCH, 50], ["korean", w("Korean", "Coréennes"), "🌸", { with_original_language: "ko", without_genres: "10764,10767,10762,16" }, 100],
] as const;
const PRIZES = [["oscar", w("Oscar for Best Picture", "Oscar du meilleur film"), "🏆", AWARDS.oscar], ["palme", w("Palme d'Or", "Palme d'or"), "🌿", AWARDS.palme], ["lion", w("Golden Lion", "Lion d'or"), "🦁", AWARDS.lion]] as const;
const slug = (s: string) => s.normalize("NFD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Rankings end at their number. By score, with enough votes that a handful of fans cannot make a "best". */
const between = (from: number) => ({ "primary_release_date.gte": `${from}-01-01`, "primary_release_date.lte": `${from + 9}-12-31` });
const RANK_DECADES = [2020, 2010, 2000, 1990, 1980];
const RANK_GENRES = [["animation", w("Top 50 animation", "Top 50 de l'animation"), "🎨", 16, 1000], ["scifi", w("Top 50 sci-fi", "Top 50 science-fiction"), "🚀", 878, 1500], ["thriller", w("Top 50 thrillers", "Top 50 des thrillers"), "🔪", 53, 1500], ["comedy", w("Top 50 comedies", "Top 50 des comédies"), "😂", 35, 1500]] as const;
const RANKED: readonly Row[] = [
  film("top-week", "Top 10 films this week", POPULAR, {}, { ...HOT_ASK, top: 10 }), show("top-week", "Top 10 series this week", POPULAR, {}, { ...HOT_ASK, top: 10 }),
  film("top-100", "Top 100 films", BEST, { "vote_count.gte": 5000 }, { top: 100 }), show("top-100", "Top 100 series", BEST, { "vote_count.gte": 1000 }, { top: 100 }),
  film("top-french", "Top 50 French films", BEST, { ...FRENCH, "vote_count.gte": 400 }, { top: 50 }), show("top-french", "Top 50 French series", BEST, { ...FRENCH, "vote_count.gte": 30 }, { top: 50 }),
  ...RANK_GENRES.map(([id, t, , n, votes]) => film(`top-${id}`, t.en, BEST, { with_genres: n, "vote_count.gte": votes }, { top: 50 })), show("top-animation", "Top 50 animated series", BEST, { with_genres: 16, "vote_count.gte": 300 }, { top: 50 }),
  ...RANK_DECADES.map((d) => film(`top-${d}s`, `Top 50 films of the ${d}s`, BEST, { ...between(d), "vote_count.gte": d < 1990 ? 1000 : 2000 }, { top: 50 })),
];

const HOME_BOTH: readonly Row[] = [
  { ...film("home-trending", "Trending films", POPULAR, {}, HOT_ASK), fr: "Films tendance", home: true },
  { ...show("home-trending", "Trending series", POPULAR, {}, HOT_ASK), fr: "Séries tendance", home: true },
];
/** Lists of their own for the home screen: some apps hide one there that a collection uses. */
const HOME: Record<SetName, readonly Row[]> = {
  films: [
    { ...film("home-trending", "Trending films", POPULAR, {}, HOT_ASK), fr: "Films tendance", home: true },
    { ...film("home-new", "New films", POPULAR, NEW_FILM), fr: "Nouveaux films", home: true },
  ],
  balanced: [
    ...HOME_BOTH,
    { id: "show.home-anime", name: "Anime airing now", fr: "Anime en cours de diffusion", type: "series", home: true, ask: { kind: "tmdb", tv: { "air_date.gte": "$today-7", "air_date.lte": "$today" }, sort: POPULAR } },
  ],
  general: HOME_BOTH,
};

const LISTS: readonly Row[] = [
  film("trending", "Trending films", POPULAR, {}, HOT_ASK), film("new", "New films", POPULAR, NEW_FILM), film("best", "Best films", BEST, { "vote_count.gte": 5000 }),
  film("gems", "Hidden gems", BEST, { "vote_count.gte": 300, "vote_count.lte": 2000, "vote_average.gte": 7.3 }),
  { id: "film.watchlist", name: "Watchlist", type: "movie", ask: { kind: "watchlist", only: "movie" } },
  show("trending", "Trending series", POPULAR, {}, HOT_ASK), show("new", "New series", POPULAR, NEW_SHOW), show("best", "Best series", BEST, { "vote_count.gte": 1500 }),
  ...GENRES.flatMap(([id, t, , n]) => filmPair(id, t.en, { with_genres: n }, id === "documentary" || id === "western" ? 300 : 1500)),
  ...SERVICES.flatMap(([id, name, n]) => {
    const on = { watch_region: "$region", with_watch_providers: n, with_watch_monetization_types: "flatrate|free|ads", "vote_count.gte": 10 };
    return [...filmPair(`on-${id}`, name, on, 500), ...showPair(`on-${id}`, name, on, 200)];
  }),
  ...STUDIOS.flatMap(([id, name, n]) => filmPair(`by-${id}`, name, { with_companies: n }, 300, KNOWN)),
  ...DECADES.flatMap((from) => filmPair(`${from}s`, `${from}s`, { "primary_release_date.gte": `${from}-01-01`, "primary_release_date.lte": `${from + 9}-12-31` }, from < 1980 ? 500 : 2000, KNOWN)),
  ...filmPair("french", "French", FRENCH, 400), film("french-new", "French, new", POPULAR, { ...FRENCH, "primary_release_date.gte": "$today-270", "primary_release_date.lte": "$today", "vote_count.gte": 5 }),
  ...filmPair("french-comedy", "French comedies", { ...FRENCH, with_genres: 35 }, 250, KNOWN), ...filmPair("french-crime", "French crime", { ...FRENCH, with_genres: "80|53" }, 200, KNOWN),
  film("french-classics", "French classics", KNOWN, { ...FRENCH, "primary_release_date.lte": "1979-12-31" }), film("french-1980", "French, 1980s and 1990s", KNOWN, { ...FRENCH, "primary_release_date.gte": "1980-01-01", "primary_release_date.lte": "1999-12-31" }),
  ...SAGAS.map(([id, t, n]): Row => ({ id: `film.saga-${id}`, name: t.en, type: "movie", ask: { kind: "saga", id: n } })),
  ...DIRECTORS.map(([name, n]): Row => ({ id: `film.from-${slug(name)}`, name, type: "movie", ask: { kind: "director", id: n } })),
  ...PRIZES.map(([id, t, , imdb]): Row => ({ id: `film.prize-${id}`, name: t.en, type: "movie", ask: { kind: "titles", imdb } })),
  ...SHOWS.flatMap(([id, t, , p, votes]) => showPair(id, t.en, p, votes)),
  ...RANKED, ...timelineRows("films"), ...timelineRows("world"),
];

const folder = (id: string, title: Words, emoji: string, ...rows: Folder["rows"]): Folder => ({ id, title, emoji, rows });
const pair = (id: string): Folder["rows"] => [[`film.${id}`, HOT], [`film.${id}-best`, TOP]];
const genreFolder = (g: (typeof GENRES)[number]) => folder(g[0], g[1], g[2], ...pair(g[0]));
const prizes = PRIZES.map(([id, t, e]) => folder(id, t, e, [`film.prize-${id}`, FILMS]));

/** `both`: a tab of series beside the films. */
const ranked = (id: string, title: Words, emoji: string, both: boolean) => folder(id, title, emoji, [`film.top-${id}`, FILMS], ...(both ? [[`show.top-${id}`, SERIES] as const] : []));
const WEEK = w("Top 10 this week", "Top 10 de la semaine"), HUNDRED = w("Top 100 of all time", "Top 100 de tous les temps"), TOP_FRENCH = w("Top 50 French", "Top 50 français");
const rankings = (both: boolean, ...more: Folder[]): Collection => ({ id: "sectv:rankings", title: w("Rankings", "Classements"), view: "TABBED_GRID", folders: [
  ranked("week", WEEK, "🔥", both), ranked("100", HUNDRED, "🏆", both), ranked("french", TOP_FRENCH, "🥖", both), ranked("animation", RANK_GENRES[0][1], "🎨", both), ...more,
] });

export type SetName = "films" | "balanced" | "general";
/** The sets that have no anime anywhere: not in a list, nor in what is searched. */
export const withoutAnime = (set: SetName | "") => set === "films" || set === "general";
const MADE: Readonly<Record<Exclude<SetName, "general">, readonly Collection[]>> = {
  films: [
    { id: "sectv:discover", title: w("Discover", "Découvrir"), view: "ROWS", folders: [
      folder("trending", w("Trending", "Tendances"), "🔥", ["film.trending", FILMS]), folder("new", w("New", "Nouveautés"), "✨", ["film.new", FILMS]), folder("best", w("Best of all time", "Les meilleurs"), "🏅", ["film.best", FILMS]),
      folder("gems", w("Hidden gems", "Pépites"), "💎", ["film.gems", FILMS]), folder("watchlist", w("Watchlist", "À voir"), "🔖", ["film.watchlist", FILMS]),
    ] },
    rankings(false, ...RANK_GENRES.slice(1).map(([id, t, e]) => ranked(id, t, e, false)), ...RANK_DECADES.map((d) => ranked(`${d}s`, w(`Top 50 of the ${d}s`, `Top 50 des années ${d}`), "📼", false))),
    { id: TIMELINES_ID, title: TIMELINES_TITLE, view: "TABBED_GRID", folders: timelineFolders("films") },
    { id: "sectv:streaming", title: w("Streaming services", "Plateformes"), view: "ROWS", folders: SERVICES.map(([id, name]) => folder(id, w(name), "📺", ...pair(`on-${id}`))) },
    { id: "sectv:genres", title: w("Genres"), view: "TABBED_GRID", folders: GENRES.map(genreFolder) },
    { id: "sectv:directors", title: w("Directors", "Réalisateurs"), view: "TABBED_GRID", folders: DIRECTORS.map(([name]) => folder(slug(name), w(name), "🎬", [`film.from-${slug(name)}`, FILMS])) },
    { id: "sectv:studios", title: w("Studios"), view: "TABBED_GRID", folders: STUDIOS.map(([id, name]) => folder(id, w(name), "🎞️", ...pair(`by-${id}`))) },
    { id: "sectv:sagas", title: w("Sagas"), view: "TABBED_GRID", folders: SAGAS.map(([id, t]) => folder(id, t, "⚔️", [`film.saga-${id}`, FILMS])) },
    { id: "sectv:decades", title: w("Decades", "Décennies"), view: "TABBED_GRID", folders: DECADES.map((d) => folder(`${d}s`, w(`${d}s`, `Années ${d}`), "📼", ...pair(`${d}s`))) },
    { id: "sectv:awards", title: w("Award winners", "Films primés"), view: "ROWS", folders: prizes },
    { id: "sectv:french", title: w("French cinema", "Cinéma français"), view: "ROWS", folders: [
      folder("films", FILMS, "🥖", ["film.french", HOT], ["film.french-best", TOP], ["film.french-new", w("New", "Nouveautés")]), folder("comedies", w("Comedies", "Comédies"), "😂", ...pair("french-comedy")),
      folder("crime", w("Crime and thrillers", "Policiers"), "🕵️", ...pair("french-crime")), folder("classics", w("Classics", "Classiques"), "🎞️", ["film.french-classics", w("Before 1980", "Avant 1980")], ["film.french-1980", w("1980s and 1990s", "Années 1980 et 1990")]),
    ] },
  ],
  balanced: [
    { id: "sectv:discover", title: w("Discover", "Découvrir"), view: "ROWS", folders: [
      folder("trending", w("Trending", "Tendances"), "🔥", ["film.trending", FILMS], ["show.trending", SERIES]), folder("new", w("New", "Nouveautés"), "✨", ["film.new", FILMS], ["show.new", SERIES]),
      folder("best", w("Best of all time", "Les meilleurs"), "🏅", ["film.best", FILMS], ["show.best", SERIES]), folder("watchlist", w("Watchlist", "À voir"), "🔖", ["discover.watchlist", w("Watchlist", "À voir")]),
    ] },
    rankings(true),
    { id: TIMELINES_ID, title: TIMELINES_TITLE, view: "TABBED_GRID", folders: timelineFolders("world") },
    { id: "sectv:streaming", title: w("Streaming services", "Plateformes"), view: "ROWS", folders: [...SERVICES, ["crunchyroll", "Crunchyroll"] as const].map(([id, name]) =>
      folder(id, w(name), "📺", [`service.${id}.films`, FILMS], [`service.${id}.series`, SERIES], [`service.${id}.best-films`, w("Best films", "Meilleurs films")], [`service.${id}.best-series`, w("Best series", "Meilleures séries")])) },
    { id: "sectv:films", title: w("Films"), view: "TABBED_GRID", folders: [
      ...GENRES.filter(([id]) => ["action", "comedy", "drama", "thriller", "scifi", "fantasy", "romance", "animation", "family"].includes(id)).map(genreFolder), folder("french", w("French", "Français"), "🥖", ["film.french", HOT], ["film.french-best", TOP]), prizes[0],
    ] },
    { id: "sectv:series", title: SERIES, view: "TABBED_GRID", folders: SHOWS.map(([id, t, e]) => folder(id, t, e, [`show.${id}`, HOT_F], [`show.${id}-best`, TOP_F])) },
    { id: "sectv:anime", title: w("Anime"), view: "TABBED_GRID", folders: [
      folder("series", SERIES, "🌸", ["anime.popular-series", HOT_F], ["anime.best-series", TOP_F], ["anime.new-series", w("New", "Nouveautés")]), folder("films", FILMS, "🎏", ["anime.popular-films", HOT], ["anime.best-films", TOP]),
      folder("ghibli", w("Studio Ghibli"), "🌳", ["studio.studio-ghibli", w("Studio Ghibli")]), folder("action", w("Action"), "💥", ["genre.action", w("Action")]), folder("fantasy", w("Fantasy", "Fantastique"), "🐉", ["genre.fantasy", w("Fantasy", "Fantastique")]),
      folder("romance", w("Romance"), "💘", ["genre.romance", w("Romance")]),
    ] },
  ],
};
/** The balanced set without its anime. The services get lists of their own: the balanced one's have all they stream. */
const GENERAL: readonly Collection[] = MADE.balanced.filter((c) => c.id !== "sectv:anime").map((c) => (c.id !== "sectv:streaming" ? c : { ...c, folders: SERVICES.map(([id, name]) =>
  folder(id, w(name), "📺", [`film.on-${id}`, FILMS], [`show.on-${id}`, SERIES], [`film.on-${id}-best`, w("Best films", "Meilleurs films")], [`show.on-${id}-best`, w("Best series", "Meilleures séries")])) }));
export const SETS: Readonly<Record<SetName, readonly Collection[]>> = { ...MADE, general: GENERAL };
export const SET_ROWS: readonly Row[] = [...LISTS, ...new Map([...Object.values(HOME).flat()].map((r) => [r.id, r])).values()];
export const isSet = (v: unknown): v is SetName => typeof v === "string" && Object.hasOwn(SETS, v);

/** What a set's manifest has: the lists its collections use, and the home screen's. Any other would show up there. */
export const listsOf = (set: SetName): string[] => [...new Set([...HOME[set].map((r) => r.id), ...SETS[set].flatMap((c) => c.folders.flatMap((f) => f.rows.map(([id]) => id)))])];
