// The server of the family's streams, and addons that say what they give, in memory, for the tests and the demo.

export function fakeStreams(url: string, key: string, addons: Record<string, unknown[]> = {}) {
  /** What the server was told, by profile. */
  const open = new Map<string, { token: string; lang: string; scope: string }>();
  const state = { down: false };
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  const f = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(input));
    if (u.origin !== url) {
      const resources = addons[u.hostname];
      if (!resources) throw new TypeError("fetch failed");
      return json({ id: u.hostname, resources });
    }
    if (state.down) return json({ error: "down" }, 500);
    // The family's own addon says what it gives like any other, at an open address.
    const asked = /^\/u\/([^/]+)\/addon\/manifest\.json$/.exec(u.pathname)?.[1];
    if (asked) return [...open.values()].some((x) => x.token === asked) ? json({ id: u.hostname, resources: ["stream"] }) : json({ error: "not found" }, 404);
    if ((init.headers as Record<string, string>)?.authorization !== `Bearer ${key}`) return json({ error: "wrong key" }, 401);
    const { id, token, lang, scope } = JSON.parse(String(init.body));
    if (u.pathname === "/admin/tenant") return open.set(id, { token, lang, scope }), json({ id, lang, scope });
    if (u.pathname === "/admin/tenant/remove") return open.delete(id), json({ ok: true });
    return json({ error: "not found" }, 404);
  }) as typeof fetch;
  return { fetch: f, open, state };
}
