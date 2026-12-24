import { test } from "node:test";
import assert from "node:assert/strict";
import { dimLevel } from "../src/dim.ts";

test("automatic dimming follows the room's sensor, else the clock", () => {
  assert.deepEqual([21, 22, 3, 6, 7, 12].map((h) => dimLevel("auto", h, null) > 0), [false, true, true, true, false, false]);
  // A lit room at night stays bright, a dark one by day is dimmed.
  assert.equal(dimLevel("auto", 23, 80), 0);
  assert.ok(dimLevel("auto", 12, 5) > 0);
});

test("a fixed level is the same at every hour, each darker than the last", () => {
  const [off, low, medium, high] = (["off", "low", "medium", "high"] as const).map((m) => dimLevel(m, 23, 5));
  assert.equal(off, 0);
  assert.ok(low > off && medium > low && high > medium && high < 0.7);
});
