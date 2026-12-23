import { test } from "node:test";
import assert from "node:assert/strict";
import type { HistoryView } from "../src/history.ts";
import type { Outcome, Plan } from "../src/changes.ts";
import { replacedBases } from "../src/tv.ts";
import type { FakeAccount } from "./fake-nuvio.ts";
import { fakeTmdb } from "./fake-tmdb.ts";
import { EDGE, setup } from "./harness.ts";

const D = "2026-12-01T00:00:00.000Z";
const T = Date.parse(D);
const old = { provider: "addon", addonId: "lists", addonBaseUrl: "https://lists.example/USER-KEY", type: "anime", catalogId: "x", title: "X" };
const accounts = (): FakeAccount[] => [{
  id: "home",
  profiles: [
    { index: 1, name: "Parents", keys: { mdblist: "MDB-KEY-1234" },
      addons: [{ url: "https://lists.example/USER-KEY/manifest.json", name: "Lists" }, { url: "https://films.example/manifest.json", name: "Films" }, { url: "http://localhost:7100/secretary-addon/abcdefghijklmnopqrstuvwxyz012345/manifest.json", name: "Secretary" }],
      collections: [{ id: "own", title: "Mine", folders: [{ id: "f", title: "F", sources: [{ provider: "tmdb", tmdbId: 1 }] }] }, { id: "kit-studios", title: "Studios", folders: [{ id: "m", title: "MAPPA", sources: [old] }] }] },
    { index: 2, name: "Kids", sharesAddons: true },
    { index: 3, name: "Guest" },
  ],
}];
type Kit = { id: string; title: string; folders: { title: string; coverImageUrl: string; sources: { addonBaseUrl: string; title: string }[] }[] };

async function ready(options: Parameters<typeof setup>[0] = {}) {
  const list = accounts();
  const s = setup({ accounts: list, edge: true, ...options });
  const admin = await s.admin();
  const { linkId } = await s.link(admin, "home");
  const at = (profile: number) => ({ linkId: linkId!, profile });
  const run = async (order: Record<string, unknown>) => {
    const plans = (await admin.call<Plan[]>("POST", "/plan", { order })).body;
    const tokens = Object.fromEntries(plans.flatMap((p) => (p.token ? [[`${p.linkId}/${p.profile}`, p.token]] : [])));
    return { plans, apply: async () => (await admin.call<Outcome[]>("POST", "/apply", { order, tokens })).body };
  };
  return { ...s, admin, at, run, profiles: list[0].profiles };
}

test("the TV set-up puts the kit, its addon and pictures on a profile, and can be undone", async () => {
  const s = await ready();
  const before = structuredClone(s.profiles[0]);
  const { plans, apply } = await s.run({ do: "tv", targets: [s.at(1)], off: true });
  assert.equal(plans[0].error, undefined);
  assert.equal(s.edge.tenants.size, 0, "a preview tells nobody");
  assert.ok(plans[0].lines.some((l) => l.what === "off" && l.name === "Lists"));
  assert.ok(!JSON.stringify(plans).includes("USER-KEY") && !JSON.stringify(plans).includes(`${EDGE}/a/`), "no address in what the browser gets");
  assert.deepEqual((await apply()).map((o) => o.status), ["done"]);

  const p = s.profiles[0];
  const [tenant] = [...s.edge.tenants.values()];
  const base = `${EDGE}/a/${tenant.token}`;
  assert.deepEqual([tenant.mdblist, tenant.language, tenant.region], ["MDB-KEY-1234", "fr-FR", "FR"]);
  assert.deepEqual(p.addons!.map((a) => [a.name, a.enabled]), [["Lists", false], ["Films", true], ["Secretary", true]]);
  assert.equal(p.addons![2].url, `${base}/manifest.json`);
  const kit = p.collections as Kit[];
  assert.deepEqual(kit.map((c) => c.title), ["Mine", "Studios d'anime", "Découvrir - Anime", "Plateformes"]);
  assert.equal(kit[1].folders[0].sources[0].addonBaseUrl, base);
  assert.equal(kit[1].folders[0].coverImageUrl, `${EDGE}/art/m.webp`);
  assert.deepEqual(kit[2].folders.map((f) => f.title), ["À voir", "Tendances"]);
  assert.equal((kit[2].folders[1] as { heroBackdropUrl?: string }).heroBackdropUrl, `${EDGE}/art/th.webp`);

  const again = await s.run({ do: "tv", targets: [s.at(1)], off: true });
  assert.equal(again.plans[0].token, undefined, "a second time changes nothing");
  const [change] = (await s.admin.call<{ id: string }[]>("GET", "/admin/changes")).body;
  await (await s.run({ do: "undo", change: change.id })).apply();
  assert.deepEqual([p.addons, (p.collections as Kit[]).map((c) => c.id)], [before.addons!.map((a) => ({ enabled: true, ...a })), ["own", "kit-studios"]]);
});

test("without an MDBList key there is no watchlist; one can be given", async () => {
  const s = await ready();
  await (await s.run({ do: "tv", targets: [s.at(3)], off: false })).apply();
  const folders = () => (s.profiles[2].collections as Kit[]).find((c) => c.id === "kit-anime")!.folders.length;
  assert.equal(folders(), 1);
  const key = `${s.at(3).linkId}/3`;
  assert.equal((await s.admin.call("POST", "/plan", { order: { do: "tv", targets: [s.at(3)], mdblist: { [key]: "no spaces!" } } })).status, 400);
  await (await s.run({ do: "tv", targets: [s.at(3)], off: false, mdblist: { [key]: "NEW-KEY-12345" } })).apply();
  assert.deepEqual([folders(), s.profiles[2].keys?.mdblist], [2, "NEW-KEY-12345"]);
});

test("a profile that uses profile 1's addons reads its lists through it, and profile 1 comes first", async () => {
  const s = await ready();
  assert.equal((await s.run({ do: "tv", targets: [s.at(2)], off: false })).plans[0].error, "tv-first");
  const out = await (await s.run({ do: "tv", targets: [s.at(2), s.at(1)], off: false })).apply();
  assert.deepEqual(out.map((o) => [o.profile, o.status]), [[1, "done"], [2, "done"]]);
  assert.equal(s.edge.tenants.size, 1);
  const kids = s.profiles[1];
  assert.equal(kids.addons, undefined);
  assert.equal((kids.collections as Kit[])[0].folders.length, 1, "not someone else's watchlist");
  assert.equal((kids.collections as Kit[])[0].folders[0].sources[0].addonBaseUrl, `${EDGE}/a/${[...s.edge.tenants.values()][0].token}`);
});

test("another country gets no streaming services; without Secretary Edge there is no set-up; when it is down nothing is written", async () => {
  const s = await ready();
  await s.admin.call("PUT", `/admin/locales/${s.at(3).linkId}/3`, { lang: "en", region: "US", details: false });
  await (await s.run({ do: "tv", targets: [s.at(3)], off: false })).apply();
  assert.deepEqual((s.profiles[2].collections as Kit[]).map((c) => c.title), ["Discover - Anime", "Anime Studios"]);

  s.edge.state.down = "/admin/tenant";
  const { apply } = await s.run({ do: "tv", targets: [s.at(1)], off: false });
  assert.deepEqual((await apply()).map((o) => o.error), ["edge"]);
  assert.equal((s.profiles[0].collections as Kit[]).length, 2);

  const bare = await ready({ edge: false });
  assert.equal((await bare.admin.call<{ error: string }>("POST", "/plan", { order: { do: "tv", targets: [bare.at(1)] } })).body.error, "no-edge");
});

test("history: shown first, then written to both, and the second time there is nothing", async () => {
  const mdb = { films: [{ imdb: "tt1", title: "Film", at: D }], shows: [{ imdb: "tt2", title: "Done", finished: true, episodes: [{ s: 1, e: 1, at: D }] }, { imdb: "tt3", title: "Going", finished: false, episodes: [{ s: 1, e: 1, at: D }] }] };
  const s = await ready({ mdblist: { "MDB-KEY-1234": mdb } });
  s.profiles[0].watched = [{ content_id: "tt4", content_type: "series", title: "Here", season: 1, episode: 2, watched_at: T }];
  const ask = async () => (await s.admin.call<HistoryView>("POST", "/admin/history/plan", { target: s.at(1) })).body;
  const first = await ask();
  assert.deepEqual(first.parts.map((p) => [p.part, p.count]), [["nuvio", 2], ["ticks", 2], ["mdblist", 1]]);
  assert.deepEqual(first.parts[2].names, ["Here"]);
  assert.equal(s.profiles[0].watched.length, 1, "a preview writes nothing");
  assert.equal((await s.admin.call<{ error: string }>("POST", "/admin/history/apply", { target: s.at(1), token: "other" })).body.error, "changed-meanwhile");
  assert.equal((await s.admin.call("POST", "/admin/history/apply", { target: s.at(1), token: first.token })).status, 200);
  const rows = s.profiles[0].watched as { content_id: string; season?: number; watched_at: number }[];
  assert.deepEqual(rows.filter((r) => r.season === undefined).map((r) => r.content_id).sort(), ["tt1", "tt2"]);
  assert.equal(rows.find((r) => r.content_id === "tt3")!.watched_at, T);
  assert.deepEqual(mdb.shows.at(-1), { imdb: "tt4", title: "", finished: false, episodes: [{ s: 1, e: 2, at: D }] });
  assert.equal((await ask()).token, null);

  // Taken off MDBList by its owner: listed, not put back, and the made-up date does not travel.
  mdb.films.length = 0;
  const later = await ask();
  assert.equal(later.token, null);
  assert.deepEqual(later.parts.filter((p) => p.part === "mdblist"), []);
});

test("history goes on from what Secretary Edge remembers", async () => {
  const s = await ready({ mdblist: { "MDB-KEY-1234": { films: [], shows: [] } } });
  s.profiles[0].watched = [{ content_id: "tt9", content_type: "movie", title: "Gone", watched_at: T }, { content_id: "tt8", content_type: "movie", title: "Ticked", watched_at: T + 5 }];
  s.edge.state.memory = { base: { nuvio: [], mdblist: ["tt9"] }, ticks: { tt8: T + 5 } };
  const v = (await s.admin.call<HistoryView>("POST", "/admin/history/plan", { target: s.at(1) })).body;
  assert.equal(v.token, null);
  assert.deepEqual(v.parts.map((p) => [p.part, p.count]), [["removed", 1], ["stale", 1]]);
});

test("history needs a key, a working MDBList and an admin", async () => {
  const s = await ready({ mdblist: {} });
  const ask = async (profile: number, as: { call: typeof s.admin.call } = s.admin) => (await as.call<{ error: string }>("POST", "/admin/history/plan", { target: s.at(profile) })).body.error;
  assert.equal(await ask(3), "no-mdblist");
  assert.equal(await ask(1), "mdblist");
  const invite = await s.admin.call<{ url: string }>("POST", "/admin/invites", { name: "Kid", role: "member", lang: "en" });
  assert.equal(await ask(1, await s.invited(invite.body.url, "kid")), "admins-only");
});

test("only addons no collection uses any more are switched off", () => {
  const c = (...bases: string[]) => [{ id: "a", title: "A", folders: [{ title: "F", sources: bases.map((addonBaseUrl) => ({ addonBaseUrl })) }] }];
  assert.deepEqual(replacedBases(c("https://a.example/", "https://b.example/manifest.json"), c("https://a.example")), ["https://b.example"]);
});

test("a kids profile gets the children's collection and no other", async () => {
  const s = await ready();
  const { linkId } = s.at(3);
  await s.admin.call("PUT", `/admin/tags/${linkId}/3`, { tags: ["kids", "fr"] });
  s.profiles[2].addons = [{ url: "https://lists.example/USER-KEY/manifest.json", name: "Lists" }];
  s.profiles[2].collections = accounts()[0].profiles[0].collections;
  const { plans, apply } = await s.run({ do: "tv", targets: [s.at(3)], off: true });
  assert.deepEqual(plans[0].lines.filter((l) => l.section === "collections").map((l) => [l.what, l.name]).sort(), [["add", "Enfants"], ["remove", "Mine"], ["remove", "Studios"]]);
  s.edge.state.old = true;
  assert.deepEqual((await apply()).map((o) => o.error), ["edge-old"]);
  assert.equal((s.profiles[2].collections as Kit[]).length, 2, "a Worker that would leave the address open gets nothing written");
  s.edge.state.old = false;
  assert.deepEqual((await apply()).map((o) => o.status), ["done"]);
  assert.deepEqual((s.profiles[2].collections as Kit[]).map((c) => c.id), ["sectv:kids"]);
  const [tenant] = [...s.edge.tenants.values()];
  assert.equal(tenant.kids, true);
  assert.deepEqual(s.profiles[2].addons!.map((a) => [a.url, a.enabled]), [["https://lists.example/USER-KEY/manifest.json", false], [`${EDGE}/a/${tenant.token}/manifest.json`, true]]);
  assert.deepEqual((await s.admin.call<{ kids: unknown }>("GET", "/admin/tv")).body.kids, [s.at(3)]);

  // Through profile 1's address everything would be open.
  await s.admin.call("PUT", `/admin/tags/${linkId}/2`, { tags: ["kids"] });
  assert.equal((await s.run({ do: "tv", targets: [s.at(1), s.at(2)], off: false })).plans.find((p) => p.profile === 2)!.error, "tv-kids-shares");
});

test("the Collections page does not write over the TV set-up", async () => {
  const s = await ready({ tmdbKey: "KEY", metaFetch: fakeTmdb().fetch });
  await (await s.run({ do: "tv", targets: [s.at(3)], off: false })).apply();
  const before = structuredClone(s.profiles[2].collections);
  const { plans, apply } = await s.run({ do: "collections", targets: [s.at(3)], presets: ["genres"] });
  assert.deepEqual([plans[0].error, plans[0].token], ["tv-is-on", undefined]);
  await apply();
  assert.equal((await s.admin.call("POST", "/admin/rules", { scope: { type: "family" }, mode: "enforce", kind: "collection", preset: "genres", want: "required" })).status, 200);
  await (await s.run({ do: "rules", targets: [s.at(3)] })).apply();
  assert.deepEqual(s.profiles[2].collections, before);
});

test("a profile can have the films set, keeps its own collections, and can go back", async () => {
  const s = await ready();
  const key = `${s.at(1).linkId}/1`;
  await (await s.run({ do: "tv", targets: [s.at(1)], off: false })).apply();
  const ids = () => (s.profiles[0].collections as Kit[]).map((c) => c.id);
  assert.equal((await s.admin.call("POST", "/plan", { order: { do: "tv", targets: [s.at(1)], kit: { [key]: "other" } } })).status, 400);
  const films = { do: "tv", targets: [s.at(1)], off: false, kit: { [key]: "films" } };
  const first = await s.run(films);
  assert.equal((await s.admin.call<{ setUp: { kit: string }[] }>("GET", "/admin/tv")).body.setUp[0].kit, "anime", "a preview changes no choice");
  await first.apply();
  assert.deepEqual(ids(), ["sectv:discover", "sectv:directors", "own"]);
  assert.equal([...s.edge.tenants.values()][0].kit, "films");
  assert.equal((await s.admin.call<{ setUp: { kit: string }[] }>("GET", "/admin/tv")).body.setUp[0].kit, "films");
  assert.equal((await s.run({ do: "tv", targets: [s.at(1)], off: false })).plans[0].token, undefined, "without a choice it keeps the set it has");
  await (await s.run({ ...films, kit: { [key]: "anime" } })).apply();
  assert.deepEqual(ids().sort(), ["kit-anime", "kit-studios", "own", "sectv:streaming"]);
  assert.equal([...s.edge.tenants.values()][0].kit, "");
  assert.equal((await s.run({ do: "tv", targets: [s.at(2)], off: false, kit: { [`${s.at(2).linkId}/2`]: "films" } })).plans[0].error, "tv-set-shares");
});
