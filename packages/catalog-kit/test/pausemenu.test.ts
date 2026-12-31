import { test } from "node:test";
import assert from "node:assert/strict";
import { pauseMenuShown, timeLeftLabel } from "../src/lib/pausemenu.ts";

test("time left reads as the rest of Secretary writes it", () => {
  assert.equal(timeLeftLabel(600, 3000), "40 min left");
  assert.equal(timeLeftLabel(0, 3900), "1 h 5 min left");
  assert.equal(timeLeftLabel(2990, 3000), "Less than a minute left");
  assert.equal(timeLeftLabel(10, 0), "");
});

test("it shows once paused after the start, with the setting on, never together", () => {
  const base = { enabled: true, started: true, playing: false, together: false };
  assert.equal(pauseMenuShown(base), true);
  assert.equal(pauseMenuShown({ ...base, enabled: false }), false);
  assert.equal(pauseMenuShown({ ...base, playing: true }), false);
  assert.equal(pauseMenuShown({ ...base, started: false }), false);
  assert.equal(pauseMenuShown({ ...base, together: true }), false);
});
