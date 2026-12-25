import { test } from "node:test";
import assert from "node:assert/strict";
import { type NuvioClient, TV_MEDIA_SETTINGS, TV_YOUTUBE_SETTINGS, YOUTUBE_SETTINGS } from "@secretary/nuvio";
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

test("youtube library: groups and quiet channels go from one TV to the other, each as it was last left", async () => {
  // A newer Secretary keeps more in the same entry.
  const cloud = nuvio({ [TV_MEDIA_SETTINGS]: { v: 2, music: { liked: ["x"] } } });
  const [a, b] = [createLibrary(memory(), () => 1000), createLibrary(memory(), () => 2000)];
  for (const n of [1, 2]) a.follow(channel(n), true);
  a.setGroup(channel(1).id, "Cooking");
  a.setQuiet(channel(2).id, true);
  await a.sync(cloud.client, 1);
  await b.sync(cloud.client, 1);
  assert.deepEqual([b.notes().get(channel(1).id)?.group, b.loud().map((c) => c.name)], ["Cooking", ["Channel 1"]]);
  b.setGroup(channel(1).id, "");
  b.setQuiet(channel(2).id, false);
  await b.sync(cloud.client, 1);
  await a.sync(cloud.client, 1);
  assert.deepEqual([a.notes().size, a.loud().length], [0, 2]);
  assert.deepEqual((cloud.kept[TV_MEDIA_SETTINGS] as { music: unknown }).music, { liked: ["x"] }, "what this one does not know stays");
  const pushes = cloud.pushes.length;
  await a.sync(cloud.client, 1);
  assert.equal(cloud.pushes.length, pushes, "nothing new to say");
});

test("youtube library: an older Secretary's entry is not where the groups are", async () => {
  const cloud = nuvio();
  const lib = createLibrary(memory(), () => 1000);
  lib.follow(channel(1), true);
  lib.setGroup(channel(1).id, "News");
  await lib.sync(cloud.client, 1);
  assert.deepEqual(cloud.pushes, [TV_YOUTUBE_SETTINGS, TV_MEDIA_SETTINGS]);
  assert.ok(!JSON.stringify(cloud.kept[TV_YOUTUBE_SETTINGS]).includes("News"));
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

test("youtube library: hundreds of channels at once are one change, and bring their pictures", async () => {
  const cloud = nuvio();
  const lib = createLibrary(memory(), () => 1000);
  lib.follow(channel(1), false);
  const heard: string[] = [];
  lib.onChange((w) => heard.push(w));
  lib.followAll(Array.from({ length: 900 }, (_, n) => ({ ...channel(n), ...(n % 2 && { avatar: `https://example.com/${n}.jpg` }) })));
  assert.deepEqual([lib.channels().length, lib.follows(channel(1).id), lib.faces().size, heard], [900, true, 450, ["tv"]]);
  await lib.sync(cloud.client, 1);
  const other = createLibrary(memory(), () => 2000);
  await other.sync(cloud.client, 1);
  assert.deepEqual([other.channels().length, cloud.pushes.length], [900, 1]);
});
