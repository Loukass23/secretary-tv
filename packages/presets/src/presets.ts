import { AWARDS } from "./awards.ts";
import type { Text } from "./locale.ts";

// The family's collections, once for both languages. A row is read by the app itself from TMDB when its question never
// changes (`native`), and by the manager's addon when it does: dates that move with the day, age ratings, fixed lists.

export type Media = "movie" | "series";

/** What the addon asks TMDB. `$today`, `$today-90` and `$region` are filled in for each request. */
export type Ask =
  | { kind: "discover"; sort: string; params: Record<string, string | number> }
  | { kind: "trending" }
  | { kind: "list"; imdb: readonly string[] };

export interface AddonRow {
  id: string;
  title: Text;
  type: Media;
  ask: Ask;
}

export interface NativeRow {
  title: Text;
  type: Media;
  native: "DISCOVER" | "COLLECTION" | "COMPANY";
  tmdbId?: number;
  sort: string;
  filters?: Record<string, string | number>;
}

export type Row = AddonRow | NativeRow;

export interface Folder {
  id: string;
  title: Text;
  emoji: string;
  rows: readonly Row[];
  /** The studio or saga the numbers stand for. TMDB is asked for its name; the folder is left out when it is another. */
  check?: { kind: "company" | "collection"; id: number; name: RegExp };
  /** A streaming service, shown where it exists. Its rows get the service and the region as filters. */
  service?: { ids: readonly number[]; name: RegExp };
}

export interface Preset {
  id: string;
  title: Text;
  about: Text;
  shape: "POSTER" | "LANDSCAPE" | "SQUARE";
  view: "TABBED_GRID" | "ROWS";
  folders: readonly Folder[];
}

const T = (en: string, fr: string): Text => ({ en, fr });
const same = (s: string): Text => ({ en: s, fr: s });
const FILMS = T("Films", "Films");
const SERIES = T("Series", "Séries");
const POPULAR = "popularity.desc";
const BEST = "vote_average.desc";

const films = (title: Text, sort: string, filters: Record<string, string | number>): NativeRow => ({ title, type: "movie", native: "DISCOVER", sort, filters });
const series = (title: Text, sort: string, filters: Record<string, string | number>): NativeRow => ({ title, type: "series", native: "DISCOVER", sort, filters });
/** Enough votes that a handful of fans cannot make a "best". */
const best = (filters: Record<string, string | number>, votes: number) => ({ ...filters, voteCountGte: votes });

const genre = (id: string, title: Text, emoji: string, film: string | null, tv: string | null): Folder => ({
  id, title, emoji,
  rows: [
    ...(film ? [films(FILMS, POPULAR, { withGenres: film }), films(T("Best films", "Meilleurs films"), BEST, best({ withGenres: film }, 1500))] : []),
    ...(tv ? [series(SERIES, POPULAR, { withGenres: tv }), series(T("Best series", "Meilleures séries"), BEST, best({ withGenres: tv }, 400))] : []),
  ],
});

const decade = (from: number): Folder => {
  const dates = { releaseDateGte: `${from}-01-01`, releaseDateLte: `${from + 9}-12-31` };
  return {
    id: `${from}s`, title: T(`${from}s`, `Années ${from}`), emoji: "📼",
    rows: [
      films(FILMS, "vote_count.desc", dates), films(T("Best films", "Meilleurs films"), BEST, best(dates, from < 1980 ? 500 : 2000)),
      series(SERIES, "vote_count.desc", dates),
    ],
  };
};

const studio = (id: string, name: string, tmdbId: number, check: RegExp, emoji = "🎬"): Folder => ({
  id, title: same(name), emoji, check: { kind: "company", id: tmdbId, name: check },
  rows: [
    { title: T("Popular", "Populaires"), type: "movie", native: "COMPANY", tmdbId, sort: POPULAR },
    { title: T("Best", "Meilleurs"), type: "movie", native: "COMPANY", tmdbId, sort: BEST, filters: { voteCountGte: 300 } },
  ],
});

const saga = (id: string, title: Text, tmdbId: number, name: RegExp, emoji: string): Folder => ({
  id, title, emoji, check: { kind: "collection", id: tmdbId, name },
  rows: [{ title, type: "movie", native: "COLLECTION", tmdbId, sort: "original" }],
});

const service = (id: string, name: string, ids: readonly number[], match: RegExp): Folder => ({
  id, title: same(name), emoji: "📺", service: { ids, name: match },
  rows: [films(FILMS, POPULAR, {}), series(SERIES, POPULAR, {}), films(T("Best films", "Meilleurs films"), BEST, { voteCountGte: 500 }), series(T("Best series", "Meilleures séries"), BEST, { voteCountGte: 200 })],
});

const ask = (id: string, title: Text, type: Media, sort: string, params: Record<string, string | number>): AddonRow => ({ id, title, type, ask: { kind: "discover", sort, params } });
const winners = (id: string, title: Text, emoji: string, imdb: readonly string[]): Folder => ({ id, title, emoji, rows: [{ id: `award-${id}`, title, type: "movie", ask: { kind: "list", imdb } }] });

/** Family and animation films rated PG or lower in the US, the ratings TMDB knows best. Unrated films do not pass. */
const FOR_KIDS = { certification_country: "US", "certification.lte": "PG", with_genres: "16|10751", without_genres: "27,53,80,10752" };
const JAPAN = { withGenres: "16", withOriginalLanguage: "ja" };
const FRENCH = { withOriginalLanguage: "fr", withOriginCountry: "FR" };

export const PRESETS: readonly Preset[] = [
  {
    id: "discover", title: T("Discover", "Découvrir"), about: T("What is new and what everyone watches", "Les nouveautés et ce que tout le monde regarde"), shape: "LANDSCAPE", view: "ROWS",
    folders: [
      { id: "trending", title: T("Trending", "Tendances"), emoji: "🔥", rows: [{ id: "trending-films", title: FILMS, type: "movie", ask: { kind: "trending" } }, { id: "trending-series", title: SERIES, type: "series", ask: { kind: "trending" } }] },
      {
        id: "new", title: T("New", "Nouveautés"), emoji: "✨", rows: [
          ask("new-films", FILMS, "movie", POPULAR, { "primary_release_date.gte": "$today-90", "primary_release_date.lte": "$today", "vote_count.gte": 20 }),
          ask("new-series", SERIES, "series", POPULAR, { "first_air_date.gte": "$today-120", "first_air_date.lte": "$today", "vote_count.gte": 5 }),
        ],
      },
      { id: "best", title: T("Best of all time", "Les meilleurs de tous les temps"), emoji: "🏅", rows: [films(FILMS, BEST, { voteCountGte: 5000 }), series(SERIES, BEST, { voteCountGte: 1500 })] },
    ],
  },
  {
    id: "streaming", title: T("Streaming services", "Plateformes"), about: T("What each service has in your country", "Ce que propose chaque plateforme dans votre pays"), shape: "LANDSCAPE", view: "ROWS",
    folders: [
      service("netflix", "Netflix", [8], /^netflix$/i),
      service("prime", "Prime Video", [119, 9], /prime video/i),
      service("disney", "Disney+", [337], /^disney/i),
      service("apple", "Apple TV+", [350], /^apple tv/i),
      service("max", "HBO Max", [1899], /max/i),
      service("canal", "Canal+", [381], /^canal/i),
      service("paramount", "Paramount+", [531, 2303], /^paramount/i),
      service("arte", "ARTE", [234], /^arte$/i),
      service("francetv", "France TV", [236], /^france/i),
      service("crunchyroll", "Crunchyroll", [283], /^crunchyroll$/i),
      service("hulu", "Hulu", [15], /^hulu$/i),
      service("peacock", "Peacock", [386], /^peacock/i),
      service("iplayer", "BBC iPlayer", [38], /iplayer/i),
    ],
  },
  {
    id: "genres", title: T("Genres", "Genres"), about: T("Popular and best of each genre", "Les plus populaires et les meilleurs de chaque genre"), shape: "SQUARE", view: "TABBED_GRID",
    folders: [
      genre("action", T("Action", "Action"), "💥", "28", "10759"),
      genre("adventure", T("Adventure", "Aventure"), "🧭", "12", null),
      genre("comedy", T("Comedy", "Comédie"), "😂", "35", "35"),
      genre("drama", T("Drama", "Drame"), "🎭", "18", "18"),
      genre("thriller", T("Thriller", "Thriller"), "🔪", "53", null),
      genre("crime", T("Crime", "Policier"), "🕵️", "80", "80"),
      genre("mystery", T("Mystery", "Mystère"), "🔎", "9648", "9648"),
      genre("scifi", T("Science fiction", "Science-fiction"), "🚀", "878", "10765"),
      genre("fantasy", T("Fantasy", "Fantastique"), "🐉", "14", null),
      genre("romance", T("Romance", "Romance"), "💘", "10749", null),
      genre("horror", T("Horror", "Horreur"), "👻", "27", null),
      genre("animation", T("Animation", "Animation"), "🎨", "16", "16"),
      genre("history", T("History", "Histoire"), "🏛️", "36", null),
      genre("war", T("War", "Guerre"), "🎖️", "10752", "10768"),
      genre("western", T("Western", "Western"), "🤠", "37", "37"),
      genre("documentary", T("Documentary", "Documentaire"), "🌍", "99", "99"),
    ],
  },
  {
    id: "decades", title: T("Decades", "Décennies"), about: T("From the 1950s to today", "Des années 1950 à aujourd'hui"), shape: "SQUARE", view: "TABBED_GRID",
    folders: [2020, 2010, 2000, 1990, 1980, 1970, 1960, 1950].map(decade),
  },
  {
    id: "studios", title: T("Studios", "Studios"), about: T("The films of the great studios", "Les films des grands studios"), shape: "LANDSCAPE", view: "TABBED_GRID",
    folders: [
      studio("disney", "Disney", 2, /walt disney pictures/i, "🏰"),
      studio("pixar", "Pixar", 3, /pixar/i, "💡"),
      studio("ghibli", "Studio Ghibli", 10342, /ghibli/i, "🌳"),
      studio("dreamworks", "DreamWorks Animation", 521, /dreamworks animation/i, "🌙"),
      studio("illumination", "Illumination", 6704, /illumination/i, "🍌"),
      studio("marvel", "Marvel Studios", 420, /marvel studios/i, "🦸"),
      studio("dc", "DC Studios", 184898, /dc studios/i, "🦇"),
      studio("lucasfilm", "Lucasfilm", 1, /lucasfilm/i, "🌌"),
      studio("warner", "Warner Bros.", 174, /warner bros/i),
      studio("universal", "Universal", 33, /universal pictures/i, "🌐"),
      studio("paramount", "Paramount", 4, /paramount/i, "🏔️"),
      studio("columbia", "Columbia", 5, /columbia/i, "🗽"),
      studio("fox", "20th Century Studios", 25, /20th century/i),
      studio("a24", "A24", 41077, /^a24$/i, "🎞️"),
      studio("blumhouse", "Blumhouse", 3172, /blumhouse/i, "🔪"),
      studio("gaumont", "Gaumont", 9, /gaumont/i, "🌼"),
      studio("studiocanal", "StudioCanal", 694, /studiocanal/i),
    ],
  },
  {
    id: "sagas", title: T("Sagas", "Sagas"), about: T("Film series, in order", "Les séries de films, dans l'ordre"), shape: "POSTER", view: "TABBED_GRID",
    folders: [
      saga("star-wars", same("Star Wars"), 10, /star wars/i, "⚔️"),
      saga("harry-potter", same("Harry Potter"), 1241, /harry potter/i, "⚡"),
      saga("fantastic-beasts", T("Fantastic Beasts", "Les Animaux fantastiques"), 435259, /fantastic beasts/i, "🪄"),
      saga("lotr", T("The Lord of the Rings", "Le Seigneur des anneaux"), 119, /lord of the rings/i, "💍"),
      saga("hobbit", T("The Hobbit", "Le Hobbit"), 121938, /hobbit/i, "🐲"),
      saga("avengers", same("Avengers"), 86311, /avengers/i, "🛡️"),
      saga("spider-man", same("Spider-Man"), 531241, /spider-?man/i, "🕷️"),
      saga("x-men", same("X-Men"), 748, /x-men/i, "🧬"),
      saga("dark-knight", T("The Dark Knight", "The Dark Knight"), 263, /dark knight/i, "🦇"),
      saga("bond", same("James Bond"), 645, /james bond/i, "🍸"),
      saga("mission-impossible", same("Mission: Impossible"), 87359, /mission: ?impossible/i, "🧨"),
      saga("indiana-jones", same("Indiana Jones"), 84, /indiana jones/i, "🤠"),
      saga("pirates", T("Pirates of the Caribbean", "Pirates des Caraïbes"), 295, /pirates of the caribbean/i, "🏴‍☠️"),
      saga("back-to-the-future", T("Back to the Future", "Retour vers le futur"), 264, /back to the future/i, "🚗"),
      saga("jurassic", same("Jurassic Park"), 328, /jurassic/i, "🦖"),
      saga("fast-furious", same("Fast & Furious"), 9485, /fast/i, "🏎️"),
      saga("matrix", same("Matrix"), 2344, /matrix/i, "🕶️"),
      saga("dune", same("Dune"), 726871, /dune/i, "🏜️"),
      saga("avatar", same("Avatar"), 87096, /avatar/i, "🌿"),
      saga("alien", same("Alien"), 8091, /alien/i, "👽"),
      saga("hunger-games", same("Hunger Games"), 131635, /hunger games/i, "🏹"),
      saga("rocky", same("Rocky"), 1575, /rocky/i, "🥊"),
      saga("oceans", T("Ocean's", "Ocean's"), 304, /ocean/i, "🎰"),
      saga("john-wick", same("John Wick"), 404609, /john wick/i, "🐕"),
      saga("asterix", T("Asterix & Obelix", "Astérix et Obélix"), 2396, /ast[eé]rix/i, "🐗"),
      saga("toy-story", same("Toy Story"), 10194, /toy story/i, "🧸"),
      saga("shrek", same("Shrek"), 2150, /shrek/i, "🧅"),
      saga("ice-age", T("Ice Age", "L'Âge de glace"), 8354, /ice age/i, "🧊"),
      saga("despicable-me", T("Despicable Me", "Moi, moche et méchant"), 86066, /despicable me/i, "🍌"),
      saga("dragon", T("How to Train Your Dragon", "Dragons"), 89137, /train your dragon/i, "🐉"),
    ],
  },
  {
    id: "awards", title: T("Award winners", "Films primés"), about: T("Every winner, newest first", "Tous les lauréats, du plus récent au plus ancien"), shape: "POSTER", view: "TABBED_GRID",
    folders: [
      winners("oscar", T("Oscar for Best Picture", "Oscar du meilleur film"), "🏆", AWARDS.oscar),
      winners("palme", T("Palme d'Or", "Palme d'or"), "🌿", AWARDS.palme),
      winners("lion", T("Golden Lion", "Lion d'or"), "🦁", AWARDS.lion),
    ],
  },
  {
    id: "kids", title: T("Kids", "Enfants"), about: T("Family and animated films rated PG or lower, and children's series", "Films familiaux et d'animation classés PG ou moins, et séries pour enfants"), shape: "LANDSCAPE", view: "ROWS",
    folders: [
      {
        id: "films", title: FILMS, emoji: "🍿", rows: [
          ask("kids-films", T("Popular", "Populaires"), "movie", POPULAR, { ...FOR_KIDS, "vote_count.gte": 100 }),
          ask("kids-best", T("Best", "Meilleurs"), "movie", BEST, { ...FOR_KIDS, "vote_count.gte": 1500 }),
          ask("kids-new", T("New", "Nouveautés"), "movie", POPULAR, { ...FOR_KIDS, "primary_release_date.gte": "$today-365", "primary_release_date.lte": "$today", "vote_count.gte": 10 }),
          ask("kids-classics", T("Classics", "Classiques"), "movie", "vote_count.desc", { ...FOR_KIDS, "primary_release_date.lte": "1999-12-31", "vote_count.gte": 300 }),
        ],
      },
      { id: "series", title: SERIES, emoji: "🧩", rows: [ask("kids-series", T("Popular", "Populaires"), "series", POPULAR, { with_genres: "10762", "vote_count.gte": 20 }), ask("kids-series-best", T("Best", "Meilleures"), "series", BEST, { with_genres: "10762", "vote_count.gte": 150 })] },
    ],
  },
  {
    id: "anime", title: T("Anime", "Anime"), about: T("Series and films from Japan", "Séries et films du Japon"), shape: "POSTER", view: "ROWS",
    folders: [
      {
        id: "series", title: SERIES, emoji: "🌸", rows: [
          series(T("Popular", "Populaires"), POPULAR, JAPAN), series(T("Best", "Meilleures"), BEST, best(JAPAN, 400)),
          ask("anime-new", T("New", "Nouveautés"), "series", POPULAR, { with_genres: "16", with_original_language: "ja", "first_air_date.gte": "$today-120", "first_air_date.lte": "$today" }),
        ],
      },
      { id: "films", title: FILMS, emoji: "🎏", rows: [films(T("Popular", "Populaires"), POPULAR, JAPAN), films(T("Best", "Meilleurs"), BEST, best(JAPAN, 400))] },
    ],
  },
  {
    id: "french", title: T("French cinema", "Cinéma français"), about: T("Films and series from France", "Films et séries de France"), shape: "POSTER", view: "ROWS",
    folders: [
      {
        id: "films", title: FILMS, emoji: "🥖", rows: [
          films(T("Popular", "Populaires"), POPULAR, FRENCH), films(T("Best", "Meilleurs"), BEST, best(FRENCH, 400)),
          ask("french-new", T("New", "Nouveautés"), "movie", POPULAR, { with_original_language: "fr", with_origin_country: "FR", "primary_release_date.gte": "$today-270", "primary_release_date.lte": "$today", "vote_count.gte": 5 }),
        ],
      },
      { id: "comedies", title: T("Comedies", "Comédies"), emoji: "😂", rows: [films(T("Popular", "Populaires"), "vote_count.desc", { ...FRENCH, withGenres: "35" }), films(T("Best", "Meilleures"), BEST, best({ ...FRENCH, withGenres: "35" }, 250))] },
      { id: "crime", title: T("Crime and thrillers", "Policiers et thrillers"), emoji: "🕵️", rows: [films(T("Popular", "Populaires"), "vote_count.desc", { ...FRENCH, withGenres: "80|53" }), films(T("Best", "Meilleurs"), BEST, best({ ...FRENCH, withGenres: "80|53" }, 200))] },
      { id: "classics", title: T("Classics", "Classiques"), emoji: "🎞️", rows: [films(T("Before 1980", "Avant 1980"), "vote_count.desc", { ...FRENCH, releaseDateLte: "1979-12-31" }), films(T("1980s and 1990s", "Années 1980 et 1990"), "vote_count.desc", { ...FRENCH, releaseDateGte: "1980-01-01", releaseDateLte: "1999-12-31" })] },
      { id: "series", title: SERIES, emoji: "📺", rows: [series(T("Popular", "Populaires"), POPULAR, FRENCH), series(T("Best", "Meilleures"), BEST, best(FRENCH, 50))] },
    ],
  },
];

export const isAddonRow = (r: Row): r is AddonRow => "ask" in r;
export const ADDON_ROWS: ReadonlyMap<string, AddonRow> = new Map(PRESETS.flatMap((p) => p.folders.flatMap((f) => f.rows.filter(isAddonRow).map((r) => [r.id, r] as const))));
