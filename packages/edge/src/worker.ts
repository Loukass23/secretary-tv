import { answer } from "./addon.ts";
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
    const home = (path: string) => env.HOME.get(env.HOME.idFromName("home")).fetch(new Request(`https://home${path}${url.search}`, req.method === "POST" ? { method: "POST", body } : undefined));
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
      if (req.method !== (/^\/admin\/(status|snapshot|state)$/.test(url.pathname) ? "GET" : "POST")) return missing();
      return home(url.pathname);
    }
    const m = /^\/a\/([^/]+)\/(.+)$/.exec(url.pathname);
    if (m && req.method === "GET" && env.ADDON_TOKEN && (await same(m[1], env.ADDON_TOKEN))) {
      return answer(m[2], (row, skip) => titles(async (n) => {
        const r = await home(`/page/${row.id}/${n}`);
        if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error ?? "failed");
        return (await r.json()) as Page;
      }, skip));
    }
    return missing();
  },
};
