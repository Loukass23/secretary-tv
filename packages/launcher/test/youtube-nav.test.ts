import { test } from "node:test";
import assert from "node:assert/strict";
import { step } from "../src/search-nav.ts";
import { BAR, clampRows, type RowLens, rowOffset, stepGrid, stepRows, stepWatch } from "../src/youtube/nav.ts";

const lens = (o: Partial<RowLens> = {}): RowLens => ({ bar: 2, rows: [{ key: "going", n: 3 }, { key: "new", n: 8 }], last: {}, ...o });

test("youtube home: up through the rows to the buttons and out, and back to where each row was left", () => {
  const l = lens({ last: { new: 5, going: 9 } });
  assert.deepEqual(stepRows({ row: "going", i: 0 }, "Down", l), { row: "new", i: 5 });
  assert.deepEqual(stepRows({ row: "new", i: 5 }, "Up", l), { row: "going", i: 2 }, "a row that got shorter");
  assert.deepEqual(stepRows({ row: "going", i: 2 }, "Up", l), { row: BAR, i: 0 });
  assert.equal(stepRows({ row: BAR, i: 1 }, "Up", l), "header");
  assert.deepEqual(stepRows({ row: BAR, i: 1 }, "Down", l), { row: "going", i: 2 });
  assert.deepEqual(stepRows({ row: "new", i: 7 }, "Right", l), { row: "new", i: 7 });
  assert.deepEqual(stepRows({ row: "new", i: 7 }, "Down", l), { row: "new", i: 7 });
  assert.deepEqual(stepRows({ row: BAR, i: 0 }, "Down", lens({ rows: [] })), { row: BAR, i: 0 });
});

test("youtube home: the focus stays on its row when one comes above it, and leaves one that went", () => {
  assert.deepEqual(clampRows({ row: "new", i: 4 }, lens({ rows: [{ key: "x", n: 1 }, { key: "new", n: 8 }] })), { row: "new", i: 4 });
  assert.deepEqual(clampRows({ row: "new", i: 7 }, lens({ rows: [{ key: "new", n: 2 }] })), { row: "new", i: 1 });
  assert.deepEqual(clampRows({ row: "later", i: 0 }, lens()), { row: "going", i: 0 });
  assert.deepEqual(clampRows({ row: "later", i: 0 }, lens({ rows: [] })), { row: BAR, i: 0 });
});

test("youtube grid: a shorter last row ends on its last tile", () => {
  assert.equal(stepGrid(6, "Down", 9, 4), 8);
  assert.equal(stepGrid(8, "Down", 9, 4), 8);
  assert.equal(stepGrid(3, "Right", 9, 4), 3);
  assert.equal(stepGrid(2, "Up", 9, 4), "up");
  assert.equal(rowOffset(0, 9, 100, 400), 0);
  assert.equal(rowOffset(8, 9, 100, 400), 500);
  assert.equal(rowOffset(2, 3, 100, 400), 0, "a row that fits does not move");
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
