import { test } from "node:test";
import assert from "node:assert/strict";
import { type NuvioClient, TV_YOUTUBE_SETTINGS, YOUTUBE_SETTINGS } from "@secretary/nuvio";
import type { Video } from "@secretary/youtube";
import { createLibrary, MAX_HISTORY, resumeAt } from "../src/youtube/library.ts";

const id = (n: number) => `video${String(n).padStart(6, "0")}`;
const video = (n: number): Video => ({ id: id(n), title: `Video ${n}`, channel: "Example", thumb: "https://example.com/t.jpg" });
const channel = (n: number) => ({ id: `UC${String(n).padStart(22, "0")}`, name: `Channel ${n}` });

function memory() {
  const mem = new Map<string, string>();
  return { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
}
/** Nuvio's settings store; `during` runs while a read is on its way. */
function nuvio(start: Record<string, unknown> = {}) {
  const kept: Record<string, unknown> = { ...start };
  const o = { kept, pushes: [] as string[], during: () => {}, down: false };
  const client = {
    async rpc(name: string, a: { p_platform: string; p_settings_json?: unknown }) {
      await Promise.resolve();
      if (o.down) throw new Error("offline");
      if (name.includes("push")) {
        o.pushes.push(a.p_platform);
        kept[a.p_platform] = structuredClone(a.p_settings_json);
        return;
      }
      o.during();
      return [{ settings_json: structuredClone(kept[a.p_platform] ?? {}) }];
    },
  } as unknown as NuvioClient;
  return Object.assign(o, { client });
}
const managed = (...n: number[]) => ({ [YOUTUBE_SETTINGS]: { v: 1, channels: n.map(channel) } });

test("youtube library: the viewer's change comes before the manager's list, and only the TVs' entry is written", async () => {
  const cloud = nuvio(managed(1, 2));
  const lib = createLibrary(memory(), () => 1000);
  await lib.sync(cloud.client, 1);
  assert.deepEqual(lib.channels(), [channel(1), channel(2)]);
  assert.deepEqual(cloud.pushes, [], "nothing to say yet");
  lib.follow(channel(1), false);
  lib.follow(channel(3), true);
  await lib.sync(cloud.client, 1);
  assert.deepEqual(lib.channels(), [channel(2), channel(3)]);
  assert.deepEqual([lib.follows(channel(1).id), lib.follows(channel(3).id)], [false, true]);
  await lib.sync(cloud.client, 1);
  assert.deepEqual(cloud.pushes, [TV_YOUTUBE_SETTINGS], "sent once");
});

test("youtube library: two TVs come to the same end", async () => {
  const cloud = nuvio();
  const [a, b] = [createLibrary(memory(), () => 1000), createLibrary(memory(), () => 2000)];
  a.setLater(video(1), true);
  await a.sync(cloud.client, 1);
  b.setLater(video(2), true);
  await b.sync(cloud.client, 1);
  b.setLater(video(1), false);
  await b.sync(cloud.client, 1);
  await a.sync(cloud.client, 1);
  assert.deepEqual(b.later().map((v) => v.id), [id(2)]);
});

test("youtube library: a change made while Nuvio answers is not lost, nor one made offline", async () => {
  const cloud = nuvio();
  const lib = createLibrary(memory(), () => 1000);
  let once = true;
  cloud.during = () => {
    if (once) lib.setLater(video(1), true);
    once = false;
  };
  await lib.sync(cloud.client, 1);
  assert.equal(lib.isLater(id(1)), true);
  cloud.down = true;
  lib.follow(channel(1), true);
  await assert.rejects(lib.sync(cloud.client, 1));
  cloud.down = false;
  await lib.sync(cloud.client, 1);
  const kept = cloud.kept[TV_YOUTUBE_SETTINGS] as { follows: object; later: object };
  assert.deepEqual([Object.keys(kept.follows), Object.keys(kept.later)], [[channel(1).id], [id(1)]]);
});

test("youtube library: the history keeps each video once, the last first, and says where to go on", () => {
  const lib = createLibrary(memory(), () => 1000);
  const heard: string[] = [];
  lib.onChange((w) => heard.push(w));
  for (let n = 0; n <= MAX_HISTORY; n++) lib.watched(video(n), 60.4, 600);
  lib.watched(video(5), 300, 600);
  assert.equal(lib.history().length, MAX_HISTORY);
  assert.deepEqual([lib.history()[0].video.id, resumeAt(lib.history()[0])], [id(5), 300]);
  assert.ok(heard.every((w) => w === "here"), "the history is no news for Nuvio");
  lib.forget(id(5));
  assert.equal(lib.history().some((s) => s.video.id === id(5)), false);
  lib.clearHistory();
  assert.deepEqual(lib.history(), []);
  const at = (pos: number, dur: number) => resumeAt({ video: video(1), pos, dur, at: 0 });
  assert.deepEqual([at(5, 600), at(590, 600), at(200, 0), resumeAt(undefined)], [0, 0, 0, 0], "hardly begun, over, live, never seen");
});
