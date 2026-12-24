// A small YouTube in memory, for the tests and the demo: a few made-up channels to search for, look up and name.
export const uc = (n: number) => `UC${String(n).padStart(22, "0")}`;
export const CHANNELS = ["The Harbour", "Salt & Sea", "Low Tide", "Night Ferry", "Lighthouse Kitchen", "Landfall Science", "Marée haute", "Harbour Kids"].map((name, i) => ({ id: uc(i + 1), name, handle: `@${name.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}` }));

export function fakeYoutube() {
  const state = { down: false };
  const calls: { path: string; body: Record<string, any> }[] = [];
  const f = (async (input: string, init: RequestInit = {}) => {
    const u = new URL(String(input));
    const body = init.body ? JSON.parse(String(init.body)) : {};
    calls.push({ path: u.pathname + u.search, body });
    if (state.down) throw new TypeError("fetch failed");
    if (u.pathname === "/feeds/videos.xml") {
      const c = CHANNELS.find((x) => x.id === u.searchParams.get("channel_id"));
      return c ? new Response(`<?xml version="1.0"?><feed><title>${c.name.replace("&", "&amp;")}</title><entry><title>A video</title></entry></feed>`) : new Response("", { status: 404 });
    }
    if (u.pathname.endsWith("/navigation/resolve_url")) {
      const c = CHANNELS.find((x) => body.url.endsWith(`/${x.handle}`));
      return c ? Response.json({ endpoint: { browseEndpoint: { browseId: c.id } } }) : new Response("{}", { status: 404 });
    }
    const wanted = String(body.query ?? "").toLowerCase();
    return Response.json(CHANNELS.filter((c) => c.name.toLowerCase().includes(wanted)).map((c) => ({ compactChannelRenderer: { channelId: c.id, title: { runs: [{ text: c.name }] }, subscriberCountText: { runs: [{ text: c.handle }] }, videoCountText: { runs: [{ text: body.context.client.hl === "fr" ? "12 k abonnés" : "12K subscribers" }] } } })));
  }) as typeof fetch;
  return { fetch: f, state, calls };
}
