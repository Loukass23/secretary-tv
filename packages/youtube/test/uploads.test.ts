import { test } from "node:test";
import assert from "node:assert/strict";
import { channelName, createUploads, feedUrl, type KV, parseFeed, UPLOADS_KEY, UPLOADS_TTL_MS } from "../src/index.ts";

const uc = (c: string) => `UC${c.repeat(22)}`;
const A = { id: uc("a"), name: "Alpha" };
const B = { id: uc("b"), name: "Beta" };
const vid = (c: string, n: number) => `${c}-video-${String(n).padStart(3, "0")}`.slice(0, 11);
const HOUR = 3_600_000;
const T0 = Date.parse("2026-12-24T12:00:00Z");

const entry = (id: string, at: number, title = `Film ${id}`, channel = "x") => ` <entry>
  <id>yt:video:${id}</id>
  <yt:videoId>${id}</yt:videoId>
  <yt:channelId>${A.id}</yt:channelId>
  <title>${title}</title>
  <author><name>${channel}</name></author>
  <published>${new Date(at).toISOString()}</published>
  <media:group><media:title>not this title</media:title><media:description>Watch &lt;entry&gt; and more</media:description></media:group>
 </entry>`;
const feed = (...entries: string[]) => `<?xml version="1.0"?><feed><title>Videos</title><author><name>Alpha</name></author>${entries.join("")}</feed>`;

function setup(answers: Record<string, () => Response | Promise<Response>>) {
  const m = new Map<string, string>();
  const kv: KV = { get: <T,>(k: string) => (m.has(k) ? (JSON.parse(m.get(k)!) as T) : null), set: (k, v) => void m.set(k, JSON.stringify(v)) };
  const state = { now: T0, asked: [] as string[], open: 0, most: 0 };
  const f = (async (url: string) => {
    state.asked.push(url);
    state.most = Math.max(state.most, ++state.open);
    await new Promise((r) => setTimeout(r, 1));
    state.open--;
    return (answers[url] ?? (() => new Response("", { status: 404 })))();
  }) as typeof fetch;
  return { state, kv, m, up: createUploads({ kv, fetch: f, now: () => state.now }) };
}

test("a feed's videos: their own title and date, signs decoded, broken ones left out", () => {
  const xml = feed(entry(vid("a", 1), T0, "Salt &amp; Sea &#39;24&#39; &#x1F30A; &nope;"), entry("bad", T0), entry(vid("a", 2), NaN as never || T0).replace(/<published>.*<\/published>/, "<published>soon</published>"));
  assert.deepEqual(parseFeed(xml), [{ id: vid("a", 1), title: "Salt & Sea '24' 🌊 &nope;", channel: "x", thumb: `https://i.ytimg.com/vi/${vid("a", 1)}/mqdefault.jpg`, channelId: A.id, at: T0 }]);
  for (const s of ["", "<html>", "<entry>"]) assert.deepEqual(parseFeed(s), []);
});

test("new videos of every channel, newest first, under the names they are followed by", async () => {
  const { up, state } = setup({
    [feedUrl(A.id)]: () => new Response(feed(entry(vid("a", 1), T0 - 5 * HOUR), entry(vid("a", 2), T0 - HOUR))),
    [feedUrl(B.id)]: () => new Response(feed(entry(vid("b", 1), T0 - 2 * HOUR), entry(vid("b", 2), T0 + HOUR))),
  });
  assert.deepEqual(up.kept([A, B]), []);
  assert.deepEqual(await up.refresh([A, B]), { failed: 0 });
  assert.deepEqual(up.kept([A, B]).map((v) => [v.id, v.channel, v.channelId]), [[vid("a", 2), "Alpha", A.id], [vid("b", 1), "Beta", B.id], [vid("a", 1), "Alpha", A.id]], "a premiere is not out yet");
  assert.match(state.asked[0], /playlist_id=UULFa{22}$/, "the playlist without Shorts");
  assert.equal(up.kept([A, B], 1).length, 1);
});

test("one busy channel does not take the whole row", async () => {
  const { up } = setup({ [feedUrl(A.id)]: () => new Response(feed(...Array.from({ length: 15 }, (_, i) => entry(vid("a", i), T0 - i * HOUR)))) });
  await up.refresh([A]);
  assert.deepEqual(up.kept([A]).map((v) => v.id), [0, 1, 2, 3, 4].map((i) => vid("a", i)));
});

test("a feed is read once an hour, and again when asked, or when the clock went back", async () => {
  const { up, state } = setup({});
  await up.refresh([A]);
  await up.refresh([A]);
  assert.equal(state.asked.length, 1, "a channel without videos is an answer too");
  await up.refresh([A], { force: true });
  state.now += UPLOADS_TTL_MS;
  await up.refresh([A]);
  state.now -= 400 * 24 * HOUR;
  await up.refresh([A]);
  assert.equal(state.asked.length, 4);
});

test("a channel that does not answer keeps what it had, and is asked again", async () => {
  let down = false;
  const { up, state } = setup({ [feedUrl(A.id)]: () => (down ? new Response("", { status: 500 }) : new Response(feed(entry(vid("a", 1), T0)))), [feedUrl(B.id)]: () => (down ? Promise.reject(new TypeError("offline")) : new Response(feed(entry(vid("b", 1), T0)))) });
  await up.refresh([A, B]);
  down = true;
  state.now += UPLOADS_TTL_MS;
  assert.deepEqual(await up.refresh([A, B]), { failed: 2 });
  assert.equal(up.kept([A, B]).length, 2);
  down = false;
  assert.deepEqual(await up.refresh([A, B]), { failed: 0 });
  assert.equal(state.asked.length, 6);
});

test("a channel no longer followed is forgotten, also with no network", async () => {
  const { up, m, state } = setup({ [feedUrl(A.id)]: () => new Response(feed(entry(vid("a", 1), T0))), [feedUrl(B.id)]: () => new Response(feed(entry(vid("b", 1), T0))) });
  await up.refresh([A, B]);
  await up.refresh([A]);
  assert.deepEqual([up.kept([A, B]).map((v) => v.id), m.get(UPLOADS_KEY)!.includes(B.id), state.asked.length], [[vid("a", 1)], false, 2]);
});

test("a hundred channels are asked a few at a time, and stopping stops", async () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ id: `UC${String(i).padStart(22, "0")}`, name: `C${i}` }));
  const { up, state } = setup({});
  await up.refresh(many);
  assert.deepEqual([state.asked.length, state.most], [100, 6]);
  const stop = new AbortController();
  const other = setup({});
  const going = other.up.refresh(many, { signal: stop.signal });
  stop.abort();
  assert.deepEqual(await going, { failed: 0 });
  assert.ok(other.state.asked.length <= 6);
});

test("something else under the key is no reason to fail", () => {
  const { up, kv } = setup({});
  for (const v of ["x", 3, [], { [A.id]: null }, { [A.id]: { at: 1, videos: "no" } }]) {
    kv.set(UPLOADS_KEY, v);
    assert.deepEqual(up.kept([A]), []);
  }
});

test("a channel's own name, for one known by its id", async () => {
  const f = (async (u: string) => (u.includes(A.id) ? new Response(feed(entry(vid("a", 1), T0)).replace("<title>Videos</title>", "<title>Salt &amp; Sea</title>")) : new Response("", { status: u.includes(B.id) ? 500 : 404 }))) as typeof fetch;
  assert.equal(await channelName(A.id, { fetch: f }), "Salt & Sea");
  assert.deepEqual([await channelName(uc("c"), { fetch: f }), await channelName("../x", { fetch: f })], [null, null]);
  await assert.rejects(channelName(B.id, { fetch: f }), /500/, "no answer is not a channel that is gone");
});
