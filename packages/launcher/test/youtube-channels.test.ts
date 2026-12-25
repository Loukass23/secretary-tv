import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { setLanguage } from "@secretary/tv-kit";
import { FR } from "@secretary/tv-kit/src/texts/fr.ts";
import type { Video } from "@secretary/youtube";
import { homeRows } from "../src/youtube/card-rows.ts";
import { groupNamed, groupsIn, newestOf, READY_GROUPS, sorted, steady } from "../src/youtube/channel-lists.ts";
import { best, near, SUBJECTS } from "../src/youtube/ideas.ts";
import { createLibrary, type Seen } from "../src/youtube/library.ts";
import { channelMenu } from "../src/youtube/menu.ts";

const chan = (n: number, name = `Channel ${n}`) => ({ id: `UC${String(n).padStart(22, "0")}`, name });
const video = (n: number, of: number, at = n): Video => ({ id: `video${String(n).padStart(6, "0")}`, title: `Video ${n}`, channel: `Channel ${of}`, channelId: chan(of).id, thumb: "https://example.com/t.jpg", at });
const seen = (v: Video, pos = 300, dur = 600): Seen => ({ video: v, pos, dur, at: 1 });
const names = (l: readonly { name: string }[]) => l.map((c) => c.name);
afterEach(() => setLanguage("en"));

test("channels: by the newest video, by name, or by how often they are watched", () => {
  const all = [chan(1, "Beta"), chan(2, "alpha"), chan(3, "Gamma")];
  const newest = newestOf([video(1, 1, 10), video(2, 3, 50), video(3, 1, 40)]);
  assert.equal(newest.get(chan(1).id)?.id, video(3, 1).id);
  const history = [seen(video(4, 2)), seen(video(5, 2)), seen(video(6, 3))];
  assert.deepEqual(names(sorted(all, "new", newest, history)), ["Gamma", "Beta", "alpha"], "one without a video is last");
  assert.deepEqual(names(sorted(all, "name", newest, history)), ["alpha", "Beta", "Gamma"]);
  assert.deepEqual(names(sorted(all, "most", newest, history)), ["alpha", "Gamma", "Beta"]);
});

test("channels: a list keeps its places while the remote is in it, new ones at its end", () => {
  const shown = [chan(3).id, chan(1).id, chan(2).id];
  assert.deepEqual(names(steady(shown, [chan(1), chan(4), chan(2), chan(3), chan(5)])), ["Channel 3", "Channel 1", "Channel 2", "Channel 4", "Channel 5"]);
  assert.deepEqual(names(steady(shown, [chan(2), chan(3)])), ["Channel 3", "Channel 2"], "one that left makes room");
});

test("groups: those in use, and a typed name finds one that is there already", () => {
  const notes = new Map([[chan(1).id, { group: "Weekend films", quiet: false }], [chan(2).id, { group: "Cooking", quiet: true }], [chan(9).id, { group: "Gone", quiet: false }]]);
  assert.deepEqual(groupsIn([chan(1), chan(2), chan(3)], notes), ["Cooking", "Weekend films"], "not that of a channel left since");
  assert.equal(groupNamed("  weekend   FILMS ", ["Weekend films"]), "Weekend films");
  assert.equal(groupNamed("cooking", []), "Cooking");
  assert.equal(groupNamed("trains de nuit", []), "Trains de nuit");
  assert.equal(groupNamed("  ", []), "");
  setLanguage("fr", FR);
  assert.equal(groupNamed("cuisine", []), "Cooking", "a ready group, by its name in the viewer's language");
});

test("ideas: the best followed first; beside what was watched, the most often there, without those followed", () => {
  assert.deepEqual(names(best([{ ...chan(1), subscribers: "900 k abonnés" }, { ...chan(2), subscribers: "2,1 M d'abonnés" }, chan(3)])), ["Channel 2", "Channel 1", "Channel 3"]);
  assert.deepEqual(names(near([[video(1, 1), video(2, 1), video(3, 2)], [video(4, 2), video(5, 3)]], new Set([chan(3).id]))), ["Channel 2", "Channel 1"]);
  assert.ok(SUBJECTS.every((s) => (READY_GROUPS as readonly string[]).includes(s.key)), "a subject is named as the group for it");
});

test("the YouTube home: nothing twice, nothing watched to its end but in the history", () => {
  const over = seen(video(1, 1), 600);
  const half = seen(video(2, 1));
  const rows = homeRows({ history: [half, over], news: [video(1, 1), video(2, 1), video(3, 1)], later: [video(3, 1), video(4, 1)], like: { to: video(2, 1), videos: [video(4, 1), video(5, 1)] }, feed: [{ label: "Popular on YouTube", videos: [video(5, 1)] }] });
  assert.deepEqual(rows.map((r) => [r.key, ...r.videos.map((v) => Number(v.id.slice(5)))]), [["going", 2], ["new", 3], ["later", 4], ["like", 5], ["history", 2, 1]]);
});

test("a channel's menu: follow it, or quiet it, give it a group, leave it", () => {
  const mem = new Map<string, string>();
  const lib = createLibrary({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) }, () => 1000);
  const asked: string[] = [];
  const menu = () => channelMenu(chan(1), lib, { group: (c) => void asked.push(c.name) });
  const press = (id: string) => menu().find((l) => l.id === id)!.run();
  assert.deepEqual(menu().map((l) => l.id), ["follow"]);
  press("follow");
  assert.deepEqual(menu().map((l) => [l.id, l.value]), [["quiet", undefined], ["group", "None ›"], ["follow", undefined]]);
  assert.equal(press("quiet"), "Channel 1 is quiet");
  assert.deepEqual([names(lib.channels()), names(lib.loud())], [["Channel 1"], []]);
  press("group");
  lib.setGroup(chan(1).id, "Cooking");
  assert.deepEqual([asked, menu()[0].label, menu()[1].value], [["Channel 1"], "Show its new videos again", "Cooking ›"]);
  press("quiet");
  assert.deepEqual([names(lib.loud()), lib.notes().get(chan(1).id)?.group], [["Channel 1"], "Cooking"], "the group stays");
});

test("a channel's picture is kept, the last seen first", () => {
  const mem = new Map<string, string>();
  const lib = createLibrary({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) });
  let told = 0;
  lib.onChange(() => told++);
  lib.setFace("a", "https://example.com/a.jpg");
  lib.setFace("a", "https://example.com/a.jpg");
  assert.deepEqual([[...lib.faces()], told], [[["a", "https://example.com/a.jpg"]], 1], "said once");
  mem.set("nest.youtube.faces", '{"a":1}');
  assert.equal(lib.faces().size, 0);
});
