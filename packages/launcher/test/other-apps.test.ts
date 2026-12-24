import { test } from "node:test";
import assert from "node:assert/strict";
import type { UnifiedResumeEntry } from "../src/apps.ts";
import { mergeGoing, otherEpisode, type OtherTitle } from "../src/other-apps.ts";
import { saverItems } from "../src/saver.ts";

const own = (name: string, updated: number, background?: string): UnifiedResumeEntry => ({
  type: "movie",
  title: { id: `tt${name}`, name, year: "2020", rating: "", ...(background ? { background } : {}) },
  posSec: 60,
  durSec: 600,
  updated,
});
const other = (title: string, at: number, over: Partial<OtherTitle> = {}): OtherTitle => ({ key: title, app: "An app", kind: "movie", title, posMs: 1, durMs: 2, at, ...over });
const names = (l: ReturnType<typeof mergeGoing>) => l.map((g) => (g.own ? g.own.title.name : `*${g.other.title}`));

test("titles of other apps join by when they were last watched", () => {
  assert.deepEqual(names(mergeGoing([own("A", 50), own("B", 20)], [other("C", 10), other("D", 30), other("E", 90)], 8)), ["*E", "A", "*D", "B", "*C"]);
  assert.deepEqual(names(mergeGoing([own("A", 50), own("B", 20)], [other("E", 90)], 2)), ["*E", "A"]);
});

test("a title Secretary has itself is there once, as its own", () => {
  assert.deepEqual(names(mergeGoing([own("Amélie", 5)], [other("Amelie", 90), other("Amélie ", 80)], 8)), ["Amélie"]);
  // The same title from two apps: once.
  assert.deepEqual(names(mergeGoing([], [other("F", 2), other("F", 1)], 8)), ["*F"]);
});

test("an episode's line holds what the app gave", () => {
  assert.equal(otherEpisode(other("S", 1, { season: "2", episode: "5", episodeTitle: "Home" })), "S2 · E5 · Home");
  assert.equal(otherEpisode(other("S", 1, { episodeTitle: "S" })), undefined);
  assert.equal(otherEpisode(other("S", 1)), undefined);
});

test("the screensaver of a child's profile holds only the children's collection", () => {
  const going = [own("A", 1, "https://example.com/a.jpg")];
  const day = [{ type: "movie" as const, title: { id: "tt9", name: "Day", year: "", rating: "", background: "https://example.com/day.jpg" } }];
  const folders = [{ name: "K", background: "https://example.com/k.jpg" }, { name: "none" }];
  assert.deepEqual(saverItems(true, going, day, folders).map((i) => i.title), ["K"]);
  assert.deepEqual(saverItems(false, going, day, folders).map((i) => i.title), ["A", "Day"]);
  assert.deepEqual(saverItems(true, going, day, []), []);
  // Nothing but https, and each picture once.
  assert.equal(saverItems(false, [own("X", 1, "http://192.0.2.1/x.jpg"), ...going, ...going], [], []).length, 1);
});
