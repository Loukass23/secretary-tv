import { answer, type Kind } from "./addon.ts";
import type { Meta } from "@secretary/meta";
import type { Env } from "./home.ts";
import { type Page, titles } from "./lists.ts";
import { SETUP } from "./setup.ts";

export { Home } from "./home.ts";

/** Compared as hashes, so the time taken says nothing about the key. */
async function same(a: string, b: string): Promise<boolean> {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
}

const missing = () => new Response("Not found", { status: 404 });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const body = req.method === "POST" ? await req.text() : undefined;
    const home = (path: string, search = url.search) => env.HOME.get(env.HOME.idFromName("home")).fetch(new Request(`https://home${path}${search}`, req.method === "POST" ? { method: "POST", body } : undefined));
    if (url.pathname === "/setup") {
      return new Response(SETUP, {
        headers: {
          "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        },
      });
    }
    if (url.pathname.startsWith("/admin/")) {
      const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
      if (!env.ADMIN_KEY || !(await same(given, env.ADMIN_KEY))) return Response.json({ error: "wrong key" }, { status: 401 });
      // Anything that starts or finishes a sign-in changes something.
      if (req.method !== (/^\/admin\/(status|snapshot|state|memory)$/.test(url.pathname) ? "GET" : "POST")) return missing();
      return home(url.pathname);
    }
    const m = /^\/a\/([^/]+)\/(.+)$/.exec(url.pathname);
    if (m && req.method === "GET" && m[1].length <= 64) {
      const t = encodeURIComponent(m[1]);
      // The lists are asked for page by page, and each page asks whose address it is; the manifest has to ask by itself.
      let who: Kind = {};
      if (m[2] === "manifest.json") {
        const known = await home("/tenant", `?t=${t}`);
        if (!known.ok) return missing();
        who = (await known.json()) as Kind;
      }
      return answer(m[2], (row, skip) => titles(async (n) => {
        const r = await home(`/page/${row.id}/${n}`, `?t=${t}`);
        if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error ?? "failed");
        return (await r.json()) as Page;
      }, skip, row.ask.kind === "tmdb" ? row.ask.top : undefined), who, async (type, imdb) => {
        const r = await home(`/title/${type}/${imdb}`, `?t=${t}`);
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error ?? "failed");
        return (await r.json()) as Meta;
      }, (type, words, skip) => titles(async (n) => {
        const r = await home(`/search/${type}/${n}`, `?t=${t}&q=${encodeURIComponent(words)}`);
        if (r.status === 404) return { items: [], end: true };
        if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error ?? "failed");
        return (await r.json()) as Page;
      }, skip));
    }
    return missing();
  },
};
