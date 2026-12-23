import type { Media, Meta } from "@secretary/meta";
import { KIDS } from "./kids.ts";
import { PAGE, type Preview } from "./lists.ts";
import { ROWS, rowById, type Row } from "./rows.ts";
import { listsOf, type SetName } from "./sets.ts";

/** What the address's owner has: a child's lists, a set's, or the anime ones. */
export interface Kind {
  kids?: boolean;
  kit?: SetName | "";
  language?: string;
}
const rowsFor = ({ kids, kit }: Kind) => (kids ? KIDS : kit ? listsOf(kit).map((id) => rowById.get(id)!) : ROWS);

/** How a collection names these lists, whatever their address. */
export const LISTS_ID = "org.secretary.edge";
const HEADERS = { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" };
const json = (v: unknown, status = 200, cache = "no-store") => new Response(JSON.stringify(v), { status, headers: { ...HEADERS, "cache-control": cache } });

const manifest = (rows: readonly Row[], pages: boolean, french: boolean) => ({
  id: LISTS_ID,
  version: pages ? "1.1.0" : "1.0.0",
  name: "Secretary",
  description: "Lists with one id per show, so watched ticks fit. Data: TMDB and MDBList. Uses the TMDB API but is not endorsed or certified by TMDB.",
  types: ["anime", "movie", "series"],
  resources: ["catalog", ...(pages ? [{ name: "meta", types: ["movie", "series"], idPrefixes: ["tt"] }] : [])],
  idPrefixes: ["tt"],
  // Most are opened from the collections, not from the home screen.
  catalogs: rows.map((r) => ({ id: r.id, type: r.type, name: (french && r.fr) || r.name, pageSize: PAGE, showInHome: r.home === true, extra: [{ name: "skip", isRequired: false }] })),
  behaviorHints: { configurable: false, configurationRequired: false },
});

/** `path` is what follows the private part of the address. `who` is told for the manifest only: what a
 *  child's address may open is decided where the lists are read. A child's and a set's title pages come from here too: an
 *  addon that gives them for every title would bring its lists along. */
export async function answer(path: string, read: (row: Row, skip: number) => Promise<Preview[]>, who: Kind = {}, page?: (type: Media, imdb: string) => Promise<Meta | null>): Promise<Response> {
  if (path === "manifest.json") return json(manifest(rowsFor(who), Boolean(who.kids || who.kit), who.language?.startsWith("fr") === true), 200, "max-age=3600");
  const t = /^meta\/(movie|series)\/(tt\d{5,12})\.json$/.exec(path);
  if (t && page) {
    try {
      const meta = await page(t[1] as Media, t[2]);
      return meta ? json({ meta }, 200, "max-age=3600, stale-while-revalidate=86400, stale-if-error=604800") : json({ err: "not found" }, 404);
    } catch (e) {
      console.error("title:", e instanceof Error ? e.message : "failed");
      return json({ err: "unavailable" }, 502);
    }
  }
  const m = /^catalog\/([a-z]+)\/([^/]+?)(?:\/([^/]+))?\.json$/.exec(path);
  const row = m && rowById.get(decodeURIComponent(m[2]));
  if (!m || !row || row.type !== m[1]) return json({ err: "not found" }, 404);
  const n = Number(new URLSearchParams(m[3] ?? "").get("skip") ?? 0);
  const skip = Number.isInteger(n) && n > 0 ? Math.min(n, 1000) : 0;
  try {
    const personal = row.ask.kind === "watchlist" || row.ask.kind === "watching";
    return json({ metas: await read(row, skip) }, 200, personal ? "max-age=300" : "max-age=3600, stale-while-revalidate=86400, stale-if-error=604800");
  } catch (e) {
    console.error("lists:", e instanceof Error ? e.message : "failed");
    return json({ err: "unavailable" }, 502);
  }
}
