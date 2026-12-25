import { test } from "node:test";
import assert from "node:assert/strict";
import { step } from "../src/search-nav.ts";
import { clampRows, onSame, type RowLens, stepChannels, stepGrid, stepRows, stepWatch } from "../src/youtube/nav.ts";

const lens = (o: Partial<RowLens> = {}): RowLens => ({ rows: [{ key: "going", n: 3 }, { key: "new", n: 8 }], last: {}, ...o });

test("youtube home: up through the rows and out to the tabs, and back to where each row was left", () => {
  const l = lens({ last: { new: 5, going: 9 } });
  assert.deepEqual(stepRows({ row: "going", i: 0 }, "Down", l), { row: "new", i: 5 });
  assert.deepEqual(stepRows({ row: "new", i: 5 }, "Up", l), { row: "going", i: 2 }, "a row that got shorter");
  assert.equal(stepRows({ row: "going", i: 2 }, "Up", l), "up");
  assert.deepEqual(stepRows({ row: "new", i: 7 }, "Right", l), { row: "new", i: 7 });
  assert.deepEqual(stepRows({ row: "new", i: 7 }, "Down", l), { row: "new", i: 7 });
  const coming = lens({ rows: [{ key: "subjects", n: 10 }, { key: "ideas", n: 0 }, { key: "end", n: 2 }] });
  assert.deepEqual(stepRows({ row: "subjects", i: 3 }, "Down", coming), { row: "subjects", i: 3 }, "a row on its way is waited for");
  assert.deepEqual(stepRows({ row: "end", i: 0 }, "Up", coming), { row: "subjects", i: 0 });
});

test("youtube home: the focus stays on its row when one comes above it, and leaves one that went", () => {
  assert.deepEqual(clampRows({ row: "new", i: 4 }, lens({ rows: [{ key: "x", n: 1 }, { key: "new", n: 8 }] })), { row: "new", i: 4 });
  assert.deepEqual(clampRows({ row: "new", i: 7 }, lens({ rows: [{ key: "new", n: 2 }] })), { row: "new", i: 1 });
  assert.deepEqual(clampRows({ row: "later", i: 0 }, lens()), { row: "going", i: 0 });
});

test("youtube home: a new video in front does not take the one under the remote away", () => {
  const items = (...ids: string[]) => ids.map((id) => ({ id }));
  assert.deepEqual(onSame({ row: "new", i: 1, id: "b" }, items("new", "a", "b", "c")), { row: "new", i: 2 });
  assert.deepEqual(onSame({ row: "new", i: 1, id: "b" }, items("a", "c")), { row: "new", i: 1 }, "gone: the one in its place");
  assert.deepEqual(onSame({ row: "end", i: 1 }, []), { row: "end", i: 1 });
});

test("youtube channels: from the tabs to the groups, the subjects when there are some, and the channels", () => {
  const l = { groups: 5, subjects: 0, channels: 7, cols: 3, group: 2, subject: 0 };
  assert.equal(stepChannels({ area: "groups", i: 2 }, "Up", l), "up");
  assert.deepEqual(stepChannels({ area: "groups", i: 4 }, "Right", l), { area: "groups", i: 4 });
  assert.deepEqual(stepChannels({ area: "groups", i: 4 }, "Down", l), { area: "grid", i: 0 });
  assert.deepEqual(stepChannels({ area: "grid", i: 4 }, "Down", l), { area: "grid", i: 6 }, "a shorter last row");
  assert.deepEqual(stepChannels({ area: "grid", i: 1 }, "Up", l), { area: "groups", i: 2 }, "back on the group shown");
  assert.deepEqual(stepChannels({ area: "groups", i: 2 }, "Down", { ...l, channels: 0 }), { area: "groups", i: 2 }, "nothing under it yet");
  const ideas = { ...l, subjects: 11, subject: 6 };
  assert.deepEqual(stepChannels({ area: "groups", i: 2 }, "Down", ideas), { area: "subjects", i: 6 });
  assert.deepEqual(stepChannels({ area: "subjects", i: 6 }, "Up", ideas), { area: "groups", i: 2 });
  assert.deepEqual(stepChannels({ area: "subjects", i: 6 }, "Down", { ...ideas, channels: 0 }), { area: "subjects", i: 6 });
  assert.deepEqual(stepChannels({ area: "grid", i: 0 }, "Up", ideas), { area: "subjects", i: 6 });
});

test("youtube grid: a shorter last row ends on its last tile", () => {
  assert.equal(stepGrid(6, "Down", 9, 4), 8);
  assert.equal(stepGrid(8, "Down", 9, 4), 8);
  assert.equal(stepGrid(3, "Right", 9, 4), 3);
  assert.equal(stepGrid(2, "Up", 9, 4), "up");
});

test("youtube search: three tiles a row", () => {
  const l = { results: 8, cols: 3, recent: 0, buttons: 0, home: 0, lastKey: { row: 0, col: 0 }, lastResult: 4 };
  assert.deepEqual(step({ area: "keys", row: 0, col: 0 }, "Left", l), { area: "results", i: 5 });
  assert.deepEqual(step({ area: "results", i: 5 }, "Down", l), { area: "results", i: 7 });
  assert.equal(step({ area: "results", i: 5 }, "Right", l).area, "keys");
});

test("youtube player: down to the buttons, then to more videos when there are some", () => {
  assert.deepEqual(stepWatch({ area: "video", i: 0 }, "Down", 4, 5), { area: "buttons", i: 0 });
  assert.deepEqual(stepWatch({ area: "buttons", i: 3 }, "Down", 4, 5), { area: "more", i: 0 });
  assert.deepEqual(stepWatch({ area: "buttons", i: 3 }, "Down", 4, 0), { area: "buttons", i: 3 });
  assert.deepEqual(stepWatch({ area: "more", i: 4 }, "Up", 4, 5), { area: "buttons", i: 0 });
  assert.deepEqual(stepWatch({ area: "buttons", i: 1 }, "Up", 4, 5), { area: "video", i: 0 });
});
