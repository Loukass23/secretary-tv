// MDBList reads fine from a web page, but refuses the question a browser asks before it sends a change. These few changes
// go through here (docs/phone.md); the key comes in a header, so that no address holds it, and nothing is kept.
const API = "https://api.mdblist.com";
const PATHS = new Set(["/sync/watched", "/sync/watched/remove", "/watchlist/items/add", "/watchlist/items/remove", "/scrobble/clear"]);
const BODY_MAX = 200_000;

export async function passToMdblist(req: Request, path: string, f: typeof fetch = fetch): Promise<Response> {
  const url = new URL(req.url);
  const no = (status: number) => Response.json({ error: "refused" }, { status, headers: { "cache-control": "no-store" } });
  if (req.method !== "POST" || !PATHS.has(path)) return no(404);
  // Only the app's own pages: anyone else can ask MDBList themselves.
  if (req.headers.get("origin") !== url.origin) return no(403);
  const key = req.headers.get("x-mdblist-key") ?? "";
  if (!/^[\w-]{10,100}$/.test(key)) return no(400);
  const body = await req.text();
  if (body.length > BODY_MAX) return no(413);
  try {
    const res = await f(`${API}${path}?${new URLSearchParams({ apikey: key })}`, { method: "POST", headers: { "content-type": "application/json" }, body });
    const retry = res.headers.get("retry-after");
    return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json", "cache-control": "no-store", ...(retry && { "retry-after": retry }) } });
  } catch {
    return no(502);
  }
}
