// The lists a child's profile may read: for under sevens. TMDB's own filter passes a film when any one of its ratings
// fits, so every title is looked at again here, and what no one has rated is left out.
import type { Row, TmdbAsk } from "./rows.ts";

/** A title's ratings by country, as TMDB has them: a film can have several. */
export type Ratings = Readonly<Record<string, readonly string[]>>;

/** Rated for everyone in the US, and nowhere we look rated for older children. */
export function forUnderSeven(kind: "tv" | "movie", by: Ratings): boolean {
  const us = by.US ?? [];
  return us.length > 0 && us.every((r) => r === (kind === "tv" ? "TV-Y" : "G"))
    && (by.FR ?? []).every((r) => /^(U|TP|tous publics)$/i.test(r)) && (by.GB ?? []).every((r) => r === "U");
}

type P = Readonly<Record<string, string | number>>;
type Sort = TmdbAsk["sort"];
// Not thrillers, horror, crime or war.
const FILM: P = { certification_country: "US", certification: "G", with_genres: "16|10751", without_genres: "27,53,80,10752" };
const SHOW: P = { with_genres: 10762 };
const film = (id: string, name: string, sort: Sort, p: P): Row => ({ id: `kids.${id}`, name, type: "movie", kids: true, ask: { kind: "tmdb", film: { ...FILM, ...p }, sort, world: true, kids: true } });
const show = (id: string, name: string, sort: Sort, p: P): Row => ({ id: `kids.${id}`, name, type: "series", kids: true, ask: { kind: "tmdb", tv: { ...SHOW, ...p }, sort, world: true, kids: true } });
const POPULAR = "popularity.desc", BEST = "vote_average.desc", KNOWN = "vote_count.desc";

export const KIDS: readonly Row[] = [
  film("films", "Popular films", POPULAR, { "vote_count.gte": 50 }),
  film("films-best", "Best films", BEST, { "vote_count.gte": 300 }),
  film("films-new", "New films", POPULAR, { "primary_release_date.gte": "$today-540", "primary_release_date.lte": "$today", "vote_count.gte": 5 }),
  show("series", "Popular series", POPULAR, { "vote_count.gte": 5 }),
  show("series-best", "Best series", BEST, { "vote_count.gte": 30 }),
  show("series-new", "New series", POPULAR, { "first_air_date.gte": "$today-1095", "first_air_date.lte": "$today" }),
  film("disney", "Disney and Pixar", KNOWN, { with_companies: "2|3|6125" }),
  film("classics", "Classics", KNOWN, { "primary_release_date.lte": "1999-12-31" }),
  film("japan", "From Japan", KNOWN, { with_original_language: "ja", "vote_count.gte": 200 }),
  film("christmas", "Christmas", POPULAR, { with_keywords: 207317, "vote_count.gte": 10 }),
];

type Words = Record<"en" | "fr", string>;
const w = (en: string, fr: string): Words => ({ en, fr });
const TITLE = w("Kids", "Enfants");
const ALL = [w("Popular", "Populaires"), w("Best", "Meilleurs"), w("New", "Nouveautés")];
export const FOLDERS: readonly { id: string; title: Words; emoji: string; rows: readonly [id: string, title: Words][] }[] = [
  { id: "films", title: w("Films", "Films"), emoji: "🍿", rows: [["kids.films", ALL[0]], ["kids.films-best", ALL[1]], ["kids.films-new", ALL[2]]] },
  { id: "series", title: w("Series", "Séries"), emoji: "🧩", rows: [["kids.series", ALL[0]], ["kids.series-best", w("Best", "Meilleures")], ["kids.series-new", ALL[2]]] },
  { id: "disney", title: w("Disney and Pixar", "Disney et Pixar"), emoji: "🏰", rows: [["kids.disney", w("Films", "Films")]] },
  { id: "classics", title: w("Classics", "Classiques"), emoji: "📼", rows: [["kids.classics", w("Films", "Films")]] },
  { id: "japan", title: w("From Japan", "Du Japon"), emoji: "🎏", rows: [["kids.japan", w("Films", "Films")]] },
  { id: "christmas", title: w("Christmas", "Noël"), emoji: "🎄", rows: [["kids.christmas", w("Films", "Films")]] },
];

/** The collection a child's profile gets, with `$BASE` and `$ORIGIN` for the manager to fill in. */
export function kidsKit(lang: "en" | "fr", cover: (folder: string) => string | undefined, addonId: string) {
  const types = new Map(KIDS.map((r) => [r.id, r]));
  // The manager's own Kids collection has this id: it is replaced in place.
  const id = "sectv:kids";
  return [{
    id, title: TITLE[lang], pinToTop: true, viewMode: "ROWS", showAllTab: false, focusGlowEnabled: true, backdropImageUrl: null,
    folders: FOLDERS.map((f) => {
      const catalogSources = f.rows.map(([row, title]) => ({ addonId, addonName: "Secretary", addonBaseUrl: "$BASE", type: types.get(row)!.type, catalogId: row, catalogName: types.get(row)!.name, genre: null, title: title[lang] }));
      return {
        id: `${id}:${f.id}`, title: f.title[lang], hideTitle: false, tileShape: "LANDSCAPE", coverEmoji: f.emoji, coverImageUrl: cover(f.id) ?? null,
        focusGifUrl: null, focusGifEnabled: true, heroVideoUrl: null, heroBackdropUrl: null, titleLogoUrl: null,
        sources: catalogSources.map((s) => ({ provider: "addon", ...s })), catalogSources,
      };
    }),
  }];
}
