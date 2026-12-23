import { test } from "node:test";
import assert from "node:assert/strict";
import { firstRow, pickerStep, tileWidth } from "../src/picker-nav.ts";

test("the picker: along a row, between accounts, and down to Add account", () => {
  const cols = [4, 2];
  assert.deepEqual(pickerStep({ row: 0, col: 3 }, "Right", cols), { row: 0, col: 3 });
  assert.deepEqual(pickerStep({ row: 0, col: 3 }, "Down", cols), { row: 1, col: 1 });
  assert.deepEqual(pickerStep({ row: 1, col: 1 }, "Down", cols), { row: 2, col: 0 });
  assert.deepEqual(pickerStep({ row: 2, col: 0 }, "Down", cols), { row: 2, col: 0 });
  assert.deepEqual(pickerStep({ row: 2, col: 0 }, "Up", cols), { row: 1, col: 0 });
  assert.deepEqual(pickerStep({ row: 0, col: 0 }, "Up", []), { row: 0, col: 0 });
});

test("the picker: after a child there is nothing under the accounts", () => {
  assert.deepEqual(pickerStep({ row: 1, col: 1 }, "Down", [4, 2], false), { row: 1, col: 1 });
});

test("the picker: the row in focus shows, and a full account fits", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((r) => firstRow(r, 4)), [0, 0, 1, 2, 2]);
  assert.equal(firstRow(1, 1), 0);
  const w = tileWidth(7, 1200, 40, 220);
  assert.ok(7 * w + 6 * 40 <= 1200);
  assert.equal(tileWidth(2, 1200, 40, 220), 220);
});
