import { test } from "node:test";
import assert from "node:assert/strict";
import type { SearchResult } from "../src/apps.ts";
import { alternate, type CardSources, titleRows } from "../src/media-picks.ts";

const hit = (id: string, extra: Partial<SearchResult["title"]> = {}): SearchResult => ({ type: "movie", title: { id, name: `Title ${id}`, year: "2024", rating: "7", poster: `${id}.jpg`, ...extra } });
const hits = (...ids: string[]) => ids.map((id) => hit(id));
const card = (more: Partial<CardSources> = {}): CardSources => ({ going: [], saved: [], day: [], genres: [], seen: new Set(), dismissed: [], kids: false, max: 8, ...more });
const shape = (c: CardSources) => titleRows(c).map((r) => [r.label, ...r.hits.map((h) => h.title.id)]);

test("My List comes before the day's titles, then the genres and what was recommended", () => {
  assert.deepEqual(
    shape(card({ saved: hits("a", "b"), day: hits("c", "d"), genres: [{ label: "Action films", hits: hits("e") }], more: { label: "Picked for you", hits: hits("f") } })),
    [["My List", "a", "b"], ["Tonight's picks", "c", "d"], ["Action films", "e"], ["Picked for you", "f"]],
  );
});

test("what was watched is on none of the rows, and the next title takes its place", () => {
  assert.deepEqual(
    shape(card({ saved: hits("a", "b"), day: hits("c", "d", "e"), genres: [{ label: "G", hits: hits("a", "f") }], seen: new Set(["a", "c"]), max: 2 })),
    [["My List", "b"], ["Tonight's picks", "d", "e"], ["G", "f"]],
  );
  assert.deepEqual(shape(card({ saved: hits("a"), seen: new Set(["a"]) })), [], "a row with nothing left is not drawn");
});

test("no title twice: not in two rows, nor under two ids", () => {
  const twin = hit("kitsu:9", { name: "Title a" });
  assert.deepEqual(
    shape(card({ going: [hit("g").title], saved: hits("g", "a"), day: [twin, ...hits("a", "b")], genres: [{ label: "G", hits: hits("b", "c") }] })),
    [["My List", "a"], ["Tonight's picks", "b"], ["G", "c"]],
  );
});

test("what the viewer took off the day's titles stays off, but My List still has it", () => {
  assert.deepEqual(shape(card({ saved: hits("a"), day: hits("a", "b"), dismissed: ["a", "b"] })), [["My List", "a"]]);
});

test("what was asked for leads, watched or not, in place of the day's titles", () => {
  const rows = titleRows(card({ saved: hits("a"), day: hits("b"), asked: [hit("w"), hit("x", { poster: undefined })], seen: new Set(["w"]) }));
  assert.deepEqual(rows.map((r) => [r.from, ...r.hits.map((h) => h.title.id)]), [["asked", "w"], ["list", "a"]]);
  assert.deepEqual(shape(card({ asked: [hit("x", { poster: undefined })] })), [["For you", "x"]], "none has a poster: they show all the same");
});

test("a child's card has My List only", () => {
  assert.deepEqual(shape(card({ kids: true, saved: [hit("a"), hit("b", { poster: undefined }), hit("c")], day: hits("d"), genres: [{ label: "G", hits: hits("e") }], seen: new Set(["c"]) })), [["My List", "a"]]);
});

test("one of each in turn", () => {
  assert.deepEqual(alternate(["g1", "g2", "g3"], ["l1"]), ["g1", "l1", "g2", "g3"]);
  assert.deepEqual(alternate([], ["l1", "l2"]), ["l1", "l2"]);
});
