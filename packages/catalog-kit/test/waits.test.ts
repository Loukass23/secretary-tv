import { test } from "node:test";
import assert from "node:assert/strict";
import { waiting } from "../src/lib/waits.ts";

test("the assistant over a film: one that played waits and goes on", () => {
  const w = waiting();
  assert.equal(w.release(false), false, "nothing held yet");
  assert.equal(w.hold(true), true);
  assert.equal(w.release(false), true);
  assert.equal(w.release(false), false, "once");
});

test("the assistant over a film: a paused one stays paused, and one started again is left alone", () => {
  const w = waiting();
  assert.equal(w.hold(false), false);
  assert.equal(w.release(false), false);
  w.hold(true);
  assert.equal(w.release(true), false);
  assert.equal(w.release(false), false);
});
