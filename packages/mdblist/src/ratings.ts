import type { MdbTitle } from "./client.ts";

export interface Rating {
  /** Whose it is, by name: no logos. */
  source: string;
  value: string;
}

/** The sources a title page names, in its order, and how each writes its own. */
const SHOWN: readonly [id: string, name: string, write: (n: number) => string][] = [
  ["imdb", "IMDb", (n) => n.toFixed(1)],
  ["tomatoes", "Rotten Tomatoes", (n) => `${Math.round(n)}%`],
  ["metacritic", "Metacritic", (n) => String(Math.round(n))],
  ["letterboxd", "Letterboxd", (n) => n.toFixed(1)],
];

/** What MDBList knows of a title's ratings; sources without one, and anything unreadable, are left out. Pure. */
export function ratingsOf(t: Pick<MdbTitle, "score" | "ratings">): Rating[] {
  const given = new Map<string, number>();
  for (const r of Array.isArray(t.ratings) ? (t.ratings as { source?: unknown; value?: unknown }[]) : []) {
    const n = typeof r?.value === "string" ? Number(r.value) : r?.value;
    if (typeof r?.source === "string" && typeof n === "number" && n > 0) given.set(r.source, n);
  }
  const out = SHOWN.flatMap(([id, source, write]) => (given.has(id) ? [{ source, value: write(given.get(id)!) }] : []));
  return typeof t.score === "number" && t.score > 0 ? [...out, { source: "MDBList", value: String(Math.round(t.score)) }] : out;
}
