import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const { setOwner, writeMine } = await import("../src/lib/owner.ts");
const { keepKidsLock, kidsLocked, kidsMode, listsAllowed, MANAGED_KEY, profileMode } = await import("../src/lib/profilemode.ts");
const { fetchMeta, setAddonMeta } = await import("../src/lib/cinemeta.ts");
const { createAddonClient } = await import("../src/lib/addons.ts");
const { loadNuvioCollections, setCollectionsRemote } = await import("../src/lib/nuviocollections.ts");
type Addon = Parameters<typeof listsAllowed>[0];

const be = (owner: string | null, managed?: unknown) => {
  setOwner(owner);
  if (managed !== undefined) writeMine(MANAGED_KEY, managed);
};
beforeEach(() => {
  setOwner(null);
  store.clear();
  setAddonMeta(null);
});

test("a profile is a child's when the manager said so, and unknown until its settings were read", () => {
  assert.equal(profileMode(), "open", "signed out");
  be("a:1");
  assert.deepEqual([profileMode(), kidsMode()], ["unknown", true], "closed until it is known");
  be("a:1", null);
  assert.deepEqual([profileMode(), kidsMode()], ["open", false]);
  be("a:2", { v: 1, kids: true, cards: {} });
  assert.equal(profileMode(), "kids");
  store.set(`${MANAGED_KEY}@a:2`, "{broken");
  assert.equal(profileMode(), "unknown");
});

test("after a child, the way out stays shut until someone else is picked, also when its session ended", () => {
  be("a:2", { kids: true });
  keepKidsLock();
  setOwner(null);
  keepKidsLock();
  assert.equal(kidsLocked(), true);
  be("a:3");
  keepKidsLock();
  assert.equal(kidsLocked(), true, "not known yet");
  be("a:1", null);
  keepKidsLock();
  assert.equal(kidsLocked(), false);
});

test("a child's title pages come from its own addon, never from the open catalogs, nor from what someone else opened", async () => {
  const asked: string[] = [];
  const f = (async (u: string | URL | Request) => (asked.push(String(u)), new Response(JSON.stringify({ meta: { id: "tt1", name: "Open", description: "d", runtime: "1", genres: ["x"], cast: ["y"] } })))) as typeof fetch;
  be("a:1", null);
  assert.equal((await fetchMeta("movie", "tt1", f))?.name, "Open");
  be("a:2", { kids: true });
  asked.length = 0;
  assert.equal(await fetchMeta("movie", "tt1", f), null);
  setAddonMeta(async () => ({ id: "tt1", name: "Checked" }));
  assert.equal((await fetchMeta("movie", "tt1", f))?.name, "Checked");
  assert.deepEqual(asked, [], "not even to fill a gap");
});

test("only the children's addon lists, finds and describes on a child's profile; streams are as before", async () => {
  const addon = (id: string) => ({ url: `https://${id}.example.com/manifest.json`, name: id, enabled: true, sort_order: 0, fetchedAt: 0, manifest: { id, name: id, version: "1", description: "", resources: ["catalog", "meta", "stream"], types: ["movie"], catalogs: [{ type: "movie", id: "s", name: "s", hidden: true, extra: [{ name: "search", isRequired: true }] }] } });
  const all = [addon("open"), addon("org.secretary.edge")];
  const asked: string[] = [];
  const client = createAddonClient({ active: () => all }, (async (u: string) => (asked.push(new URL(u).host), new Response("{}"))) as unknown as typeof fetch, 1000, listsAllowed);
  be("a:2", { kids: true });
  assert.deepEqual(client.catalogs("movie", { search: "x" }).map((c) => c.addon.name), ["org.secretary.edge"]);
  assert.equal(client.catalogs("movie").length, 0, "not on the home");
  await client.meta(["movie"], "tt1");
  assert.deepEqual(asked, ["org.secretary.edge.example.com"]);
  assert.equal(client.streamJobs("movie", "tt1").length, 2);
  be("a:1", null);
  assert.equal(client.catalogs("movie", { search: "x" }).length, 2);
  assert.equal(listsAllowed({ manifest: null } as Addon), true);
});

test("a child sees the children's collection and no other", () => {
  setCollectionsRemote({ owner: () => "a:2", pull: async () => null });
  store.set("sectv.nuvio.collections", JSON.stringify({ owner: "a:2", collections: [{ id: "sectv:kids" }, { id: "mine" }] }));
  be("a:2", { kids: true });
  assert.deepEqual(loadNuvioCollections().map((c) => c.id), ["sectv:kids"]);
  be("a:2", null);
  assert.equal(loadNuvioCollections().length, 2);
  setCollectionsRemote(null);
});
