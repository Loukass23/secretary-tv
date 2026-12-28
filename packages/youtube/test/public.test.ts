import { test } from "node:test";
import assert from "node:assert/strict";
import { channelPage, channelsOf, moreOfChannel, readLink, relatedVideos, resolveLink, searchChannels, searchVideos, secondsOf, videoById, videosOf, YoutubeError } from "../src/index.ts";

// Answers in the shape YouTube gives them (2026-12-24), with made-up videos.
const UC = "UCaaaaaaaaaaaaaaaaaaaaaa";
const UC2 = "UCbbbbbbbbbbbbbbbbbbbbbb";
const vid = (n: number) => `video${String(n).padStart(6, "0")}`;
const runs = (text: string) => ({ runs: [{ text }] });
const browse = (browseId: string) => ({ browseEndpoint: { browseId, canonicalBaseUrl: "/@made-up" } });
const thumbs = (id: string) => ({ thumbnails: [{ url: `https://i.ytimg.com/vi/${id}/default.jpg`, width: 120 }, { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, width: 320 }] });
const more = (token: string) => ({ continuationItemRenderer: { trigger: "CONTINUATION_TRIGGER_ON_ITEM_SHOWN", continuationEndpoint: { continuationCommand: { token } } } });

const phone = (n: number, { style = "DEFAULT", by = true, length = "16:13" } = {}) => ({
  videoWithContextRenderer: {
    videoId: vid(n),
    headline: runs(`Film ${n}`),
    thumbnail: thumbs(vid(n)),
    ...(by && { shortBylineText: { runs: [{ text: "The Harbour", navigationEndpoint: browse(UC) }] } }),
    ...(style !== "LIVE" && { lengthText: runs(length) }),
    shortViewCountText: runs("748 k vues"),
    publishedTimeText: runs("il y a 2 ans"),
    thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { text: runs(length), style } }],
  },
});
const desktop = (n: number, { by = true, live = false, type = "VIDEO" } = {}) => ({
  lockupViewModel: {
    contentId: vid(n),
    contentType: `LOCKUP_CONTENT_TYPE_${type}`,
    contentImage: { thumbnailViewModel: { image: { sources: thumbs(vid(n)).thumbnails }, overlays: [{ thumbnailOverlayBadgeViewModel: { thumbnailBadges: [{ thumbnailBadgeViewModel: { text: live ? "EN DIRECT" : "4:10", badgeStyle: live ? "THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE" : "THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT" } }] } }] } },
    metadata: {
      lockupMetadataViewModel: {
        title: { content: `Film ${n}` },
        metadata: {
          contentMetadataViewModel: {
            metadataRows: [...(by ? [{ metadataParts: [{ text: { content: "The Harbour", commandRuns: [{ onTap: { innertubeCommand: browse(UC) } }] } }] }] : []), { metadataParts: [{ text: { content: "12 k vues" } }, { text: { content: "il y a 3 jours" } }] }],
          },
        },
      },
    },
  },
});

function fake(answer: (path: string, body: Record<string, any>) => { status?: number; body?: unknown } | Promise<never>) {
  const calls: { path: string; body: Record<string, any> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const call = { path: new URL(url).pathname.replace("/youtubei/v1/", ""), body: JSON.parse(String(init.body)) };
    calls.push(call);
    const a = await answer(call.path, call.body);
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 });
  }) as typeof fetch;
  return { fetch: f, calls };
}

test("a video in full, and only what is known of it", () => {
  assert.deepEqual(videosOf({ a: [phone(1)] }), [
    { id: vid(1), title: "Film 1", channel: "The Harbour", thumb: `https://i.ytimg.com/vi/${vid(1)}/mqdefault.jpg`, channelId: UC, seconds: 973, views: "748 k vues", when: "il y a 2 ans" },
  ]);
  const live = videosOf([phone(2, { style: "LIVE" })])[0];
  assert.deepEqual([live.live, "seconds" in live], [true, false]);
  assert.deepEqual(["5:14", "1:21:39", "0:07", "LIVE", "", "1:2"].map(secondsOf), [314, 4899, 7, undefined, undefined, undefined]);
});

test("the desktop site's items read the same, in case YouTube moves the phone's to them", () => {
  assert.deepEqual(videosOf([desktop(1), desktop(2, { by: false }), desktop(3, { live: true }), desktop(4, { type: "PLAYLIST" })]).map((v) => [v.id, v.channel, v.channelId, v.seconds, v.live, v.views, v.when]), [
    [vid(1), "The Harbour", UC, 250, undefined, "12 k vues", "il y a 3 jours"],
    [vid(2), "", undefined, 250, undefined, "12 k vues", "il y a 3 jours"],
    [vid(3), "The Harbour", UC, undefined, true, "12 k vues", "il y a 3 jours"],
  ]);
});

test("Shorts, repeats and broken items are left out", () => {
  const odd = [{ videoWithContextRenderer: { videoId: "x", headline: runs("Bad id") } }, { videoWithContextRenderer: { videoId: vid(9) } }, { videoWithContextRenderer: {} }];
  assert.deepEqual(videosOf([phone(1), phone(1), phone(2, { style: "SHORTS" }), ...odd, phone(3)]).map((v) => v.id), [vid(1), vid(3)]);
  for (const nothing of [null, "", 3, [], {}]) assert.deepEqual([videosOf(nothing), channelsOf(nothing)], [[], []]);
});

test("search: videos only, in the viewer's language, page after page", async () => {
  const f = fake((_, b) => ({ body: b.continuation ? { items: [phone(3)] } : { items: [phone(1), phone(2), more("T1")], panel: more("other") } }));
  const p = await searchVideos("bûche", { fetch: f.fetch, hl: "fr", gl: "FR" });
  assert.deepEqual([p.items.length, p.more], [2, "T1"]);
  assert.deepEqual(f.calls[0].body, { context: { client: { clientName: "MWEB", clientVersion: f.calls[0].body.context.client.clientVersion, hl: "fr", gl: "FR" } }, query: "bûche", params: "EgIQAQ==" });
  const next = await searchVideos("bûche", { fetch: f.fetch }, p.more);
  assert.deepEqual([next.items.map((v) => v.id), next.more, f.calls[1].body.continuation, "query" in f.calls[1].body], [[vid(3)], undefined, "T1", false]);
});

test("a page with nothing on it is the last one, whatever it offers", async () => {
  const f = fake(() => ({ body: { items: [more("T9")] } }));
  assert.deepEqual(await searchVideos("x", { fetch: f.fetch }), { items: [] });
});

test("search: channels, with the @name and the subscribers wherever they are", async () => {
  const c = (id: string, a: string, b: string) => ({ compactChannelRenderer: { channelId: id, title: runs("The Harbour"), thumbnail: { thumbnails: [{ url: "//yt3.ggpht.com/x=s88-c-k", width: 88 }, { url: "//yt3.ggpht.com/x=s900-c-k", width: 900 }] }, subscriberCountText: runs(a), videoCountText: runs(b) } });
  const f = fake(() => ({ body: [c(UC, "@harbour", "23,1 M d'abonnés"), c(UC2, "12 abonnés", "@other"), c("nope", "", "")] }));
  const { items } = await searchChannels("harbour", { fetch: f.fetch });
  assert.deepEqual(items, [
    { id: UC, name: "The Harbour", handle: "@harbour", avatar: "https://yt3.ggpht.com/x=s176-c-k", subscribers: "23,1 M d'abonnés" },
    { id: UC2, name: "The Harbour", handle: "@other", avatar: "https://yt3.ggpht.com/x=s176-c-k", subscribers: "12 abonnés" },
  ]);
});

const channelBody = {
  header: { pageHeaderViewModel: { metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: "@harbour" } }] }, { metadataParts: [{ text: { content: "1 k abonnés" } }, { text: { content: "40 vidéos" } }] }] } } } },
  tab: [phone(1, { by: false }), phone(2, { by: false }), more("C1")],
  metadata: { channelMetadataRenderer: { title: "The Harbour", externalId: UC, avatar: { thumbnails: [{ url: "https://yt3.googleusercontent.com/x=s900-c", width: 900 }] }, vanityChannelUrl: "http://www.youtube.com/@harbour" } },
};

test("a channel's page: who it is, and its videos with its name on them", async () => {
  const f = fake((_, b) => ({ body: b.continuation ? [phone(3, { by: false })] : channelBody }));
  const p = await channelPage(UC, { fetch: f.fetch });
  assert.deepEqual(p.channel, { id: UC, name: "The Harbour", handle: "@harbour", avatar: "https://yt3.googleusercontent.com/x=s176-c", subscribers: "1 k abonnés" });
  assert.deepEqual(p.items.map((v) => [v.id, v.channel, v.channelId]), [[vid(1), "The Harbour", UC], [vid(2), "The Harbour", UC]]);
  const next = await moreOfChannel(p.channel, p.more!, { fetch: f.fetch });
  assert.deepEqual(next.items.map((v) => [v.id, v.channelId]), [[vid(3), UC]]);
});

test("a channel that is gone says so, and an odd id is never asked for", async () => {
  const f = fake(() => ({ body: { alerts: [] } }));
  await assert.rejects(channelPage(UC, { fetch: f.fetch }), (e: YoutubeError) => e.status === 404);
  await assert.rejects(channelPage("FEhistory", { fetch: f.fetch }), YoutubeError);
  assert.equal(f.calls.length, 1);
});

test("the videos beside a video, without itself", async () => {
  const f = fake(() => ({ body: [phone(1), phone(2)] }));
  assert.deepEqual((await relatedVideos(vid(1), { fetch: f.fetch })).items.map((v) => v.id), [vid(2)]);
  assert.deepEqual(await relatedVideos("../x", { fetch: f.fetch }), { items: [] });
  assert.equal(f.calls.length, 1);
});

test("links: channels and videos are read, the rest of the web is not", () => {
  assert.deepEqual(
    [UC, ` https://www.youtube.com/channel/${UC}/videos `, `m.youtube.com/channel/${UC}?x=1`, `https://youtu.be/${vid(1)}?t=3`, `https://www.youtube.com/watch?app=x&v=${vid(1)}`, `youtube.com/shorts/${vid(1)}`].map(readLink),
    [{ channelId: UC }, { channelId: UC }, { channelId: UC }, { videoId: vid(1) }, { videoId: vid(1) }, { videoId: vid(1) }],
  );
  assert.deepEqual(["@harbour", "https://youtube.com/@harbour/videos", "youtube.com/c/Harbour", "https://www.youtube.com/user/harbour"].map(readLink), ["@harbour", "@harbour", "c/Harbour", "user/harbour"].map((p) => ({ ask: `https://www.youtube.com/${p}` })));
  for (const s of ["", "harbour", "@", "@a/b", `https://example.com/channel/${UC}`, `https://youtube.com.example.com/@x`, "https://www.youtube.com/channel/UCshort", "https://www.youtube.com/feed/history", "javascript:alert(1)", "https://user@example.com/@x"]) assert.equal(readLink(s), null, s);
});

test("an @name is looked up; one nobody has is none, and a failure is told", async () => {
  const ok = fake(() => ({ body: { endpoint: browse(UC) } }));
  assert.deepEqual(await resolveLink("@harbour", { fetch: ok.fetch }), { channelId: UC });
  assert.deepEqual([ok.calls[0].path, ok.calls[0].body.url], ["navigation/resolve_url", "https://www.youtube.com/@harbour"]);
  assert.deepEqual(await resolveLink(UC, { fetch: ok.fetch }), { channelId: UC });
  assert.equal(ok.calls.length, 1, "an id needs nobody");
  assert.equal(await resolveLink("@nobody", { fetch: fake(() => ({ status: 404 })).fetch }), null);
  await assert.rejects(resolveLink("@harbour", { fetch: fake(() => ({ status: 429 })).fetch }), (e: YoutubeError) => e.status === 429);
});

test("no connection is a YoutubeError; the caller's own stop is not", async () => {
  const down = fake(() => Promise.reject(new TypeError("offline")));
  await assert.rejects(searchVideos("x", { fetch: down.fetch }), (e: YoutubeError) => e instanceof YoutubeError && e.status === 0);
  const stop = new AbortController();
  const hang = ((_: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(new DOMException("stopped", "AbortError"))))) as unknown as typeof fetch;
  const asked = searchVideos("x", { fetch: hang, signal: stop.signal });
  stop.abort();
  await assert.rejects(asked, (e: Error) => e.name === "AbortError");
});

test("a video of a link has its title and channel, and one that is gone is none", async () => {
  const asked: string[] = [];
  const says = (status: number, body: unknown = {}) => (async (url: string) => (asked.push(url), new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;
  const id = "abcdefghij1";
  assert.deepEqual(await videoById(id, { fetch: says(200, { title: "Low tide", author_name: "Example" }) }), { id, title: "Low tide", channel: "Example", thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` });
  assert.ok(asked[0].startsWith("https://www.youtube.com/oembed?") && asked[0].endsWith(encodeURIComponent(`v=${id}`)));
  for (const status of [400, 401, 404]) assert.equal(await videoById(id, { fetch: says(status) }), null);
  assert.equal(await videoById("../x", { fetch: says(200) }), null);
  await assert.rejects(videoById(id, { fetch: says(503) }), YoutubeError);
  await assert.rejects(videoById(id, { fetch: (() => Promise.reject(new TypeError("offline"))) as unknown as typeof fetch }), YoutubeError);
});
