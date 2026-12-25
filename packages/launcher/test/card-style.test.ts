import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CARD_H,
  collapsedShape,
  DEFAULT_STYLES,
  EXPANDED,
  EXPANDED_W,
  loadCardStyles,
  openStyleMenu,
  saveCardStyles,
  MOVE_LINE,
  REMOVE_LINE,
  type StyleMenu,
  stepStyleMenu,
  styleFor,
  STYLES_KEY,
} from "../src/card-style.ts";
import { rowView } from "@secretary/tv-kit";
import { END_RECOMMEND, enter, type Layout, leave, step } from "../src/nest-nav.ts";

test("the default styles keep today's cards", () => {
  assert.deepEqual(collapsedShape(DEFAULT_STYLES.cinema), {
    w: 360,
    h: 540,
    count: 1,
    across: 1,
    boxes: [{ x: 0, y: 0, w: 360, h: 540, art: "poster" }],
  });
  const stills = collapsedShape(DEFAULT_STYLES.shows);
  assert.equal(stills.count, 2);
  assert.equal(stills.w, 436);
  assert.deepEqual(stills.boxes.map((b) => [b.y, b.h, b.art]), [[0, 259, "still"], [281, 259, "still"]]);
  const grid = collapsedShape(DEFAULT_STYLES.anime);
  assert.equal(grid.h, 540);
  assert.equal(grid.count, 6);
  assert.equal(grid.across, 3);
  assert.deepEqual(grid.boxes[4], { x: 191, y: 278, w: 175, h: 262, art: "poster" });
});

test("every layout is as tall as the row's other cards, and holds its items", () => {
  for (const layout of ["poster", "stills", "grid", "row", "thumbs"] as const) {
    const s = collapsedShape({ layout });
    assert.equal(s.h, CARD_H, layout);
    assert.equal(s.boxes.length, s.count, layout);
    for (const b of s.boxes) assert.ok(b.y + b.h <= s.h && b.x + b.w <= s.w, layout);
  }
  assert.equal(styleFor({}, "unknown").layout, "poster");
  assert.deepEqual(styleFor({ cinema: { layout: "row" } }, "cinema"), { layout: "row" });
});

test("an opened row keeps the focused title in the middle, and rests at its ends", () => {
  // 9 posters of 280px, 306px apart: 2728px, so the row moves 968px at most.
  const shift = (i: number, n: number) => rowView(i, n, EXPANDED.stride, EXPANDED.w, EXPANDED_W).shift;
  assert.equal(shift(0, 9), 0);
  assert.equal(shift(2, 9), 0);
  assert.equal(shift(4, 9) + EXPANDED_W / 2, 4 * EXPANDED.stride + EXPANDED.w / 2);
  assert.equal(shift(8, 9), 968);
  assert.equal(shift(2, 3), 0, "a row that fits does not move");
});

test("saved styles round-trip, and anything unreadable is dropped", () => {
  const box = new Map<string, string>();
  const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
  assert.deepEqual(loadCardStyles(store), {});
  saveCardStyles(store, { cinema: { layout: "stills" } });
  assert.deepEqual(loadCardStyles(store), { cinema: { layout: "stills" } });
  // An older Secretary on another TV of the profile drops a style without a size.
  assert.deepEqual(JSON.parse(box.get(STYLES_KEY)!), { cinema: { layout: "stills", size: "l" } });
  box.set(STYLES_KEY, JSON.stringify({ cinema: { layout: "huge", size: "m" }, anime: { layout: "row", size: "s" } }));
  assert.deepEqual(loadCardStyles(store), { anime: { layout: "row" } }, "the size older ones had goes");
  box.set(STYLES_KEY, "{not json");
  assert.deepEqual(loadCardStyles(store), {});
});

test("the menu previews each layout on the card; OK keeps it, Back puts the old one back", () => {
  let m: StyleMenu = openStyleMenu("cinema", DEFAULT_STYLES.cinema);
  assert.equal(m.line, 0);
  m = stepStyleMenu(m, "Down") as StyleMenu;
  assert.deepEqual(m.style, { layout: "stills" });
  assert.deepEqual(m.orig, DEFAULT_STYLES.cinema);
  m = stepStyleMenu(stepStyleMenu(m, "Down") as StyleMenu, "Down") as StyleMenu;
  assert.equal(m.style.layout, "row");
  assert.equal(stepStyleMenu(m, "Left"), m, "nothing to change sideways");
  assert.equal(stepStyleMenu(m, "Enter"), "keep");
  assert.equal(stepStyleMenu(m, "Back"), "undo");
  // Past the layouts, the card keeps the last one shown.
  m = stepStyleMenu(m, "Down") as StyleMenu;
  assert.equal(m.line, MOVE_LINE);
  assert.equal(m.style.layout, "row");
});

test("the last line of the menu removes the card from home, and Left and Right leave it alone there", () => {
  let m: StyleMenu = { ...openStyleMenu("cinema", DEFAULT_STYLES.cinema), line: MOVE_LINE };
  assert.equal(m.line, MOVE_LINE);
  assert.equal(stepStyleMenu(m, "Enter"), "move");
  m = stepStyleMenu(m, "Down") as StyleMenu;
  assert.equal(m.line, REMOVE_LINE);
  assert.deepEqual(m.style, DEFAULT_STYLES.cinema);
  assert.equal(stepStyleMenu(m, "Down"), m);
  assert.equal(stepStyleMenu(m, "Right"), m);
  assert.equal(stepStyleMenu(m, "Enter"), "remove");
  assert.equal(stepStyleMenu(m, "Back"), "undo");
  assert.equal((stepStyleMenu(m, "Up") as StyleMenu).line, MOVE_LINE);
});

test("an opened media card is one row: OK lands on the first title, the Open tile is last, Up and Back fold it", () => {
  // Cinema opened on one row of 6, then Shows and Home folded.
  const open: Layout = { ask: 1, cols: [{ count: 6, across: 6, rows: [6] }, { count: 2, across: 1 }, { count: 3, across: 1 }], menu: 0 };
  const card = { area: "row" as const, col: 0, i: 0 };
  const at = (i: number) => ({ area: "row" as const, col: 0, i, inside: true });
  assert.deepEqual(enter(card, open), at(0));
  assert.deepEqual(step(at(0), "Right", open), at(1));
  assert.deepEqual(step(at(5), "Right", open), at(5));
  assert.deepEqual(step(at(0), "Left", open), at(0));
  assert.deepEqual(step(at(3), "Up", open), card);
  assert.deepEqual(step(at(3), "Down", open), at(END_RECOMMEND), "Down from the last row is the end bar, beginning with Recommend me");
  assert.deepEqual(leave(at(4)), card);
});
