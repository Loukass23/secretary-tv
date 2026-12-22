import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient, memoryKv, readState } from "@secretary/nuvio";
import { apply, hashOf, shapeOf, type Saved, type Shape } from "../src/apply.ts";
import { convert } from "../src/convert.ts";
import { ROWS } from "../src/rows.ts";

const base = "https://edge.example/a/token";
const listed = (title: string) => ({ provider: "addon", addonId: "old", addonBaseUrl: "https://old.example", type: "anime", catalogId: "x", title });
const from: Shape = {
  addons: [{ url: "https://one.example/manifest.json", name: "One", enabled: true }, { url: "http://localhost:7100/secretary-addon/abc/manifest.json", name: "Secretary", enabled: true }, { url: "https://two.example/manifest.json", name: "Two", enabled: false }],
  collections: [
    { id: "g", title: "Anime by Genre", viewMode: "ROWS", folders: [
      { id: "1", title: "Slice Of Life", coverImageUrl: "https://pics.example/a.png", tileShape: "LANDSCAPE", sources: [listed("Genres")], catalogSources: [] },
      { id: "2", title: "Award Winning", sources: [listed("Genres")] },
    ] },
    { id: "logos", title: "Logos", folders: [] },
    { id: "d", title: "Discover - Anime", folders: [{ id: "3", title: "Watchlist", sources: [listed("Watchlist"), listed("Watching")] }] },
    { id: "sectv:streaming", title: "Streaming", folders: [{ id: "sectv:streaming:netflix", title: "Netflix", sources: [{ provider: "tmdb", mediaType: "TV", title: "Best series" }] }] },
    { id: "own", title: "Mine", folders: [{ id: "4", title: "Kept", sources: [{ provider: "tmdb", tmdbId: 5, title: "Films" }] }] },
  ],
};

test("sources change; folders, order, settings and everyone else's collections stay", () => {
  const c = convert(from, { old: "old", base, drop: ["logos"], art: { "https://pics.example/a.png": "/art/a.webp" } });
  const folders = (c.collections as { folders: Record<string, any>[] }[]).map((x) => x.folders);
  assert.deepEqual(folders[0].map((f) => [f.id, f.title, f.sources[0].addonId]), [["1", "Slice Of Life", "org.secretary.edge"], ["2", "Award Winning", "old"]]);
  assert.equal(folders[0][0].coverImageUrl, "https://edge.example/art/a.webp");
  assert.equal(folders[0][0].tileShape, "LANDSCAPE");
  assert.deepEqual(folders[1][0].sources.map((s: { catalogId: string }) => s.catalogId), ["discover.watchlist", "discover.watching"]);
  assert.deepEqual([folders[2][0].sources[0].catalogId, folders[2][0].sources[0].type], ["service.netflix.best-series", "series"]);
  assert.deepEqual(folders[3], (from.collections[4] as { folders: unknown[] }).folders);
  assert.deepEqual([c.converted, c.left, c.dropped, c.pictures], [4, ["Anime by Genre / Award Winning"], ["Logos"], 1]);
  assert.deepEqual(c.addons.map((a) => a.url), ["https://one.example/manifest.json", `${base}/manifest.json`, "https://two.example/manifest.json"]);
  assert.deepEqual(convert(c, { old: "old", base, drop: [], art: {} }).addons, c.addons);
});

test("a cover is given only to a folder without one", () => {
  const c = convert(from, { old: "old", base, drop: [], art: {}, covers: { 1: "/art/new.webp", 2: "/art/new.webp" } });
  const [a, b] = (c.collections as { folders: { coverImageUrl?: string }[] }[])[0].folders;
  assert.deepEqual([a.coverImageUrl, b.coverImageUrl, c.pictures], ["https://pics.example/a.png", "https://edge.example/art/new.webp", 1]);
});

test("the old addon is switched off, not removed, with the folders only it filled", () => {
  const addons = [...from.addons, { url: "https://old.example/manifest.json", name: "Old", enabled: true }, { url: "https://old.example.evil/manifest.json", name: "Other", enabled: true }];
  const c = convert({ ...from, addons }, { old: "old", base, drop: [], art: {}, off: true });
  assert.deepEqual(c.addons.slice(-2).map((a) => [a.name, a.enabled]), [["Old", false], ["Other", true]]);
  assert.deepEqual((c.collections as { folders: { title: string }[] }[])[0].folders.map((f) => f.title), ["Slice Of Life"]);
});

test("every list has a type and a name", () => assert.ok(ROWS.every((r) => r.name && ["anime", "movie", "series"].includes(r.type))));

function fake(state: Shape) {
  const f = (async (url: string, init: RequestInit) => {
    const a = init.body ? JSON.parse(String(init.body)) : {};
    if (url.includes("sync_pull_profiles")) return Response.json([{ profile_index: 1, name: "S" }]);
    if (url.includes("/addons?")) return Response.json(state.addons);
    if (url.includes("/plugins?")) return Response.json([]);
    if (url.includes("get_sync_overview")) return Response.json({ addons: { 1: state.addons.length }, plugins: {} });
    if (url.includes("sync_pull_collections")) return Response.json([{ collections_json: state.collections }]);
    if (url.includes("sync_pull_provider")) return Response.json([]);
    if (url.includes("sync_push_addons")) state.addons = a.p_addons;
    if (url.includes("sync_push_collections")) state.collections = a.p_collections_json;
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const c = createClient({ config: { url: "https://example.com", key: "k" }, kv: memoryKv(), fetch: f });
  c.session.set({ access: "a", refresh: "r", exp: Date.now() + 3600_000, userId: "u", anonymous: false });
  return c;
}

test("a change is refused over another state, never empties a list, and can be undone", async () => {
  const state = structuredClone(from);
  const c = fake(state);
  const to = convert(from, { old: "old", base, drop: [], art: {} });
  let saved: Saved | undefined;
  await assert.rejects(apply(c, { profile: 1, expect: "other", to }, (s) => void (saved = s)), /changed meanwhile/);
  await assert.rejects(apply(c, { profile: 1, expect: await hashOf(from), to: { ...to, collections: [] } }, (s) => void (saved = s)), /empty/);
  assert.equal(saved, undefined);
  assert.equal((await apply(c, { profile: 1, expect: await hashOf(from), to }, (s) => void (saved = s))).status, "done");
  assert.equal((await apply(c, { profile: 1, expect: saved!.after, to: saved!.before }, () => {})).status, "done");
  assert.equal(await hashOf(shapeOf(await readState(c, 1))), await hashOf(from));
});
