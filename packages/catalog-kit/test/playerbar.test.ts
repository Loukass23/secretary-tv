import { test } from "node:test";
import assert from "node:assert/strict";
import { barActions, type BarFocus, type BarOffer, clock, ON_TIMELINE, seekStep, stepBar } from "../src/lib/playerbar.ts";

const all: BarOffer = { next: true, picture: true, sources: true, room: true, together: false };
const on = (i: number): BarFocus => ({ area: "buttons", i });

test("the buttons: Next only with an episode after, Picture and Sources only where there is something to change", () => {
  assert.deepEqual(barActions(all), ["play", "restart", "next", "subs", "audio", "picture", "sources", "more"]);
  assert.deepEqual(barActions({ ...all, next: false, picture: false, sources: false }), ["play", "restart", "subs", "audio", "more"]);
  assert.equal(barActions({ ...all, room: false }).pop(), "info", "nothing but the film's facts to go under More");
});

test("watching together leaves what is this TV's own: the room plays, pauses and moves on", () => {
  assert.deepEqual(barActions({ ...all, together: true }), ["subs", "audio", "picture", "more"]);
});

test("the way to the buttons is Down, and Up as well while the film plays; Up takes the remote back to the timeline", () => {
  assert.deepEqual(stepBar(ON_TIMELINE, "Down", 5, true), { focus: on(0) });
  assert.deepEqual(stepBar(ON_TIMELINE, "Up", 5, true), { focus: on(0) });
  assert.deepEqual(stepBar(ON_TIMELINE, "Down", 5, false), { focus: on(0) });
  assert.equal(stepBar(ON_TIMELINE, "Up", 5, false), null);
  assert.deepEqual(stepBar(on(3), "Up", 5, true), { focus: ON_TIMELINE });
});

test("on the timeline, Left, Right, OK and Back are the player's own", () => {
  for (const key of ["Left", "Right", "Enter", "Back", "PlayPause"]) {
    assert.equal(stepBar(ON_TIMELINE, key, 5, true), null, key);
    assert.equal(stepBar(ON_TIMELINE, key, 5, false), null, `${key}, paused`);
  }
});

test("on the buttons, Left and Right stop at the ends and OK runs the one under the remote", () => {
  assert.deepEqual(stepBar(on(0), "Left", 5, true), { focus: on(0) });
  assert.deepEqual(stepBar(on(3), "Right", 5, true), { focus: on(4) });
  assert.deepEqual(stepBar(on(4), "Right", 5, true), { focus: on(4) });
  assert.deepEqual(stepBar(on(2), "Enter", 5, false), { run: 2 });
  assert.deepEqual(stepBar(on(2), "Down", 5, false), { focus: on(2) });
  assert.equal(stepBar(on(2), "PlayPause", 5, true), null);
});

test("Back from the buttons hides the bar of a film that plays, and goes back to the timeline of a paused one: it never leaves the film", () => {
  assert.deepEqual(stepBar(on(2), "Back", 5, true), { hide: true });
  assert.deepEqual(stepBar(on(2), "Back", 5, false), { focus: ON_TIMELINE });
});

test("a press goes 10 s; held, it goes 30 s and then 60 s a step", () => {
  assert.deepEqual([0, 7, 8, 19, 20, 200].map(seekStep), [10, 10, 30, 30, 60, 60]);
});

test("the time is read as a clock's", () => {
  assert.deepEqual([0, 5, 1394.9, 3723, -3].map(clock), ["0:00", "0:05", "23:14", "1:02:03", "0:00"]);
});
