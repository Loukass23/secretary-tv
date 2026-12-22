import { test } from "node:test";
import assert from "node:assert/strict";
import { ADDON_ID } from "@secretary/presets";
import type { Change, Outcome, Plan } from "../src/changes.ts";
import type { AccountView } from "../src/links.ts";
import type { FakeAccount } from "./fake-nuvio.ts";
import { fakeTmdb } from "./fake-tmdb.ts";
import { HOUR, setup, URL_ } from "./harness.ts";

const own = { id: "mine", title: "Ours", folders: [], note: "kept" };
const family = (): FakeAccount[] => [{
  id: "home",
  profiles: [
    { index: 1, name: "Parents", addons: [{ url: "https://a.example/x", name: "A" }], collections: [own] },
    { index: 2, name: "Kids", sharesAddons: true },
    { index: 3, name: "Zoé" },
  ],
}];

async function world(tmdbKey = "KEY") {
  const accounts = family();
  const tmdb = fakeTmdb();
  const s = setup({ accounts, tmdbKey, metaFetch: tmdb.fetch });
  const admin = await s.admin();
  const link = (await s.link(admin, "home")).linkId!;
  const at = (profile: number) => ({ linkId: link, profile });
  const plan = async (order: unknown) => (await admin.call<Plan[]>("POST", "/plan", { order })).body;
  const go = async (order: unknown) => {
    const plans = await plan(order);
    return (await admin.call<Outcome[]>("POST", "/apply", { order, tokens: Object.fromEntries(plans.flatMap((p) => (p.token ? [[`${p.linkId}/${p.profile}`, p.token]] : []))) })).body;
  };
  const locale = (profile: number, lang: string, region: string, details = false) => admin.call("PUT", `/admin/locales/${link}/${profile}`, { lang, region, details });
  const [parents, kids, zoe] = accounts[0].profiles;
  const get = (url: string) => s.app.request(url.replace(URL_, ""));
  const addonOf = (p: (typeof accounts)[0]["profiles"][0]) => p.addons?.find((a) => a.url.startsWith(`${URL_}/secretary-addon/`))?.url;
  return { ...s, admin, link, at, plan, go, locale, parents, kids, zoe, tmdb, get, addonOf };
}
const titles = (p: { collections?: unknown[] }) => (p.collections as { id: string; title: string }[] | undefined)?.map((c) => c.title);

test("collections: added with their addon, changed of language in place, and taken away, the family's kept", async () => {
  const w = await world();
  const order = { do: "collections", targets: [w.at(1)], presets: ["genres", "kids"] };
  const [p] = await w.plan(order);
  assert.deepEqual(p.lines.map((l) => [l.section, l.what, l.name]), [["addons", "add", "Secretary"], ["collections", "add", "Genres"], ["collections", "add", "Enfants"]]);
  assert.doesNotMatch(JSON.stringify(p), /secretary-addon/);
  assert.equal((await w.go(order))[0].status, "done");
  assert.deepEqual(titles(w.parents), ["Ours", "Genres", "Enfants"]);
  assert.deepEqual(w.parents.collections![0], own);
  assert.ok((await w.plan(order)).every((x) => !x.lines.length), "nothing left to do");
  const { body } = await w.admin.call<AccountView[]>("GET", "/accounts");
  assert.deepEqual(body[0].profiles[0].collections?.map((c) => c.preset), ["genres", "kids"], "the dashboard says which are the manager's");

  await w.locale(1, "en", "US");
  assert.deepEqual((await w.plan(order))[0].lines.map((l) => [l.what, l.name]), [["change", "Genres"], ["change", "Kids"]]);
  await w.go(order);
  assert.deepEqual(titles(w.parents), ["Ours", "Genres", "Kids"]);
  await w.go({ ...order, presets: [] });
  assert.deepEqual(titles(w.parents), ["Ours"]);
  assert.equal((await w.admin.call<Change[]>("GET", "/admin/changes")).body[0].reason, "collections");
});

test("the addon: rows in the collection's language, pages that follow, and no title page unless asked for", async () => {
  const w = await world();
  await w.go({ do: "collections", targets: [w.at(1)], presets: ["kids", "awards"] });
  const url = w.addonOf(w.parents)!;
  const res = await w.get(url);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  const manifest = (await res.json()) as { id: string; resources: unknown[]; catalogs: { id: string; type: string; showInHome: boolean }[] };
  assert.deepEqual([manifest.id, manifest.resources], [ADDON_ID, ["catalog"]]);
  assert.ok(manifest.catalogs.every((c) => c.showInHome === false));
  const sources = (w.parents.collections as { folders: { sources: { provider: string; type: string; catalogId: string }[] }[] }[]).slice(1).flatMap((c) => c.folders.flatMap((f) => f.sources));
  assert.ok(sources.length > 5);
  for (const s of sources) assert.ok(manifest.catalogs.some((c) => c.id === s.catalogId && c.type === s.type), s.catalogId);

  const base = url.replace("/manifest.json", "");
  const metas = async (path: string) => ((await (await w.get(`${base}/catalog/${path}`)).json()) as { metas: { id: string; name: string; description: string }[] }).metas;
  const one = await metas("movie/kids-films.fr-FR.json");
  const two = await metas("movie/kids-films.fr-FR/skip=20.json");
  assert.deepEqual([one.length, two.length, one[0].description], [20, 20, "Résumé"]);
  assert.equal(new Set([...one, ...two].map((x) => x.id)).size, 40);
  const asked = w.tmdb.calls.find((u) => u.pathname.includes("/discover/"))!;
  assert.deepEqual([asked.searchParams.get("certification.lte"), asked.searchParams.get("certification_country")], ["PG", "US"]);
  await metas("movie/kids-new.fr-FR.json");
  assert.equal(w.tmdb.calls.filter((u) => u.pathname.includes("/discover/")).at(-1)!.searchParams.get("primary_release_date.lte"), "2026-12-22");
  assert.equal((await metas("movie/award-oscar.fr-FR.json")).length, 20);

  for (const bad of ["movie/nope.fr-FR.json", "series/kids-films.fr-FR.json", "movie/kids-films.xx.json"]) assert.equal((await w.get(`${base}/catalog/${bad}`)).status, 404, bad);
  assert.equal((await w.get(`${base}/meta/movie/tt0000001.json`)).status, 404);
  assert.equal((await w.get(`${URL_}/secretary-addon/${"x".repeat(32)}/manifest.json`)).status, 404);
  assert.equal((await w.get(`${base}/stream/movie/tt0000001.json`)).status, 404);
});

test("title pages in the profile's language put the addon first", async () => {
  const w = await world();
  await w.locale(1, "fr", "FR", true);
  await w.go({ do: "collections", targets: [w.at(1)], presets: ["kids"] });
  assert.equal(w.parents.addons![0].url, w.addonOf(w.parents));
  const r = await w.get(w.addonOf(w.parents)!.replace("manifest.json", "meta/movie/tt0000005.json"));
  assert.deepEqual(((await r.json()) as { meta: { name: string; genres: string[] } }).meta.genres, ["Drame"]);
});

test("a profile that follows profile 1's addons: profile 1 gets the addon, and it serves both languages", async () => {
  const w = await world();
  await w.locale(2, "en", "GB");
  const plans = await w.plan({ do: "collections", targets: [w.at(2)], presets: ["kids"] });
  assert.deepEqual(plans.map((p) => [p.name, p.lines.map((l) => l.section)]), [["Kids", ["collections"]], ["Parents", ["addons"]]]);
  await w.go({ do: "collections", targets: [w.at(2)], presets: ["kids"] });
  assert.equal(w.addonOf(w.kids), undefined);
  const { catalogs } = (await (await w.get(w.addonOf(w.parents)!)).json()) as { catalogs: { id: string }[] };
  assert.ok(catalogs.some((c) => c.id === "kids-films.en-GB") && catalogs.some((c) => c.id === "kids-films.fr-FR"));
});

test("copying between profiles: the copy gets its own addon address, not the first profile's", async () => {
  const w = await world();
  await w.go({ do: "collections", targets: [w.at(1)], presets: ["kids"] });
  for (const how of ["add", "replace"]) {
    await w.go({ do: "copy", from: w.at(1), targets: [w.at(3)], sections: ["addons", "collections"], how });
    assert.ok(w.addonOf(w.zoe));
    assert.notEqual(w.addonOf(w.zoe), w.addonOf(w.parents));
    assert.equal(w.zoe.addons!.filter((a) => a.url.includes("secretary-addon")).length, 1);
  }
});

test("a new address: the old one stops at once, and applying again puts the new one in place", async () => {
  const w = await world();
  const order = { do: "collections", targets: [w.at(1)], presets: ["kids"] };
  await w.go(order);
  const old = w.addonOf(w.parents)!;
  await w.admin.call("POST", `/admin/addon/${w.link}/1/rotate`, {});
  assert.equal((await w.get(old)).status, 404);
  assert.deepEqual((await w.plan(order))[0].lines.map((l) => [l.section, l.what, l.name]), [["addons", "change", "Secretary"]]);
  await w.go(order);
  assert.equal((await w.get(w.addonOf(w.parents)!)).status, 200);
});

test("rules: a collection for a group, each profile in its language; blocked ones go", async () => {
  const w = await world();
  await w.locale(3, "en", "US");
  const add = async (b: object) => (await w.admin.call("POST", "/admin/rules", { mode: "enforce", scope: { type: "family" }, ...b })).body;
  assert.equal((await add({ kind: "collection", preset: "nope" })).error, "bad-request");
  await add({ kind: "collection", preset: "kids" });
  await w.services.changes.enforce();
  assert.deepEqual([titles(w.parents), titles(w.kids), titles(w.zoe)], [["Ours", "Enfants"], ["Enfants"], ["Kids"]]);
  assert.ok(w.addonOf(w.parents) && w.addonOf(w.zoe) && !w.addonOf(w.kids));
  const writes = w.nuvio.writes.length;
  await w.services.changes.enforce();
  assert.equal(w.nuvio.writes.length, writes);
  await add({ kind: "collection", preset: "kids", want: "blocked", scope: { type: "profile", linkId: w.link, profile: 3 } });
  await w.services.changes.enforce();
  assert.deepEqual(titles(w.zoe), []);
});

test("TMDB down or without a key: nothing is written by halves, and the other rules still hold", async () => {
  const w = await world();
  w.tmdb.state.down = true;
  const order = { do: "collections", targets: [w.at(1)], presets: ["streaming"] };
  assert.equal((await w.admin.call("POST", "/plan", { order })).body.error, "tmdb");
  await w.admin.call("POST", "/admin/rules", { kind: "collection", preset: "studios", mode: "enforce", scope: { type: "family" } });
  await w.admin.call("POST", "/admin/rules", { kind: "addon", url: "https://b.example/y", name: "B", mode: "enforce", scope: { type: "family" } });
  await w.services.changes.enforce();
  assert.deepEqual([w.zoe.addons?.map((a) => a.name), w.zoe.collections], [["B"], undefined]);

  const none = await world("");
  assert.equal((await none.admin.call("GET", "/admin/collections")).body.ready, false);
  assert.equal((await none.admin.call("POST", "/plan", { order: { ...order, targets: [none.at(1)] } })).body.error, "no-tmdb");
});

test("what is left out is said: a service the country lacks, a studio that is not the one meant", async () => {
  const w = await world();
  const r = await w.admin.call<{ id: string; leftOut: string[] }[]>("GET", "/admin/collections/check?locale=fr-FR");
  const of = (id: string) => r.body.find((x) => x.id === id)!.leftOut;
  assert.ok(of("streaming").includes("Hulu") && !of("streaming").includes("Canal+"));
  assert.ok(of("studios").includes("A24") && !of("studios").includes("Pixar"));
  assert.equal((await w.admin.call("GET", "/admin/collections/check?locale=xx")).status, 400);
});

test("undo still works beside collections, and film data past a month is dropped", async () => {
  const w = await world();
  await w.go({ do: "look", target: w.at(3), name: "Zoe" });
  const [c] = (await w.admin.call<Change[]>("GET", "/admin/changes")).body;
  assert.equal((await w.go({ do: "undo", change: c.id }))[0].status, "done");
  assert.equal(w.zoe.name, "Zoé");
  w.clock.t += 40 * 24 * HOUR;
  w.services.pruneCache();
  assert.equal(w.db.all("SELECT key FROM cache").length, 0);
});
