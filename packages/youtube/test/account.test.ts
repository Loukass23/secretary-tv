import { test } from "node:test";
import assert from "node:assert/strict";
import { accountChannels, endSignIn, parseAccountChannels } from "../src/index.ts";

const id = (n: number) => `UC${String(n).padStart(22, "0")}`;
/** As YouTube's TV client answers (2026-12-25), cut to what is read. */
const tile = (browseId: string, title: string, url = "//yt3.example.com/a=s240-c") => ({
  tileRenderer: { header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url, width: 240, height: 240 }] } } }, metadata: { tileMetadataRenderer: { title: { simpleText: title }, lines: [] } }, onSelectCommand: { browseEndpoint: { browseId } }, contentId: browseId },
});
const answer = (...items: unknown[]) => ({ contents: { tvBrowseRenderer: { content: { tvSecondaryNavRenderer: { sections: [{ tvSecondaryNavSectionRenderer: { tabs: [{ tabRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: [{ shelfRenderer: { content: { horizontalListRenderer: { items } } } }] } } } } } }] } }] } } } } });
const video = { tileRenderer: { metadata: { tileMetadataRenderer: { title: { simpleText: "A video" } } }, onSelectCommand: { watchEndpoint: { videoId: "video000001" } } } };

test("the channels of a Google account: each once, with its picture, and nothing that is no channel", () => {
  assert.deepEqual(parseAccountChannels(answer(tile(id(1), "One"), video, tile(id(2), "Two"), tile(id(1), "One"), tile("FEhistory", "History"), tile(id(3), ""))), [
    { id: id(1), name: "One", avatar: "https://yt3.example.com/a=s176-c" },
    { id: id(2), name: "Two", avatar: "https://yt3.example.com/a=s176-c" },
  ]);
  for (const v of [null, {}, [], "x"]) assert.deepEqual(parseAccountChannels(v), []);
});

test("they are asked for with the sign-in, which can be ended after", async () => {
  const asked: [string, string][] = [];
  const f = (async (url: string, o: { body: string; headers: Record<string, string> }) => {
    asked.push([url, `${o.headers.Authorization ?? ""} ${o.body}`]);
    return new Response(JSON.stringify(answer(tile(id(1), "One"))));
  }) as unknown as typeof fetch;
  assert.equal((await accountChannels("made-up", { fetch: f })).length, 1);
  assert.match(asked[0][1], /^Bearer made-up .*"browseId":"FEchannels"/);
  await endSignIn({ access: "a", refresh: "r" }, f);
  assert.deepEqual(asked[1], ["https://oauth2.googleapis.com/revoke", " token=r"]);
  await endSignIn({ access: "a" }, (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch);
});
