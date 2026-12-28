import { test } from "node:test";
import assert from "node:assert/strict";
import type { UnifiedResumeEntry } from "../src/apps.ts";
import { allHalfway, sameCard } from "../src/continue-card.ts";
import type { OtherTitle } from "../src/other-apps.ts";
import type { Seen } from "../src/youtube/library.ts";

const own = (name: string, updated: number, type: UnifiedResumeEntry["type"] = "movie"): UnifiedResumeEntry => ({ type, title: { id: `tt${name}`, name, year: "2020", rating: "" }, posSec: 60, durSec: 600, updated });
const other = (title: string, at: number): OtherTitle => ({ key: title, app: "An app", kind: "movie", title, posMs: 1, durMs: 2, at });
const video = (id: string, at: number, over: Partial<Seen> = {}): Seen => ({ video: { id, title: id, channel: "Example", thumb: "https://example.com/t.jpg" }, pos: 100, dur: 600, at, ...over });
const names = (l: ReturnType<typeof allHalfway>) => l.map((h) => (h.video ? `v:${h.video.video.id}` : h.own ? h.own.title.name : `*${h.other.title}`));

test("films, shows, videos and other apps' titles are one row, the last watched first", () => {
  // `own` comes kind by kind, so not in the order it was watched.
  assert.deepEqual(names(allHalfway([own("Film", 50), own("Show", 80, "series"), own("Anime", 10, "anime")], [other("Else", 60)], [video("a", 90), video("b", 20)])), ["v:a", "Show", "*Else", "Film", "v:b", "Anime"]);
  assert.deepEqual(names(allHalfway([own("Film", 50)], [other("Else", 60)], [video("a", 90)], 2)), ["v:a", "*Else"]);
  assert.deepEqual(allHalfway([], [], []), []);
});

test("a title of ours in another app is there once; a video that is over, hardly begun or taken off is not", () => {
  assert.deepEqual(names(allHalfway([own("Film", 5)], [other("Film", 90)], [])), ["Film"]);
  assert.deepEqual(names(allHalfway([], [], [video("over", 4, { pos: 595 }), video("glance", 3, { pos: 5 }), video("off", 2, { off: true }), video("live", 1, { dur: 0 })])), []);
});

test("a card that comes or goes leaves the remote on its card", () => {
  const was = ["assistant", "weather", "cinema"];
  const now = ["assistant", "continue", "weather", "cinema"];
  assert.deepEqual([0, 1, 2].map((c) => sameCard(was, now, c)), [0, 2, 3]);
  assert.equal(sameCard(now, was, 3), 2);
  // Its own card is gone: the next one takes its place.
  assert.equal(sameCard(now, was, 1), 1);
  // Moved by the viewer, who takes the remote along; and the first row of all.
  assert.equal(sameCard(was, ["assistant", "cinema", "weather"], 1), 1);
  assert.equal(sameCard([], was, 2), 2);
});
