import { test } from "node:test";
import assert from "node:assert/strict";
import type { UnifiedResumeEntry } from "../src/apps.ts";
import { allHalfway, type ContinueTab, follow, tabbed } from "../src/continue-card.ts";
import type { RowColumn } from "../src/cards.tsx";
import type { OtherTitle } from "../src/other-apps.ts";
import type { Seen } from "../src/youtube/library.ts";

const own = (name: string, updated: number, type: UnifiedResumeEntry["type"] = "movie"): UnifiedResumeEntry => ({ type, title: { id: `tt${name}`, name, year: "2020", rating: "" }, posSec: 60, durSec: 600, updated });
const other = (title: string, at: number): OtherTitle => ({ key: title, app: "An app", kind: "movie", title, posMs: 1, durMs: 2, at });
const video = (id: string, at: number, over: Partial<Seen> = {}): Seen => ({ video: { id, title: id, channel: "Example", thumb: "https://example.com/t.jpg" }, pos: 100, dur: 600, at, ...over });
const names = (l: ReturnType<typeof allHalfway>) => l.map((h) => (h.video ? `v:${h.video.video.id}` : h.own ? h.own.title.name : `*${h.other.title}`));

test("films, shows, videos and other apps' titles are one row, the last watched first", () => {
  // `own` comes kind by kind, so not in the order it was watched.
  assert.deepEqual(names(allHalfway([own("Film", 50), own("Show", 80, "series"), own("Anime", 10, "anime")], [other("Else", 60)], [video("a", 90), video("b", 20)])), ["v:a", "Show", "*Else", "Film", "v:b", "Anime"]);
  assert.deepEqual(allHalfway([], [], []), []);
});

test("a title of ours in another app is there once; a video that is over, hardly begun or taken off is not", () => {
  assert.deepEqual(names(allHalfway([own("Film", 5)], [other("Film", 90)], [])), ["Film"]);
  assert.deepEqual(names(allHalfway([], [], [video("over", 4, { pos: 595 }), video("glance", 3, { pos: 5 }), video("off", 2, { off: true }), video("live", 1, { dur: 0 })])), []);
});

const media = (key: string, ...titles: string[]): RowColumn => ({ kind: "media", key, label: key, name: key, unit: "titles", heading: "", style: { layout: "stills" }, run: () => {}, items: titles.map((title) => ({ title, poster: `${title}.jpg` })) });

test("a card that comes or goes leaves the remote on its card", () => {
  const cards = (...keys: string[]) => keys.map((k) => media(k, "x"));
  const on = (was: RowColumn[], now: RowColumn[], col: number) => follow(was, now, { area: "row", col, i: 0 }).col;
  const was = cards("assistant", "weather", "cinema");
  const now = cards("assistant", "continue", "weather", "cinema");
  assert.deepEqual([0, 1, 2].map((c) => on(was, now, c)), [0, 2, 3]);
  assert.equal(on(now, was, 3), 2);
  // Its own card is gone: the next one takes its place.
  assert.equal(on(now, was, 1), 1);
  // Moved by the viewer, who takes the remote along; and the first row of all.
  assert.equal(on(was, cards("assistant", "cinema", "weather"), 1), 1);
  assert.equal(on([], was, 2), 2);
});

test("the remote follows its card and, inside it, its title", () => {
  const weather: RowColumn = { kind: "weather", key: "weather", label: "Weather", weather: null, run: () => {} };
  const inside = (col: number, i: number) => ({ area: "row", col, i, inside: true }) as const;
  const was = [media("continue", "a", "b"), weather, media("cinema", "x", "y")];
  // The video just watched leads the row.
  assert.deepEqual(follow(was, [media("continue", "b", "a"), weather, was[2]], inside(0, 1)), inside(0, 0));
  // The card is gone with its last title: on the next one, not inside it. Elsewhere, along with the cards.
  assert.deepEqual(follow(was, was.slice(1), inside(0, 0)), { area: "row", col: 0, i: 0 });
  assert.deepEqual(follow(was, was.slice(1), inside(2, 1)), inside(1, 1));
  // Put in another order from the phone while one is open: still in that one.
  assert.deepEqual(follow(was, [was[2], weather, was[0]], inside(2, 1)), inside(0, 1));
  // Nothing moved: the very same focus, so nothing is drawn again. The first row of all has nothing to follow.
  const at = inside(0, 1);
  assert.equal(follow(was, [...was], at), at);
  assert.equal(follow(was, [media("continue", "a", "b"), was[1], was[2]], at), at);
  assert.equal(follow([], was, at), at);
});

test("the tabs are those with something in them, and each holds its own kind", () => {
  const episode = { id: "e", season: 1, episode: 2, name: "" };
  const all = allHalfway(
    [own("Film", 90), own("Show", 80, "series"), { ...own("Anime", 70, "anime"), episode }, own("Anime film", 60, "anime")],
    [other("Else", 50), { ...other("Else show", 40), kind: "series" }],
    [video("a", 30), video("b", 20)],
  );
  const on = (tab: ContinueTab) => tabbed(all, tab);
  assert.deepEqual(on("all").tabs, ["all", "movies", "shows", "youtube"]);
  assert.deepEqual([on("all").at, on("all").list.length], [0, 8]);
  assert.deepEqual([on("movies").at, names(on("movies").list)], [1, ["Film", "Anime film", "*Else"]]);
  assert.deepEqual([on("shows").at, names(on("shows").list)], [2, ["Show", "Anime", "*Else show"]]);
  assert.deepEqual([on("youtube").at, names(on("youtube").list)], [3, ["v:a", "v:b"]]);
});

test("no tab is empty, and one kind alone needs none", () => {
  const some = allHalfway([own("Film", 2)], [], [video("a", 1)]);
  assert.deepEqual(tabbed(some, "all").tabs, ["all", "movies", "youtube"]);
  // The last show was taken off while its tab was open: back to all of it.
  assert.deepEqual([tabbed(some, "shows").at, names(tabbed(some, "shows").list)], [0, ["Film", "v:a"]]);
  assert.deepEqual([tabbed(allHalfway([own("Film", 2)], [], []), "movies").tabs, tabbed([], "all").tabs], [[], []]);
});

test("many videos do not push the films out of their tab", () => {
  const all = allHalfway([own("Film", 1)], [], Array.from({ length: 40 }, (_, i) => video(`v${i}`, 100 + i)));
  assert.equal(tabbed(all, "all").list.length, 16);
  assert.deepEqual(names(tabbed(all, "movies").list), ["Film"]);
});

test("changing the tab leaves the remote on the tabs", () => {
  const card = (...titles: string[]): RowColumn[] => [media("continue", ...titles)];
  const at = { area: "row", col: 0, i: -1, inside: true } as const;
  assert.equal(follow(card("a", "b", "c"), card("b"), at), at);
});
