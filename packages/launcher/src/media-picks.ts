// What the Cinema, Shows and Anime cards hold under Continue watching: the profile's own list first, then the day's
// titles, the genres and what the assistant brought. A title watched whole, or a show that is up to date, is on none of
// them, and no title is there twice. Pure, so it is unit tested; app.tsx draws the rows.
import type { SearchResult } from "./apps.ts";
import { titleKeys } from "./card-covers.ts";

export const LIST_ROW = "My List";
/** The rows' names, in English as the genres': app.tsx draws them, in the viewer's language. */
const [ASKED_ROW, DAY_ROW] = ["For you", "Tonight's picks"];

export interface TitleRow {
  /** Where the row's look is kept, after the card's key (row-look.ts). */
  look: string;
  label: string;
  hits: SearchResult[];
  /** The day's list, or what the assistant found: how the row is ranked and what its menu offers. */
  from: "list" | "day" | "asked" | "genre" | "more";
}

export interface CardSources {
  /** In progress: shown already. */
  going: readonly { id: string; name: string }[];
  /** My List, the last added first. */
  saved: readonly SearchResult[];
  /** The day's titles, best first. */
  day: readonly SearchResult[];
  /** What the assistant was just asked for: it takes the day's place, watched or not. */
  asked?: readonly SearchResult[];
  genres: readonly { label: string; hits: readonly SearchResult[] }[];
  /** "Recommend me", under its own name. */
  more?: { label: string; hits: readonly SearchResult[] };
  /** Watched whole, or up to date (catalog-kit resume.ts tickedIds). */
  seen: ReadonlySet<string>;
  /** Taken off the day's titles by the viewer. */
  dismissed: readonly string[];
  /** A child's card has its own list and nothing else. */
  kids: boolean;
  max: number;
}

/** The rows in their order, without the empty ones. */
export function titleRows({ going, saved, day, asked, genres, more, seen, dismissed, kids, max }: CardSources): TitleRow[] {
  const used = new Set(going.flatMap(titleKeys));
  const take = (hits: readonly SearchResult[], n: number, ok: (r: SearchResult) => boolean): SearchResult[] => {
    const out: SearchResult[] = [];
    for (const r of hits) {
      if (out.length >= n) break;
      const keys = titleKeys(r.title);
      if (!ok(r) || keys.some((k) => used.has(k))) continue;
      for (const k of keys) used.add(k);
      out.push(r);
    }
    return out;
  };
  const fresh = (r: SearchResult) => !seen.has(r.title.id);
  const pictured = (r: SearchResult) => fresh(r) && !!r.title.poster;
  const list = (): TitleRow => ({ look: LIST_ROW, label: LIST_ROW, from: "list", hits: take(saved, max * 2, kids ? pictured : (r) => fresh(r) && !!r.title.name) });
  if (kids) return [list()].filter((r) => r.hits.length);
  // Titles without a poster would be blank slots, so what was asked for keeps only those that have one, if any has.
  const first: TitleRow | null = asked ? { look: "picks", label: ASKED_ROW, from: "asked", hits: take(asked, max, asked.some((r) => r.title.poster) ? (r) => !!r.title.poster : () => true) } : null;
  return [
    ...(first ? [first] : []),
    list(),
    ...(first ? [] : [{ look: "picks", label: DAY_ROW, from: "day" as const, hits: take(day, max, (r) => fresh(r) && !dismissed.includes(r.title.id)) }]),
    ...genres.map((g) => ({ look: g.label, label: g.label, from: "genre" as const, hits: take(g.hits, max, pictured) })),
    ...(more ? [{ look: more.label, label: more.label, from: "more" as const, hits: take(more.hits, max, fresh) }] : []),
  ].filter((r) => r.hits.length);
}

/** Two lists in turn, one of each: a folded card shows both what is in progress and what was kept for later. */
export function alternate<T>(a: readonly T[], b: readonly T[]): T[] {
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [...a.slice(i, i + 1), ...b.slice(i, i + 1)]).flat();
}
