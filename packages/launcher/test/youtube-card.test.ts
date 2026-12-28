import { test } from "node:test";
import assert from "node:assert/strict";
import type { Video } from "@secretary/youtube";
import { cardRows, foldedVideos, halfwayVideoItem } from "../src/youtube/card-rows.ts";
import { isSeen, resumeAt, type Seen } from "../src/youtube/library.ts";

const video = (id: string): Video => ({ id, title: `Video ${id}`, channel: "Example", thumb: "https://example.com/t.jpg" });
const seen = (id: string, pos: number, dur = 600): Seen => ({ video: video(id), pos, dur, at: 1 });
const list = (...ids: string[]) => ids.map(video);
const ids = (rows: ReturnType<typeof cardRows>) => rows.map((r) => [r.label, ...r.videos.map((v) => v.video.id)]);

test("a video is over near its end; a live stream never is", () => {
  assert.deepEqual([isSeen(undefined), isSeen(seen("a", 300)), isSeen(seen("a", 571)), isSeen(seen("a", 25, 30)), isSeen(seen("a", 0, 0))], [false, false, true, true, false]);
  for (const pos of [0, 14, 15, 300, 569, 570, 600]) assert.ok(!(isSeen(seen("a", pos)) && resumeAt(seen("a", pos))), `at ${pos} it is one or the other`);
});

test("the viewer's own videos come first, and what is over is nowhere", () => {
  const rows = cardRows({
    history: [seen("half", 300), seen("over", 600), seen("glance", 5)],
    news: list("new1", "over", "half"),
    later: list("later1", "new1", "over"),
    feed: [{ label: "Popular on YouTube", videos: list("pop", "over", "later1") }],
  });
  assert.deepEqual(ids(rows), [["Continue watching", "half"], ["New from your channels", "new1"], ["Watch later", "later1"], ["Popular on YouTube", "pop"]]);
  assert.deepEqual(rows[0].videos[0], { video: video("half"), progress: 0.5, left: 300 });
});

test("rows with nothing in them are left out", () => {
  assert.deepEqual(cardRows({ history: [], news: [], later: [], feed: [] }), []);
  assert.deepEqual(ids(cardRows({ history: [seen("over", 600)], news: list("over"), later: list("a"), feed: [] })), [["Watch later", "a"]]);
});

test("folded, two left halfway at most when there is something new", () => {
  const going = [seen("g1", 100), seen("g2", 100), seen("g3", 100)];
  const folded = (news: Video[]) => foldedVideos(cardRows({ history: going, news, later: [], feed: [] }), 3).map((v) => v.video.id);
  assert.deepEqual(folded(list("n1", "n2")), ["g1", "g2", "n1"]);
  assert.deepEqual(folded([]), ["g1", "g2", "g3"]);
  // With the Continue watching card on the home, only where there is nothing else.
  const elsewhere = (news: Video[]) => foldedVideos(cardRows({ history: going, news, later: [], feed: [] }), 3, true).map((v) => v.video.id);
  assert.deepEqual(elsewhere(list("n1", "n2")), ["n1", "n2", "g1"]);
});

test("on the Continue watching card a video has its title under the picture, and the channel with the caption", () => {
  const it = halfwayVideoItem(seen("half", 300));
  assert.deepEqual([it.title, it.episode, it.sub, it.ownWords, it.resume, it.progress, it.left], ["Video half", "Video half", "Example", true, true, 0.5, "5 min left"]);
});
