import { PAGE, type Preview } from "./lists.ts";
import { ROWS, rowById, type Row } from "./rows.ts";

/** How a collection names these lists, whatever their address. */
export const LISTS_ID = "org.secretary.edge";
const HEADERS = { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" };
const json = (v: unknown, status = 200, cache = "no-store") => new Response(JSON.stringify(v), { status, headers: { ...HEADERS, "cache-control": cache } });

const manifest = {
  id: LISTS_ID,
  version: "1.0.0",
  name: "Secretary",
  description: "Lists with one id per show, so watched ticks fit. Data: TMDB and MDBList. Uses the TMDB API but is not endorsed or certified by TMDB.",
  types: ["anime", "movie", "series"],
  resources: ["catalog"],
  idPrefixes: ["tt"],
  // Most are opened from the collections, not from the home screen.
  catalogs: ROWS.map((r) => ({ id: r.id, type: r.type, name: r.name, pageSize: PAGE, showInHome: r.home === true, extra: [{ name: "skip", isRequired: false }] })),
  behaviorHints: { configurable: false, configurationRequired: false },
};

/** `path` is what follows the private part of the address. */
export async function answer(path: string, read: (row: Row, skip: number) => Promise<Preview[]>): Promise<Response> {
  if (path === "manifest.json") return json(manifest, 200, "max-age=3600");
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
