import { test } from "node:test";
import assert from "node:assert/strict";
import { BAR, barAt, SIDE, swell } from "../src/glass/wave.ts";

test("the assistant's line: closed it is one dot, where the ball is", () => {
  for (let i = -SIDE; i <= SIDE; i++) {
    const { x, scale } = barAt(i, 0, 1, 84);
    assert.equal(Math.abs(x), 0);
    assert.equal(scale * BAR.h, BAR.w, "as high as it is wide, however loud it is");
  }
});

test("the assistant's line: open and silent it is a row of round dots, never thinner than one", () => {
  const row = Array.from({ length: 2 * SIDE + 1 }, (_, k) => barAt(k - SIDE, 1, 0, 84));
  for (const b of row) assert.equal(b.scale * BAR.h, BAR.w);
  const gaps = row.slice(1).map((b, k) => b.x - row[k].x);
  assert.ok(gaps.every((g) => g === gaps[0] && g > BAR.w));
  assert.equal(row[0].x, -row.at(-1)!.x);
});

test("the assistant's line: a loud voice stays inside its room, tallest in the middle", () => {
  for (const h of [60, 76, 84]) {
    const tall = Array.from({ length: SIDE + 1 }, (_, i) => barAt(i, 1, 1, h).scale * BAR.h);
    assert.ok(Math.max(...tall) <= h && tall[0] === Math.max(...tall));
  }
  assert.ok(barAt(0, 1, 0.5, 84).scale < barAt(0, 1, 1, 84).scale);
});

test("the assistant's line: its own motion is low while it waits for a voice, higher while Secretary speaks", () => {
  const over = (s: "listening" | "speaking") => Array.from({ length: 200 }, (_, k) => swell(s, k % (SIDE + 1), k * 16));
  assert.ok(Math.max(...over("listening")) <= 0.11 && Math.min(...over("listening")) >= 0);
  assert.ok(Math.max(...over("speaking")) <= 1 && Math.min(...over("speaking")) > 0);
});
