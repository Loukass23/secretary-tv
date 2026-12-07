import { test } from "node:test";
import assert from "node:assert/strict";
import {
  baseScriptUrl,
  checkDevice,
  createAuth,
  homeFeed,
  type KV,
  officialFeed,
  officialProfile,
  parseBrowse,
  parseVideoItems,
  startDevice,
  subscriptionUploads,
  TOKENS_KEY,
  tvClientFromScript,
  tvProfile,
  uploadsOf,
  waitForDevice,
} from "../src/index.ts";

function memKv(): KV & { m: Map<string, unknown> } {
  const m = new Map<string, unknown>();
  return { m, get: <T>(k: string) => (m.has(k) ? (m.get(k) as T) : null), set: (k, v) => void m.set(k, v) };
}

type Call = { url: string; method: string; body: string };
function fakeFetch(answer: (c: Call) => { status?: number; body?: unknown; text?: string }) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const c: Call = { url, method: init.method ?? "GET", body: typeof init.body === "string" ? init.body : "" };
    calls.push(c);
    const a = answer(c);
    const text = a.text ?? JSON.stringify(a.body ?? {});
    return new Response(text, { status: a.status ?? 200 });
  }) as typeof fetch;
  return { f, calls };
}

const P = officialProfile("id-1.apps.googleusercontent.com", "s1");

// Sign-in

test("startDevice asks for a code with the profile's client and scope", async () => {
  const { f, calls } = fakeFetch(() => ({ body: { device_code: "dc", user_code: "ABC-DEF", verification_url: "https://www.google.com/device", expires_in: 600, interval: 1 } }));
  const code = await startDevice(P, f, 1000);
  assert.deepEqual(code, { userCode: "ABC-DEF", url: "https://www.google.com/device", deviceCode: "dc", expires: 601_000, interval: 3 });
  const form = new URLSearchParams(calls[0].body);
  assert.equal(form.get("client_id"), P.clientId);
  assert.equal(form.get("scope"), "https://www.googleapis.com/auth/youtube.readonly");
});

test("startDevice throws when Google gives no code", async () => {
  const { f } = fakeFetch(() => ({ status: 401, body: { error: "invalid_client" } }));
  await assert.rejects(startDevice(P, f), /invalid_client/);
});

test("checkDevice maps Google's answers", async () => {
  const code = { userCode: "X", url: "u", deviceCode: "dc", expires: 10_000, interval: 5 };
  const with_ = (body: unknown) => checkDevice(P, code, fakeFetch(() => ({ status: 428, body })).f, 1000);
  assert.equal((await with_({ error: "authorization_pending" })).state, "wait");
  assert.equal((await with_({ error: "slow_down" })).state, "slower");
  assert.equal((await with_({ error: "access_denied" })).state, "denied");
  assert.equal((await with_({ error: "invalid_request" })).state, "denied", "a request Google will never take stops the wait");
  assert.equal((await checkDevice(P, code, fakeFetch(() => ({ status: 503, body: {} })).f, 1000)).state, "wait");
  assert.equal((await checkDevice(P, code, fakeFetch(() => ({})).f, 20_000)).state, "expired");
  const done = await checkDevice(P, code, fakeFetch(() => ({ body: { access_token: "a", refresh_token: "r", expires_in: 3600 } })).f, 1000);
  assert.deepEqual(done, { state: "done", tokens: { access: "a", refresh: "r", exp: 3_601_000, kind: "official", clientId: P.clientId, clientSecret: "s1" } });
});

test("waitForDevice backs off on slow_down and returns the tokens", async () => {
  let n = 0;
  const { f } = fakeFetch(() => (++n < 3 ? { body: { error: n === 1 ? "slow_down" : "authorization_pending" } } : { body: { access_token: "a", expires_in: 60 } }));
  const slept: number[] = [];
  const t = await waitForDevice(P, { userCode: "X", url: "u", deviceCode: "dc", expires: Infinity, interval: 5 }, { fetch: f, sleep: async (ms) => void slept.push(ms), now: () => 0 });
  assert.equal(t?.access, "a");
  assert.deepEqual(slept, [5000, 10_000, 10_000]);
});

test("the device code goes in the one field its grant names", async () => {
  const sent = async (p: ReturnType<typeof tvProfile>) => {
    const { f, calls } = fakeFetch(() => ({ body: { error: "authorization_pending" } }));
    await checkDevice(p, { userCode: "X", url: "u", deviceCode: "dc", expires: Infinity, interval: 5 }, f, 0);
    return [...new URLSearchParams(calls[0].body).keys()].filter((k) => k === "code" || k === "device_code");
  };
  assert.deepEqual(await sent(P), ["device_code"]);
  assert.deepEqual(await sent(tvProfile("x.apps.googleusercontent.com", "y")), ["code"]);
});

test("the TV profile signs in at youtube.com with its own grant", () => {
  const p = tvProfile("x.apps.googleusercontent.com", "y");
  assert.match(p.deviceUrl, /^https:\/\/www\.youtube\.com\/o\/oauth2\//);
  assert.equal(p.kind, "tv");
});

test("the TV client is read from the page and its script", () => {
  assert.equal(baseScriptUrl('<script id="base-js" src="/s/_/kabuki/base.js" nonce="n"></script>'), "https://www.youtube.com/s/_/kabuki/base.js");
  assert.equal(baseScriptUrl('<script src="//www.example.com/base.js" id="base-js"></script>'), "https://www.example.com/base.js");
  assert.equal(baseScriptUrl("<html></html>"), null);
  const js = 'var a={x:1,clientId:"861-abc.apps.googleusercontent.com",zz:"SeCrEt_1",y:2}';
  assert.deepEqual(tvClientFromScript(js), { clientId: "861-abc.apps.googleusercontent.com", clientSecret: "SeCrEt_1" });
  assert.equal(tvClientFromScript("nothing here"), null);
});

test("createAuth hands out the token, renews it once when due, and signs out on a refused refresh", async () => {
  const kv = memKv();
  let t = 0;
  let refreshes = 0;
  const { f } = fakeFetch(() => (refreshes++ === 0 ? { body: { access_token: "a2", expires_in: 3600 } } : { status: 400, body: { error: "invalid_grant" } }));
  const auth = createAuth({ kv, fetch: f, now: () => t });
  assert.equal(await auth.token(), null);
  auth.save({ access: "a1", refresh: "r", exp: 3_600_000, kind: "official", clientId: P.clientId, clientSecret: "s1" });
  assert.equal(auth.signedIn(), "official");
  assert.equal(await auth.token(), "a1");
  t = 3_590_000;
  const [x, y] = await Promise.all([auth.token(), auth.token()]);
  assert.deepEqual([x, y], ["a2", "a2"]);
  assert.equal(refreshes, 1);
  assert.equal(kv.get<{ refresh: string }>(TOKENS_KEY)?.refresh, "r", "the refresh token is kept when Google sends none");
  t = 10_000_000;
  assert.equal(await auth.token(), null);
  assert.equal(auth.signedIn(), null);
});

// Data API

const item = (id: string, title: string, at: string, channel = "Chan") => ({
  snippet: { title, videoOwnerChannelTitle: channel, publishedAt: at, resourceId: { videoId: id }, thumbnails: { high: { url: `https://i.ytimg.com/vi/${id}/hq.jpg` } } },
});

test("uploadsOf turns a channel id into its uploads playlist", () => {
  assert.equal(uploadsOf("UCabcdefghijklmnopqrstuv"), "UUabcdefghijklmnopqrstuv");
  assert.equal(uploadsOf("nope"), null);
});

test("subscriptionUploads merges channels newest first and drops private videos", async () => {
  const paths: string[] = [];
  const get = async (p: string) => {
    paths.push(p);
    if (p.startsWith("/subscriptions")) {
      return { items: [{ snippet: { resourceId: { channelId: "UCaaaaaaaaaaaaaaaaaaaaaa" } } }, { snippet: { resourceId: { channelId: "UCbbbbbbbbbbbbbbbbbbbbbb" } } }] };
    }
    if (p.includes("UUaaaa")) return { items: [item("a1", "A one", "2026-12-01T00:00:00Z"), item("a0", "Private video", "2026-12-05T00:00:00Z")] };
    return { items: [item("b1", "B one", "2026-12-03T00:00:00Z"), item("b0", "B zero", "2026-11-01T00:00:00Z")] };
  };
  const v = await subscriptionUploads(get, { count: 3 });
  assert.deepEqual(v.map((x) => x.id), ["b1", "a1", "b0"]);
  assert.equal(paths.length, 3);
});

test("parseVideoItems reads videos.list items", () => {
  const v = parseVideoItems({ items: [{ id: "v1", snippet: { title: "T", channelTitle: "C", thumbnails: { default: { url: "https://i.ytimg.com/d.jpg" } } } }, { id: "v2", snippet: {} }] });
  assert.deepEqual(v, [{ id: "v1", title: "T", channel: "C", thumb: "https://i.ytimg.com/d.jpg" }]);
});

test("officialFeed keeps the row that worked, and throws when both fail", async () => {
  const liked = { items: [{ id: "l1", snippet: { title: "L", channelTitle: "C", thumbnails: { high: { url: "https://i.ytimg.com/l.jpg" } } } }] };
  const feed = await officialFeed(async (p) => {
    if (p.startsWith("/videos")) return liked;
    throw new Error("403");
  });
  assert.deepEqual(feed.rows.map((r) => r.label), ["Liked"]);
  await assert.rejects(officialFeed(async () => Promise.reject(new Error("401"))));
});

// InnerTube

const tile = (id: string, title: string, channel: string, type = "TILE_CONTENT_TYPE_VIDEO") => ({
  tileRenderer: {
    contentType: type,
    contentId: id,
    header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url: `//i.ytimg.com/vi/${id}/default.jpg`, width: 120 }, { url: `https://i.ytimg.com/vi/${id}/hq720.jpg`, width: 1280 }] } } },
    metadata: { tileMetadataRenderer: { title: { simpleText: title }, lines: [{ lineRenderer: { items: [{ lineItemRenderer: { text: { runs: [{ text: channel }] } } }] } }] } },
    onSelectCommand: { watchEndpoint: { videoId: id } },
  },
});

const shelf = (title: string, items: unknown[]) => ({
  shelfRenderer: { headerRenderer: { shelfHeaderRenderer: { title: { runs: [{ text: title }] } } }, content: { horizontalListRenderer: { items } } },
});

const homeReply = {
  contents: {
    tvBrowseRenderer: {
      content: {
        tvSurfaceContentRenderer: {
          content: {
            sectionListRenderer: {
              contents: [
                shelf("", [tile("aaaaaaaaaa1", "First", "One"), tile("aaaaaaaaaa1", "First again", "One"), tile("chan", "A channel", "", "TILE_CONTENT_TYPE_CHANNEL")]),
                shelf("Music", [tile("bbbbbbbbbb1", "Song", "Band")]),
                // The TV's header in 2026-12: the name sits in an avatar lockup.
                {
                  shelfRenderer: {
                    headerRenderer: { shelfHeaderRenderer: { avatarLockup: { avatarLockupRenderer: { title: { runs: [{ text: "Top news" }] } } } } },
                    content: { horizontalListRenderer: { items: [tile("ddddddddd11", "News", "Desk")] } },
                  },
                },
                shelf("Empty", []),
              ],
            },
          },
        },
      },
    },
  },
};

test("parseBrowse makes a row per shelf, skips non-videos and repeats", () => {
  const rows = parseBrowse(homeReply);
  assert.deepEqual(
    rows.map((r) => [r.label, r.videos.map((v) => v.id)]),
    [
      ["Recommended", ["aaaaaaaaaa1"]],
      ["Music", ["bbbbbbbbbb1"]],
      ["Top news", ["ddddddddd11"]],
    ],
  );
  assert.deepEqual(rows[0].videos[0], { id: "aaaaaaaaaa1", title: "First", channel: "One", thumb: "https://i.ytimg.com/vi/aaaaaaaaaa1/hq720.jpg" });
});

test("parseBrowse reads tiles outside shelves as one row, and nothing as none", () => {
  assert.deepEqual(parseBrowse({ grid: { items: [tile("ccccccccc11", "C", "Ch")] } }, "Watched")[0].label, "Watched");
  assert.deepEqual(parseBrowse({ unknown: true }), []);
});

test("homeFeed puts Watch again second and throws on an empty home", async () => {
  const history = { x: { items: [tile("hhhhhhhhhh1", "Seen", "Ch")] } };
  const { f, calls } = fakeFetch((c) => ({ body: c.body.includes("FEhistory") ? history : homeReply }));
  const feed = await homeFeed("tok", { fetch: f });
  assert.deepEqual(feed.rows.map((r) => r.label), ["Recommended", "Watch again", "Music", "Top news"]);
  assert.match(calls[0].url, /\/youtubei\/v1\/browse/);
  assert.equal(JSON.parse(calls[0].body).context.client.clientName, "TVHTML5");
  const empty = fakeFetch(() => ({ body: {} }));
  await assert.rejects(homeFeed("tok", { fetch: empty.f }), /no videos/);
  const refused = fakeFetch(() => ({ status: 401, body: {} }));
  await assert.rejects(homeFeed("tok", { fetch: refused.f }), /401/);
});
