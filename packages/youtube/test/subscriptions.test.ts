import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSubscriptions, follow, followed, FORGET_MS, isFollowed, laterVideos, MAX_LATER, MAX_SUBSCRIPTIONS, mergeTvYoutube, NO_TV_YOUTUBE, readSubscriptions, readTvYoutube, type TvYoutube, type Video, watchLater, writeTvYoutube } from "../src/index.ts";

const uc = (c: string) => `UC${c.repeat(22)}`;
const A = { id: uc("a"), name: "Alpha" };
const B = { id: uc("b"), name: "Beta" };
const C = { id: uc("c"), name: "Gamma" };
const url = (id: string) => `https://www.youtube.com/channel/${id}`;
const video = (n: number, more: Partial<Video> = {}): Video => ({ id: `video${String(n).padStart(6, "0")}`, title: `Film ${n}`, channel: "Alpha", thumb: "https://i.ytimg.com/x.jpg", ...more });
const T = Date.parse("2026-12-24T12:00:00Z");
const DAY = 86_400_000;

test("Google Takeout's file, whatever the language of its first line", () => {
  for (const head of ["Channel Id,Channel Url,Channel Title", "ID des chaînes,URL des chaînes,Titres des chaînes"]) {
    const csv = `\uFEFF${head}\r\n${A.id},http://www.youtube.com/channel/${A.id},Alpha\r\n${B.id},http://www.youtube.com/channel/${B.id},"Beta, ""the"" channel"\r\n\r\n`;
    assert.deepEqual(readSubscriptions(csv), { channels: [A, { id: B.id, name: 'Beta, "the" channel' }], ask: [], unread: 0 });
  }
});

test("the exports of NewPipe, LibreTube and FreeTube", () => {
  const newPipe = { app_version: "0.27", subscriptions: [{ service_id: 0, url: url(A.id), name: " Alpha " }, { service_id: 1, url: "https://soundcloud.example/x", name: "Music" }, { service_id: 0, url: "https://www.youtube.com/@beta", name: "Beta" }, { service_id: 0, url: "https://example.com/x", name: "?" }] };
  assert.deepEqual(readSubscriptions(JSON.stringify(newPipe)), { channels: [A], ask: ["https://www.youtube.com/@beta"], unread: 1 });
  const freeTube = [{ _id: "allChannels", name: "All", subscriptions: [{ id: A.id, name: "Alpha", thumbnail: "x" }] }, { _id: "p2", name: "Kids", subscriptions: [{ id: B.id, name: "Beta" }, { id: A.id, name: "Alpha" }] }].map((x) => JSON.stringify(x)).join("\n");
  assert.deepEqual(readSubscriptions(freeTube).channels, [A, B]);
});

test("an OPML file, and lines pasted by hand", () => {
  const opml = `<?xml version="1.0"?><opml version="1.1"><body><outline text="YouTube"><outline text="Alpha &amp; Co" type="rss" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${A.id}"/></outline></body></opml>`;
  assert.deepEqual(readSubscriptions(opml), { channels: [{ id: A.id, name: "Alpha & Co" }], ask: [], unread: 0 });
  assert.deepEqual(readSubscriptions(`${url(A.id)}\n@beta\n${B.id}\n@beta\nhello\nhttps://youtu.be/video000001`), { channels: [{ id: A.id, name: A.id }, { id: B.id, name: B.id }], ask: ["https://www.youtube.com/@beta"], unread: 2 });
});

test("the wrong file gives nothing, and a huge one is cut", () => {
  for (const s of ["", "{", "{}", "[1,2]", "null", '{"subscriptions":{}}', "PK\u0003\u0004", "a,b,c"]) assert.deepEqual(readSubscriptions(s).channels, [], s);
  assert.equal(readSubscriptions(Array.from({ length: MAX_SUBSCRIPTIONS + 50 }, (_, i) => `UC${String(i).padStart(22, "0")}`).join("\n")).channels.length, MAX_SUBSCRIPTIONS);
});

test("the manager's list is read leniently", () => {
  assert.deepEqual(cleanSubscriptions([A, A, { id: B.id }, { id: "x", name: "bad" }, null, 3]), [A, { id: B.id, name: B.id }]);
  for (const v of [null, {}, "x"]) assert.deepEqual(cleanSubscriptions(v), []);
});

test("what the viewer did on the TV comes before the manager's list", () => {
  let tv = follow(NO_TV_YOUTUBE, A, false, T);
  tv = follow(tv, C, true, T);
  assert.deepEqual(followed([A, B], tv), [B, C]);
  assert.deepEqual([A, B, C].map((c) => isFollowed(c.id, [A, B], tv)), [false, true, true]);
  assert.deepEqual(followed([B, C], follow(tv, A, true, T + 1)), [B, C, A], "each once, also when both have it");
  assert.deepEqual(NO_TV_YOUTUBE.follows.size, 0, "nothing is changed in place");
});

test("two TVs: each thing is as it was last left, whichever is read first", () => {
  const living = watchLater(follow(follow(NO_TV_YOUTUBE, A, true, T), B, true, T + 5), video(1), true, T);
  const bedroom = watchLater(follow(follow(NO_TV_YOUTUBE, A, false, T + 9), C, true, T), video(1), false, T + 1);
  const both = mergeTvYoutube(living, bedroom, T + DAY);
  assert.deepEqual(both, mergeTvYoutube(bedroom, living, T + DAY));
  assert.deepEqual([[...both.follows].map(([id, m]) => [id, m.on]), laterVideos(both)], [[[A.id, false], [B.id, true], [C.id, true]], []]);
  const [x, y] = [follow(NO_TV_YOUTUBE, A, true, T), follow(NO_TV_YOUTUBE, A, false, T)];
  assert.deepEqual([mergeTvYoutube(x, y, T), mergeTvYoutube(y, x, T)].map((m) => m.follows.get(A.id)!.on), [false, false], "the same moment");
});

test("a TV with its clock ahead does not win for ever", () => {
  const ahead = follow(NO_TV_YOUTUBE, A, true, T + 400 * DAY);
  const once = mergeTvYoutube(ahead, NO_TV_YOUTUBE, T);
  assert.equal(once.follows.get(A.id)!.at, T);
  assert.equal(mergeTvYoutube(once, follow(NO_TV_YOUTUBE, A, false, T + 1), T + 2).follows.get(A.id)!.on, false);
});

test("what was taken off is remembered for a while, then forgotten; what is on stays", () => {
  const tv = follow(follow(NO_TV_YOUTUBE, A, false, T), B, true, T);
  assert.deepEqual([...mergeTvYoutube(tv, NO_TV_YOUTUBE, T + FORGET_MS - 1).follows.keys()], [A.id, B.id]);
  assert.deepEqual([...mergeTvYoutube(tv, NO_TV_YOUTUBE, T + FORGET_MS).follows.keys()], [B.id]);
});

test("Watch later: the last added first, the oldest gone when it is full", () => {
  let tv: TvYoutube = NO_TV_YOUTUBE;
  for (let i = 0; i < MAX_LATER + 10; i++) tv = watchLater(tv, video(i), true, T + i);
  tv = mergeTvYoutube(tv, NO_TV_YOUTUBE, T + DAY);
  const list = laterVideos(tv);
  assert.deepEqual([list.length, list[0].id, list.at(-1)!.id], [MAX_LATER, video(MAX_LATER + 9).id, video(10).id]);
});

test("stored and read back the same, and a stranger's object does no harm", () => {
  const tv = watchLater(follow(NO_TV_YOUTUBE, A, true, T), video(1, { channelId: A.id, seconds: 90, views: "not kept" }), true, T);
  assert.deepEqual(readTvYoutube(JSON.parse(JSON.stringify(writeTvYoutube(tv)))), tv);
  assert.equal(writeTvYoutube(NO_TV_YOUTUBE), null);
  // Eleven letters, as a video's id has.
  const odd = readTvYoutube(JSON.parse(`{"follows":{"__proto__":{"on":true,"at":1},"${A.id}":{"on":"yes","at":1},"${B.id}":{"on":true,"at":1}},"later":{"constructor":{"on":true,"at":1},"video000001":{"on":true,"at":1,"video":{"title":"T"}}}}`));
  assert.deepEqual([[...odd.follows], laterVideos(odd).map((v) => v.id)], [[[B.id, { on: true, at: 1, name: B.id }]], ["video000001"]]);
  assert.equal(isFollowed("constructor", [], odd), false);
  for (const v of [null, 3, "x", [], { follows: [], later: 3 }]) assert.deepEqual(readTvYoutube(v), NO_TV_YOUTUBE);
});
