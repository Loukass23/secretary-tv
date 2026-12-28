import { test } from "node:test";
import assert from "node:assert/strict";
import { LISTS_ID } from "../../edge/src/addon.ts";
import { ADDON_ID, PREFIX } from "../../presets/src/index.ts";
import { addFolders, cleanTitle, copyFolder, copyIn, copyOf, type Edit, find, fits, folderFrom, foldersOf, isManaged, listIn, newCollection, newId, orderFolders, OWN, parsed, pictureOf, pin, type Raw, type RawList, remove, removeFolder, rename, renameFolder, same } from "../src/app/collections.ts";
import { createCollectionStore, type Version, VERSIONS, WAIT_MS } from "../src/app/collection-store.ts";

const source = (catalogId: string, addonId = "org.example") => ({ addonId, type: "movie", catalogId, title: catalogId });
const folder = (id: string, more: Raw = {}) => ({ id, title: `Folder ${id}`, tileShape: "POSTER", focusGifUrl: "https://img.example/a.gif", catalogSources: [], sources: [{ provider: "addon", ...source(id) }], ...more });
const list = (): RawList => [
  { id: "a", title: "A", pinToTop: false, somethingNew: { deep: [1, 2] }, folders: [folder("a1"), folder("a2"), "not a folder", folder("a3")] },
  "not a collection",
  { id: "sectv:genres", title: "Genres", folders: [folder("g1", { sources: [{ provider: "addon", ...source("g", ADDON_ID) }] })] },
];
const ids = (l: RawList, id = "a") => foldersOf(find(l, id)!).map((f) => f.id);

test("a change touches what it names and carries the rest along, known or not", () => {
  const before = list();
  const edits: Edit[] = [rename("a", "B"), pin("a", true), renameFolder("a", "a2", "Two"), pictureOf("a", "a1", "https://img.example/p.jpg")];
  const after = edits.reduce<RawList>((l, e) => e(l), before);
  assert.deepEqual(before, list(), "the list that was read is not written to");
  const a = find(after, "a")!;
  assert.deepEqual([a.title, a.pinToTop, a.somethingNew], ["B", true, { deep: [1, 2] }]);
  assert.equal((a.folders as unknown[])[2], "not a folder");
  const [one, two] = foldersOf(a);
  assert.deepEqual([one.coverImageUrl, one.heroBackdropUrl, one.tileShape, one.hideTitle, one.focusGifUrl], ["https://img.example/p.jpg", "https://img.example/p.jpg", "LANDSCAPE", false, "https://img.example/a.gif"]);
  assert.equal(two.title, "Two");
  assert.deepEqual([after[1], after[2]], [before[1], before[2]]);
});

test("folders are put in order, and one nobody named is not lost", () => {
  assert.deepEqual(ids(orderFolders("a", ["a3", "a1"])(list())), ["a3", "a1", "a2"]);
  assert.equal((find(orderFolders("a", ["a3"])(list()), "a")!.folders as unknown[]).length, 4);
  assert.deepEqual(ids(removeFolder("a", "a2")(list())), ["a1", "a3"]);
  assert.equal(find(remove("a")(list()), "a"), undefined);
  assert.equal(remove("a")(list()).length, 2);
});

test("the manager's collections are known by their id or by what fills them; one's own never are", () => {
  const family = (id: string) => ({ id, title: "x", folders: [folder("1", { sources: [source("x", LISTS_ID)] }), folder("2", { sources: [], catalogSources: [source("y", ADDON_ID)] })] });
  assert.ok(isManaged({ id: `${PREFIX}genres`, folders: [] }));
  assert.ok(isManaged(family("anime-universes")));
  assert.ok(!isManaged(family(newId())));
  assert.ok(!isManaged({ id: "mine", folders: [folder("1", { sources: [source("x", LISTS_ID)] }), folder("2")] }));
  assert.ok(!isManaged({ id: "empty", folders: [] }));
});

test("a copy is the same under ids of its own", () => {
  const from = find(list(), "sectv:genres")!;
  const copy = copyOf(from, "My genres");
  assert.ok(String(copy.id).startsWith(OWN) && !isManaged(copy));
  assert.equal(copy.title, "My genres");
  const [f] = foldersOf(copy);
  assert.ok(f.id !== "g1" && String(f.id).startsWith(OWN));
  assert.deepEqual({ ...f, id: "g1" }, foldersOf(from)[0]);
  assert.equal(new Set(Array.from({ length: 200 }, () => newId())).size, 200);
});

test("a folder made of a list is one the TV reads, and holds no address", () => {
  const f = folderFrom({ addonId: "org.example", addonName: "Example", type: "series", catalogId: "short", name: "Short series" }, "Short ones", "https://img.example/p.jpg");
  const [c] = parsed(addFolders("n", [f])([newCollection("New", [], "n")]));
  assert.deepEqual(c.folders[0], { id: f.id, title: "Short ones", coverImageUrl: "https://img.example/p.jpg", tileShape: "LANDSCAPE", hideTitle: false, heroBackdropUrl: "https://img.example/p.jpg", catalogSources: [{ provider: "addon", addonId: "org.example", type: "series", catalogId: "short", title: "Short series" }] });
  assert.doesNotMatch(JSON.stringify(f), /manifest|https?:\/\/(?!img\.example)/);
});

test("what is in a collection already is known, whatever its id, its picture and its new name", () => {
  const l = { addonId: "org.example", addonName: "Example", type: "movie", catalogId: "sea", name: "By the sea" };
  const from = find(list(), "a")!;
  const [one, two] = foldersOf(from);
  let now: RawList = [newCollection("New", [copyFolder(one), folderFrom(l, "By the sea")], "n")];
  const c = () => find(now, "n")!;
  assert.ok(copyIn(c(), one) && !copyIn(c(), two) && listIn(c(), l));
  assert.equal(listIn(c(), { ...l, type: "series" }), undefined);
  const mine = String(listIn(c(), l)!.id);
  now = pictureOf("n", mine, "https://img.example/q.jpg")(renameFolder("n", mine, "Waves")(now));
  assert.equal(listIn(c(), l)!.title, "Waves");
  now = removeFolder("n", mine)(now);
  assert.ok(!listIn(c(), l) && copyIn(c(), one));
});

test("names are cleaned, and what is too much for the apps is seen", () => {
  assert.equal(cleanTitle("  Movie \n night  "), "Movie night");
  assert.equal(cleanTitle(" \t "), null);
  assert.equal(cleanTitle("x".repeat(200))!.length, 60);
  assert.ok(fits(list()) && fits([...list(), newCollection("Empty", [])]));
  assert.ok(!fits([newCollection("Large", Array.from({ length: 601 }, (_, i) => folder(`f${i}`)))]));
});

test("the order of keys does not make two lists differ", () => {
  assert.ok(same({ a: 1, b: [{ c: 2, d: 3 }] }, { b: [{ d: 3, c: 2 }], a: 1 }));
  assert.ok(!same([1, 2], [2, 1]));
  assert.ok(same(undefined, undefined) && !same(undefined, {}));
});

/** Nuvio with one list, and a store on it. Time passes when `wait` says so. */
function setup(t: { mock: { timers: { enable(o: { apis: ["setTimeout"] }): void; tick(ms: number): void } } }) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const server = { list: list(), pushes: 0, down: false, refuse: false, during: () => {} };
  let kept: Version[] = [];
  let told = 0;
  const store = createCollectionStore({
    pull: async () => (server.during(), server.down ? null : structuredClone(server.list)),
    push: async (l) => {
      if (server.refuse) throw new Error("refused");
      server.pushes++;
      server.list = structuredClone(l);
    },
    versions: { get: () => kept, set: (v) => void (kept = v) },
    onShown: () => {},
    onSaved: () => void told++,
    now: () => 1000,
  });
  const wait = async () => {
    t.mock.timers.tick(WAIT_MS);
    await store.flush();
  };
  return { server, store, wait, told: () => told };
}

test("changes are shown at once and written together", async (t) => {
  const { server, store, wait, told } = setup(t);
  assert.equal(store.change("Renamed", "a", rename("a", "B")), false, "nothing was read yet");
  await store.read();
  store.change("Renamed", "a", rename("a", "B"));
  store.change("Pinned", "a", pin("a", true));
  assert.equal(find(store.shown.get()!, "a")!.title, "B");
  assert.deepEqual([store.saving.get(), server.pushes], ["waiting", 0]);
  await wait();
  assert.deepEqual([store.saving.get(), server.pushes, told()], ["saved", 1, 1]);
  assert.deepEqual([find(server.list, "a")!.title, find(server.list, "a")!.pinToTop], ["B", true]);
  assert.deepEqual(store.versions().map((v) => v.what), ["Renamed · Pinned"]);
});

test("a collection changed elsewhere meanwhile stays as it was made there", async (t) => {
  const { server, store, wait } = setup(t);
  await store.read();
  server.list = rename("a", "Theirs")(server.list);
  store.change("Renamed", "a", rename("a", "Mine"));
  await wait();
  assert.deepEqual([store.saving.get(), server.pushes, store.versions().length], ["moved", 0, 0]);
  assert.equal(find(store.shown.get()!, "a")!.title, "Theirs");
  // Another one changed there is no reason to refuse this.
  server.list = rename("sectv:genres", "Theirs too")(server.list);
  store.change("Renamed", "a", rename("a", "Mine"));
  await wait();
  assert.deepEqual([store.saving.get(), find(server.list, "a")!.title, find(server.list, "sectv:genres")!.title], ["saved", "Mine", "Theirs too"]);
});

test("what could not be written waits and is tried again", async (t) => {
  const { server, store, wait } = setup(t);
  await store.read();
  store.change("Renamed", "a", rename("a", "B"));
  server.down = true;
  await wait();
  assert.deepEqual([store.saving.get(), find(store.shown.get()!, "a")!.title], ["failed", "B"]);
  server.down = false;
  await store.read();
  assert.equal(find(store.shown.get()!, "a")!.title, "B", "a reading meanwhile does not undo it");
  server.refuse = true;
  await store.flush();
  assert.deepEqual([store.saving.get(), store.versions().length], ["failed", 0]);
  server.refuse = false;
  await store.flush();
  assert.deepEqual([store.saving.get(), find(server.list, "a")!.title], ["saved", "B"]);
});

test("a picture that comes later is no version of its own", async (t) => {
  const { server, store, wait } = setup(t);
  await store.read();
  store.change("Added", "a", addFolders("a", [folder("new")]));
  await wait();
  store.change("Added", "a", pictureOf("a", "new", "https://img.example/p.jpg"), true);
  await wait();
  assert.deepEqual([server.pushes, store.versions().map((v) => v.what)], [2, ["Added"]]);
  assert.equal(foldersOf(find(server.list, "a")!).at(-1)!.coverImageUrl, "https://img.example/p.jpg");
});

test("a reading that began before a change does not undo it when it comes late", async (t) => {
  const { server, store, wait } = setup(t);
  await store.read();
  const late = store.read();
  store.change("Renamed", "a", rename("a", "B"));
  await late;
  assert.equal(find(store.shown.get()!, "a")!.title, "B");
  await wait();
  // One that comes in only after the write, with what was there before it.
  const old = list();
  let answer = () => {};
  server.during = () => {};
  const slow = createCollectionStore({ pull: () => new Promise((r) => (answer = () => r(old))), push: async () => {}, versions: { get: () => [], set: () => {} }, onShown: () => {}, onSaved: () => {} });
  const first = slow.read();
  answer();
  await first;
  const behind = slow.read();
  const [mine] = [answer];
  slow.change("Renamed", "a", rename("a", "B"));
  mine();
  await behind;
  assert.equal(find(slow.shown.get()!, "a")!.title, "B");
});

test("a change made during a write goes with the next one", async (t) => {
  const { server, store, wait } = setup(t);
  await store.read();
  store.change("Renamed", "a", rename("a", "B"));
  server.during = () => {
    server.during = () => {};
    store.change("Pinned", "a", pin("a", true));
  };
  await wait();
  await store.flush();
  assert.deepEqual([server.pushes, find(server.list, "a")!.title, find(server.list, "a")!.pinToTop], [2, "B", true]);
});

test("an earlier version comes back whole, and can itself be undone", async (t) => {
  const { server, store, wait } = setup(t);
  await store.read();
  store.change("Deleted", "a", remove("a"));
  await wait();
  assert.equal(find(server.list, "a"), undefined);
  assert.ok(store.putBack(store.versions()[0], "Put back"));
  await wait();
  assert.ok(same(server.list, list()));
  store.putBack(store.versions()[0], "Put back");
  await wait();
  assert.equal(find(server.list, "a"), undefined);
  for (let i = 0; i < 8; i++) {
    store.change(`Named ${i}`, "sectv:genres", rename("sectv:genres", `n${i}`));
    await wait();
  }
  assert.deepEqual([store.versions().length, store.versions()[0].what], [VERSIONS, "Named 7"]);
});

test("more than the apps would read is not written", async (t) => {
  const { server, store, wait } = setup(t);
  await store.read();
  store.change("Added", "a", addFolders("a", Array.from({ length: 700 }, (_, i) => folder(`x${i}`))));
  await wait();
  assert.deepEqual([store.saving.get(), server.pushes, foldersOf(find(store.shown.get()!, "a")!).length], ["full", 0, 3]);
});
