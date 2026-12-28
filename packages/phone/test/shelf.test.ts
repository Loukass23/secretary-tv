import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAddonManifest } from "@secretary/catalog-kit/src/lib/addons.ts";
import { Codes } from "../src/relay/codes.ts";
import { randomKey } from "../src/relay/protocol.ts";
import { Shelf } from "../src/relay/shelf.ts";
import { addonIdOf, BODY_MAX, ITEMS_MAX, readShelf, TITLES_MAX } from "../src/relay/shelf-format.ts";
import worker from "../src/relay/worker.ts";

const item = (n: number, more: Record<string, unknown> = {}) => ({ type: "movie", id: `tt99900${String(n).padStart(4, "0")}`, name: `Title ${n}`, year: "2001", poster: `https://img.example/${n}.jpg`, ...more });
const lists = (...items: unknown[]) => ({ tag: "abcdefgh", name: "My lists", lists: [{ id: "mmmmmmmm", title: "Movie night", items }] });

function storage() {
  const kept = new Map<string, unknown>();
  let alarm = 0;
  return {
    kept,
    alarmAt: () => alarm,
    get: async <T>(k: string) => structuredClone(kept.get(k)) as T | undefined,
    put: async (k: string, v: unknown) => void kept.set(k, structuredClone(v)),
    delete: async (k: string) => kept.delete(k),
    deleteAll: async () => kept.clear(),
    list: async <T>() => new Map(kept) as Map<string, T>,
    setAlarm: async (at: number) => void (alarm = at),
  };
}

/** The whole Worker over shelves in memory, as a page or a TV reaches it. */
function site() {
  let clock = 1_000_000_000_000;
  const now = () => clock;
  const codes = new Codes({ storage: storage() }, undefined, now);
  const CODES = { idFromName: () => 0, get: () => codes };
  const shelves = new Map<unknown, { shelf: Shelf; store: ReturnType<typeof storage> }>();
  const at = (id: unknown) => {
    if (!shelves.has(id)) {
      const store = storage();
      shelves.set(id, { store, shelf: new Shelf({ storage: store }, { CODES }, now) });
    }
    return shelves.get(id)!;
  };
  const env = { CODES, LINKS: CODES, BELLS: CODES, SIGNER: CODES, SHELVES: { idFromName: (n: string) => n, get: (id: unknown) => at(id).shelf }, ASSETS: { fetch: async () => new Response("page") } };
  const app = "https://app.example.com";
  return {
    at,
    pass: (ms: number) => void (clock += ms),
    get: (path: string) => worker.fetch(new Request(`${app}/lists/${path}`), env),
    put: (address: string, body: unknown, { key = "", origin = app } = {}) => worker.fetch(new Request(`${app}/lists/${address}`, { method: "POST", headers: { origin, "x-lists-key": key }, body: typeof body === "string" ? body : JSON.stringify(body) }), env),
  };
}
const read = async (r: Response) => (await r.json()) as { metas: { id: string; type: string; name: string }[] };

test("what the phone keeps is an addon any app can read", async () => {
  const s = site();
  const [address, key] = [randomKey(), randomKey()];
  const show = { ...item(2), type: "series" };
  assert.equal((await s.put(address, lists(item(1), show, { type: "anime", id: "kitsu:42", name: "Forty two" }), { key })).status, 200);
  const res = await s.get(`${address}/manifest.json`);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  const m = parseAddonManifest(await res.json());
  assert.deepEqual([m.id, m.name, m.catalogs.map((c) => [c.type, c.id, c.name, c.hidden])], [addonIdOf("abcdefgh"), "My lists", [["movie", "mmmmmmmm", "Movie night", true], ["series", "mmmmmmmm", "Movie night", true], ["anime", "mmmmmmmm", "Movie night", true]]]);
  assert.deepEqual((await read(await s.get(`${address}/catalog/movie/mmmmmmmm.json`))).metas, [{ id: "tt999000001", type: "movie", name: "Title 1", poster: "https://img.example/1.jpg", releaseInfo: "2001" }]);
  assert.deepEqual((await read(await s.get(`${address}/catalog/anime/mmmmmmmm.json`))).metas.map((x) => [x.id, x.type]), [["kitsu:42", "series"]]);
  assert.deepEqual((await read(await s.get(`${address}/catalog/movie/nnnnnnnn.json`))).metas, [], "a list that is gone");
  assert.equal((await s.get(`${address}/stream/movie/tt1.json`)).status, 404);
});

test("only the key that made a shelf changes it, and only from the app's own page", async () => {
  const s = site();
  const [address, key] = [randomKey(), randomKey()];
  assert.equal((await s.put(address, lists(item(1)))).status, 403, "no key");
  assert.equal((await s.put(address, lists(item(1)), { key, origin: "https://elsewhere.example.com" })).status, 404);
  assert.equal((await s.get(`${address}/manifest.json`)).status, 404, "nothing was made by that");
  assert.equal((await s.put(address, lists(item(1)), { key })).status, 200);
  assert.equal((await s.put(address, lists(item(2)), { key: randomKey() })).status, 403);
  assert.equal((await s.put(address, lists(item(3), item(4)), { key })).status, 200);
  assert.deepEqual((await read(await s.get(`${address}/catalog/movie/mmmmmmmm.json`))).metas.map((x) => x.name), ["Title 3", "Title 4"]);
  assert.ok(!JSON.stringify([...s.at(address).store.kept]).includes(key), "the key is kept as a hash");
  assert.equal((await s.get("short/manifest.json")).status, 404);
});

test("nonsense, too much and too many are refused, and leave what was there", async () => {
  const s = site();
  const [address, key] = [randomKey(), randomKey()];
  await s.put(address, lists(item(1)), { key });
  const many = (n: number) => Array.from({ length: n }, (_, i) => item(i));
  for (const [body, status] of [["{", 400], [{ tag: "abcdefgh", lists: "x" }, 400], [lists(...many(ITEMS_MAX + 1)), 400], ["x".repeat(BODY_MAX + 1), 413]] as const) assert.equal((await s.put(address, body, { key })).status, status);
  assert.equal((await read(await s.get(`${address}/catalog/movie/mmmmmmmm.json`))).metas.length, 1);
  const id = (i: number) => `${"abcdefghij"[Math.floor(i / 10)]}${"abcdefghij"[i % 10]}aaaaaa`;
  assert.equal(readShelf({ tag: "abcdefgh", lists: Array.from({ length: 31 }, (_, i) => ({ id: id(i), title: "x", items: [] })) }), null);
  assert.equal(readShelf({ tag: "abcdefgh", lists: Array.from({ length: 11 }, (_, i) => ({ id: id(i), title: "x", items: many(ITEMS_MAX) })) }), null, `over ${TITLES_MAX} titles`);
  assert.equal(readShelf({ tag: "abcdefgh", lists: [{ id: id(1), title: "x", items: [] }, { id: id(1), title: "y", items: [] }] }), null, "one id twice");
});

test("a title is cut down to what a tile needs, and one that is none is left out", () => {
  const got = readShelf(lists(item(1, { poster: "http://img.example/1.jpg", secret: 1, year: "20" }), item(1), item(2, { id: "../x" }), item(3, { name: " " }), item(4, { name: "A\nB", background: "https://img.example/a b.jpg" }), null))!;
  assert.deepEqual(got.lists[0].items, [{ type: "movie", id: "tt999000001", name: "Title 1" }, { type: "movie", id: "tt999000004", name: "A B", year: "2001", poster: "https://img.example/4.jpg" }]);
});

test("shelves nobody opens are forgotten, those in use are not", async () => {
  const s = site();
  const [address, key] = [randomKey(), randomKey()];
  await s.put(address, lists(item(1)), { key });
  s.pass(300 * 86_400_000);
  await s.get(`${address}/manifest.json`);
  s.pass(200 * 86_400_000);
  await s.at(address).shelf.alarm();
  assert.ok(s.at(address).store.kept.size > 0);
  s.pass(201 * 86_400_000);
  await s.at(address).shelf.alarm();
  assert.equal(s.at(address).store.kept.size, 0);
  assert.equal((await s.put(address, lists(item(1)), { key })).status, 200, "the phone puts them back");
});

test("new shelves are rationed; the ones there are go on", async () => {
  const s = site();
  const [mine, key] = [randomKey(), randomKey()];
  await s.put(mine, lists(), { key });
  let status = 200;
  for (let i = 0; i < 40 && status === 200; i++) status = (await s.put(randomKey(), lists(), { key })).status;
  assert.equal(status, 429);
  assert.equal((await s.put(mine, lists(item(1)), { key })).status, 200);
  s.pass(3_700_000);
  assert.equal((await s.put(randomKey(), lists(), { key })).status, 200);
});
