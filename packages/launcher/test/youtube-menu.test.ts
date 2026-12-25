import { test } from "node:test";
import assert from "node:assert/strict";
import type { Video } from "@secretary/youtube";
import { cardRows } from "../src/youtube/card-rows.ts";
import { createLibrary, isGoing, resumeAt } from "../src/youtube/library.ts";
import { videoMenu } from "../src/youtube/menu.ts";

const video: Video = { id: "video000001", title: "A video", channel: "Example", channelId: `UC${"1".padStart(22, "0")}`, thumb: "https://example.com/t.jpg" };
function setup() {
  const mem = new Map<string, string>();
  const lib = createLibrary({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) }, () => 1000);
  const went: string[] = [];
  const lines = () => videoMenu(video, lib, { channel: (c) => void went.push(c.name), app: (id) => void went.push(id) });
  const press = (id: string) => lines().find((l) => l.id === id)!.run();
  return { lib, went, press, ids: () => lines().map((l) => l.id) };
}

test("youtube menu: a video says what can be done with it, and what was done", () => {
  const { lib, went, press, ids } = setup();
  assert.deepEqual(ids(), ["later", "channel", "follow", "app"]);
  assert.equal(press("later"), "Kept in Watch later");
  assert.equal(press("follow"), "Example is followed");
  assert.deepEqual([lib.isLater(video.id), lib.follows(video.channelId!)], [true, true]);
  assert.equal(press("follow"), "Example is no longer followed");
  assert.equal(press("channel"), undefined, "the screen shows it");
  press("app");
  assert.deepEqual(went, ["Example", video.id]);
});

test("youtube menu: off Continue watching it stays in the history with its place, and comes back once watched again", () => {
  const { lib, press, ids } = setup();
  const going = () => cardRows({ history: lib.history(), news: [], later: [], feed: [] }).map((r) => r.label);
  lib.watched(video, 300, 600);
  assert.equal(ids()[0], "leave");
  assert.equal(press("leave"), "Removed from Continue watching");
  assert.deepEqual([going(), lib.history().length, resumeAt(lib.history()[0]), isGoing(lib.history()[0])], [[], 1, 300, false]);
  assert.deepEqual(ids(), ["later", "channel", "follow", "forget", "app"]);
  lib.watched(video, 320, 600);
  assert.deepEqual(going(), ["Continue watching"]);
  press("forget");
  assert.deepEqual([going(), lib.history()], [[], []]);
});
