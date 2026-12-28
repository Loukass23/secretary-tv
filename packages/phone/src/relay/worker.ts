// The Worker's entry (docs/phone.md). Workers takes every export for a handler or a Durable Object class, so there is
// nothing else here.
import type { Env } from "./cf.ts";
import { passToMdblist } from "./mdblist.ts";
import { isKey } from "./protocol.ts";

export { Bell } from "./bell.ts";
export { Codes } from "./codes.ts";
export { TvLink } from "./link.ts";
export { Signer } from "./push.ts";
export { Shelf } from "./shelf.ts";

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/mdblist/")) return passToMdblist(req, url.pathname.slice("/mdblist".length));
    const list = /^\/lists\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (list) {
      const write = req.method === "POST";
      // Read by any app, as an addon is; changed by the app's own page alone.
      if (!isKey(list[1]) || (write && req.headers.get("origin") !== url.origin)) return new Response("Not found", { status: 404 });
      const init = write ? { method: "POST", headers: { "x-lists-key": req.headers.get("x-lists-key") ?? "" }, body: await req.text() } : { method: req.method };
      return env.SHELVES.get(env.SHELVES.idFromName(list[1])).fetch(new Request(`https://shelf${list[2] ?? "/"}`, init));
    }
    if (url.pathname === "/alerts/key" && req.method === "GET") return env.SIGNER.get(env.SIGNER.idFromName("signer")).fetch(new Request("https://signer/key"));
    const bell = /^\/alerts\/([^/]+)(\/(?:note|test|off))?$/.exec(url.pathname);
    if (url.pathname.startsWith("/alerts/")) {
      if (!bell || !isKey(bell[1]) || req.method !== "POST" || req.headers.get("origin") !== url.origin) return new Response("Not found", { status: 404 });
      const init = { method: "POST", headers: { "x-alerts-key": req.headers.get("x-alerts-key") ?? "" }, body: (await req.text()).slice(0, 8000) };
      return env.BELLS.get(env.BELLS.idFromName(bell[1])).fetch(new Request(`https://bell${bell[2] ?? "/"}?site=${encodeURIComponent(url.origin)}`, init));
    }
    // Pairing is asked by the app's own page. A TV's page has no origin of its own, and proves itself with its key.
    const own = req.method === "POST" && req.headers.get("origin") === url.origin;
    if (url.pathname === "/tv/code") return own ? env.CODES.get(env.CODES.idFromName("codes")).fetch(new Request("https://codes/find", { method: "POST", body: (await req.text()).slice(0, 200) })) : new Response("Not found", { status: 404 });
    const m = /^\/tv\/([^/]+)\/(ws|pair)$/.exec(url.pathname);
    if (!m || !isKey(m[1])) return url.pathname.startsWith("/tv/") ? new Response("Not found", { status: 404 }) : env.ASSETS.fetch(req);
    if (m[2] === "pair" && !own) return new Response("Not found", { status: 404 });
    const init = m[2] === "pair" ? { method: "POST", body: (await req.text()).slice(0, 2000) } : { headers: req.headers };
    return env.LINKS.get(env.LINKS.idFromName(m[1])).fetch(new Request(`https://link/${m[2]}?tv=${m[1]}`, init));
  },
};
