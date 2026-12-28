import { test } from "node:test";
import assert from "node:assert/strict";
import type { ListRow } from "@secretary/nuvio";
import { addRow, type Lists } from "../src/app/addon-row.ts";
import { find, foldersOf, isManaged, parsed, type RawList, rename, renameFolder } from "../src/app/collections.ts";
import type { Edit, Obj } from "../src/app/entry-store.ts";
import { dropItem, followList, fullOf, giveShelf, hideList, itemOf, LISTS_COLLECTION, listsOf, makeList, newListId, newShelf, orderItems, putItem, removeList, renameList, shelfOf, showList, shownIn } from "../src/app/own-lists.ts";
import { ITEMS_MAX, LISTS_MAX, readShelf } from "../src/relay/shelf-format.ts";

const film = (n: number) => itemOf("movie", { id: `tt99900${String(n).padStart(4, "0")}`, name: `Film ${n}`, year: "1999–2001", background: `https://img.example/${n}.jpg` })!;
const show = (n: number) => ({ ...film(n), type: "series" as const });
const run = (o: Obj, ...edits: Edit[]) => edits.reduce<Obj>((x, e) => e(x), o);
const label = (s: string) => `~${s}`;
const [A, B] = ["aaaaaaaa", "bbbbbbbb"];

test("lists change one at a time, and what else is in the entry stays", () => {
  const o = run({ v: 1, other: 7 }, makeList(A, "Movie night"), makeList(B, "Autumn", [film(9)]), putItem(A, film(1)), putItem(A, film(2)), putItem(A, film(1)));
  assert.equal(o.other, 7);
  assert.deepEqual(listsOf(o).map((l) => [l.title, l.items.map((i) => i.name)]), [["Movie night", ["Film 1", "Film 2"]], ["Autumn", ["Film 9"]]]);
  const p = run(o, renameList(A, "Friday"), dropItem(A, film(2).id), removeList(B));
  assert.deepEqual(listsOf(p).map((l) => [l.title, l.items.length]), [["Friday", 1]]);
  assert.deepEqual(listsOf(run(o, makeList(A, "Again"))).map((l) => l.title), ["Movie night", "Autumn"], "the same list is not made twice");
  assert.equal(listsOf({ lists: [{ id: "x" }, null, { id: A, title: "Fine", items: [] }] }).length, 1);
});

test("an order made here does not lose a title added elsewhere meanwhile", () => {
  const o = run({}, makeList(A, "x", [film(4), film(1), film(2), film(3)]), orderItems(A, [film(3).id, film(1).id, film(2).id]));
  assert.deepEqual(listsOf(o)[0].items.map((i) => i.name), ["Film 4", "Film 3", "Film 1", "Film 2"]);
});

test("two phones that need a shelf at once end with one", () => {
  const [one, two] = [newShelf(), newShelf()];
  const o = run({}, giveShelf(one), giveShelf(two));
  assert.deepEqual(shelfOf(o), one);
  assert.equal(shelfOf({ shelf: { ...one, key: "short" } }), null);
  assert.notEqual(newListId(), newListId());
  assert.ok(readShelf({ tag: one.tag, name: "x", lists: listsOf(run({}, makeList(newListId(), "y", [film(1)]))) }), "the site takes what the phone makes");
});

test("a full list says so before anything is lost", () => {
  const many = Array.from({ length: ITEMS_MAX }, (_, i) => film(i));
  const lists = listsOf(run({}, makeList(A, "x", many), makeList(B, "y")));
  assert.deepEqual([fullOf(lists, A), fullOf(lists, B), fullOf(lists)], ["list", null, null]);
  assert.equal(fullOf(Array.from({ length: LISTS_MAX }, (_, i) => ({ id: `${i}`, title: "x", items: [] }))), "lists");
  assert.equal(fullOf(Array.from({ length: 10 }, (_, i) => ({ id: `${i}`, title: "x", items: many })), "3"), "all");
});

test("a title without an id that everybody knows is none", () => {
  assert.equal(itemOf("movie", { id: "tmdb:movie:603", name: "x" }), null);
  assert.deepEqual(itemOf("anime", { id: "kitsu:42", name: "x", poster: "http://img.example/1.jpg" }), { type: "anime", id: "kitsu:42", name: "x" });
});

test("a list on the TV is a folder of a collection the TV and Nuvio's apps read", () => {
  const list = { id: A, title: "Movie night", items: [film(1), show(2)] };
  const now = showList(list, "abcdefgh", "My lists", label)([{ id: "x", title: "X", folders: [] }]);
  const [c] = parsed(now);
  assert.deepEqual([c.id, c.title, c.folders.length, isManaged(find(now, LISTS_COLLECTION)!)], [LISTS_COLLECTION, "My lists", 1, false]);
  const [f] = c.folders;
  assert.deepEqual([f.title, f.tileShape, f.coverImageUrl], ["Movie night", "LANDSCAPE", "https://img.example/1.jpg"]);
  assert.deepEqual(f.catalogSources.map((s) => s.provider === "addon" && [s.addonId, s.type, s.catalogId, s.title]), [["org.secretary.lists.abcdefgh", "movie", A, "~Films"], ["org.secretary.lists.abcdefgh", "series", A, "~Shows"]]);
  assert.equal(foldersOf(find(showList(list, "abcdefgh", "My lists", label)(now), LISTS_COLLECTION)!).length, 1, "shown twice is there once");
  assert.deepEqual(shownIn(now, list).map((x) => x.id), [LISTS_COLLECTION]);
  assert.deepEqual(hideList(LISTS_COLLECTION, list)(now).map((x) => (x as { id: string }).id), ["x"], "the collection goes with its last list");
});

test("its folder follows the list, but keeps the name and the picture it was given", () => {
  const list = { id: A, title: "Movie night", items: [film(1)] };
  let now: RawList = showList({ ...list, items: [] }, "abcdefgh", "My lists", label)([]);
  const at = () => foldersOf(find(now, LISTS_COLLECTION)!)[0];
  assert.deepEqual([at().coverImageUrl, at().coverEmoji], [null, "🍿"]);
  now = followList(LISTS_COLLECTION, { ...list, title: "Friday", items: [show(3), film(1)] }, "Movie night", "abcdefgh", label)(now);
  assert.deepEqual([at().title, at().coverImageUrl, (at().sources as unknown[]).length], ["Friday", "https://img.example/3.jpg", 2]);
  now = renameFolder(LISTS_COLLECTION, String(at().id), "Ours")(rename(LISTS_COLLECTION, "All of them")(now));
  now = followList(LISTS_COLLECTION, { ...list, title: "Saturday", items: [film(5)] }, "Friday", "abcdefgh", label)(now);
  assert.deepEqual([at().title, at().coverImageUrl, (at().sources as unknown[]).length], ["Ours", "https://img.example/3.jpg", 1]);
  now = followList(LISTS_COLLECTION, { ...list, items: [] }, "x", "abcdefgh", label)(now);
  assert.equal((at().sources as unknown[]).length, 1, "an empty list keeps its folder");
  assert.equal(followList(LISTS_COLLECTION, { ...list, items: [] }, "x", "abcdefgh", label)(now)[0], now[0], "nothing to do is no change");
});

/** A profile's addons on the server. */
function server(urls: string[]) {
  const s = { rows: urls.map((url, i): ListRow => ({ url, name: `n${i}`, enabled: true, sort_order: i })), pushes: 0, short: 0, loses: false };
  const a: Lists = {
    pull: async () => structuredClone(s.short ? s.rows.slice(0, s.rows.length - s.short) : s.rows),
    count: async () => s.rows.length,
    push: async (rows) => {
      s.pushes++;
      s.rows = structuredClone(s.loses && s.pushes === 1 ? rows.slice(1) : rows);
    },
  };
  return { s, a };
}
const MINE = "https://app.example.com/lists/x/manifest.json";

test("the addon is added last, once, and the others stay as they are", async () => {
  const { s, a } = server(["https://a.example.com/manifest.json", "https://b.example.com/manifest.json"]);
  const before = structuredClone(s.rows);
  await addRow(a, MINE, "My lists");
  assert.deepEqual(s.rows, [...before, { url: MINE, name: "My lists", enabled: true, sort_order: 2 }]);
  await addRow(a, MINE, "My lists");
  assert.equal(s.pushes, 1);
  s.rows[2].enabled = false;
  await addRow(a, MINE, "My lists");
  assert.deepEqual([s.rows.length, s.rows[2].enabled], [3, true]);
});

test("a list of addons that is not whole is never written on", async () => {
  const { s, a } = server(["https://a.example.com/manifest.json", "https://b.example.com/manifest.json"]);
  s.short = 2;
  await assert.rejects(addRow(a, MINE, "x"), /not whole/);
  s.short = 1;
  await assert.rejects(addRow(a, MINE, "x"), /not whole/);
  await assert.rejects(addRow({ ...a, count: async () => null }, MINE, "x"), /not whole/);
  assert.equal(s.pushes, 0);
  const empty = server([]);
  await addRow(empty.a, MINE, "x");
  assert.equal(empty.s.rows.length, 1, "a profile without addons is another matter");
});

test("one that lost a line on the way is sent again and said so", async () => {
  const { s, a } = server(["https://a.example.com/manifest.json", "https://b.example.com/manifest.json"]);
  s.loses = true;
  await assert.rejects(addRow(a, MINE, "x"), /did not come back whole/);
  assert.deepEqual(s.rows.map((r) => r.url), ["https://a.example.com/manifest.json", "https://b.example.com/manifest.json", MINE]);
});
