import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FEED_KEY,
  type Feed,
  type FeedSources,
  loadFeed,
  loadVideos,
  parseVideos,
  POPULAR_ROW,
  popularUrl,
  refreshFeed,
  refreshVideos,
  regionOf,
  watchPayload,
  YOUTUBE_KEY,
  YOUTUBE_TTL_MS,
} from "../src/youtube.ts";

const reply = {
  items: [
    { id: "v1", snippet: { title: "First", channelTitle: "Channel A", thumbnails: { medium: { url: "https://example.com/1m.jpg" }, high: { url: "https://example.com/1h.jpg" } } } },
    { id: "v2", snippet: { title: "No picture", thumbnails: {} } },
    { snippet: { title: "No id", thumbnails: { default: { url: "https://example.com/x.jpg" } } } },
    { id: "v4", snippet: { title: "Last", thumbnails: { default: { url: "https://example.com/4.jpg" } } } },
  ],
};

const memory = () => {
  const mem = new Map<string, string>();
  return { mem, store: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) } };
};

test("videos with an id, a title and a picture are kept, the best picture first", () => {
  const v = parseVideos(reply);
  assert.deepEqual(v.map((x) => x.id), ["v1", "v4"]);
  assert.equal(v[0].thumb, "https://example.com/1h.jpg");
  assert.equal(v[0].channel, "Channel A");
  assert.equal(v[1].channel, "");
  assert.deepEqual(parseVideos(null), []);
  assert.deepEqual(parseVideos({ items: "no" }), []);
});

test("the region comes from the TV's language and the url carries the key", () => {
  assert.equal(regionOf("en-GB"), "GB");
  assert.equal(regionOf("fr"), "US");
  assert.equal(regionOf(undefined), "US");
  assert.match(popularUrl("k 1", "GB"), /regionCode=GB&key=k%201$/);
  assert.equal(watchPayload("a b"), "v=a%20b");
});

test("a pull is kept for an hour, and a failed one keeps the last copy", async () => {
  const { mem, store } = memory();
  let calls = 0;
  const ok = (async () => (calls++, { ok: true, json: async () => reply })) as unknown as typeof fetch;
  assert.deepEqual((await refreshVideos(store, "k", "GB", ok, 1000)).map((v) => v.id), ["v1", "v4"]);
  assert.equal(loadVideos(store, 2000).fresh, true);
  await refreshVideos(store, "k", "GB", ok, 2000);
  assert.equal(calls, 1, "fresh: no second pull");
  const down = (async () => {
    throw new Error("offline");
  }) as unknown as typeof fetch;
  const later = 1000 + YOUTUBE_TTL_MS + 1;
  assert.equal(loadVideos(store, later).fresh, false);
  assert.deepEqual((await refreshVideos(store, "k", "GB", down, later)).map((v) => v.id), ["v1", "v4"]);
  assert.ok(mem.has(YOUTUBE_KEY));
});

test("without a key nothing is pulled", async () => {
  const { store } = memory();
  const never = (async () => {
    throw new Error("should not be called");
  }) as unknown as typeof fetch;
  assert.deepEqual(await refreshVideos(store, "", "US", never), []);
});

// The viewer's own feed (refreshFeed): home → subscriptions → popular.

const row = (label: string, id: string): Feed => ({ rows: [{ label, videos: [{ id, title: id, channel: "c", thumb: "https://example.com/t.jpg" }] }] });
const fails = async (): Promise<Feed> => {
  throw new Error("down");
};
const popularFetch = (async () => ({ ok: true, json: async () => reply })) as unknown as typeof fetch;
const sources = (over: Partial<FeedSources>): FeedSources => ({
  who: "",
  token: async () => "tok",
  home: async () => row("Home", "h1"),
  official: async () => row("Subs", "s1"),
  key: "k",
  region: "GB",
  fetch: popularFetch,
  ...over,
});

test("the TV sign-in reads the home feed, then the subscriptions, then the popular chart", async () => {
  assert.equal((await refreshFeed(memory().store, sources({ who: "tv" }), 1000)).from, "home");
  assert.equal((await refreshFeed(memory().store, sources({ who: "tv", home: fails }), 1000)).from, "subscriptions");
  const p = await refreshFeed(memory().store, sources({ who: "tv", home: fails, official: fails }), 1000);
  assert.equal(p.from, "popular");
  assert.equal(p.feed.rows[0].label, POPULAR_ROW);
});

test("the official sign-in never asks for the home feed; signed out reads only the chart", async () => {
  let asked = 0;
  const home = async () => (asked++, row("Home", "h1"));
  assert.equal((await refreshFeed(memory().store, sources({ who: "official", home }), 1000)).from, "subscriptions");
  assert.equal((await refreshFeed(memory().store, sources({ who: "", home }), 1000)).from, "popular");
  assert.equal(asked, 0);
});

test("a feed is kept an hour for the same sign-in, and a new sign-in reads again at once", async () => {
  const { store } = memory();
  let reads = 0;
  const home = async () => (reads++, row("Home", "h1"));
  await refreshFeed(store, sources({ who: "tv", home }), 1000);
  await refreshFeed(store, sources({ who: "tv", home }), 2000);
  assert.equal(reads, 1);
  assert.equal(loadFeed(store, "official", 2000).fresh, false);
  assert.equal((await refreshFeed(store, sources({ who: "official" }), 2000)).from, "subscriptions");
});

test("a failed read keeps the viewer's last feed instead of the chart", async () => {
  const { store } = memory();
  await refreshFeed(store, sources({ who: "tv" }), 1000);
  const later = 1000 + YOUTUBE_TTL_MS + 1;
  const r = await refreshFeed(store, sources({ who: "tv", home: fails, official: fails }), later);
  assert.equal(r.from, "home");
  assert.equal(r.feed.rows[0].videos[0].id, "h1");
});

test("before the first feed, an older Secretary's popular videos show as one row", () => {
  const { mem, store } = memory();
  mem.set(YOUTUBE_KEY, JSON.stringify({ at: 1, videos: parseVideos(reply) }));
  const f = loadFeed(store, "", 2);
  assert.deepEqual(f.feed.rows.map((r) => [r.label, r.videos.length]), [[POPULAR_ROW, 2]]);
  assert.equal(mem.has(FEED_KEY), false);
});
