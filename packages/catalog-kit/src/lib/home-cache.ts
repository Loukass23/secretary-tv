import { readJson, whenIdle, writeJson } from "@secretary/tv-kit";
import { currentOwner } from "./owner.ts";
import type { CatalogType, HomeRow, Title } from "./types.ts";

const MAX_PER_ROW = 30;
const keyFor = (type: CatalogType) => `sectv.${type}.home.v2`;

/** One profile's rows at a time: they hold its addons' catalogs, so another profile never starts on them. */
interface Cached {
  owner: string | null;
  rows: HomeRow[];
}

/** Only what the first frame needs: ids, names and the poster URL when the catalog gave one (IMDb ids derive theirs). */
const slim = (m: Title): Title => ({ id: m.id, name: m.name, year: m.year, rating: m.rating, poster: m.poster });

export function loadHome(type: CatalogType): HomeRow[] {
  const c = readJson<Cached>(keyFor(type));
  return c && c.owner === currentOwner() && Array.isArray(c.rows) ? c.rows : [];
}

export function saveHome(type: CatalogType, rows: HomeRow[]): void {
  const snapshot = rows.map((r) => ({ ...r, items: r.items.slice(0, MAX_PER_ROW).map(slim) }));
  const owner = currentOwner();
  whenIdle(() => writeJson(keyFor(type), { owner, rows: snapshot } satisfies Cached));
}
