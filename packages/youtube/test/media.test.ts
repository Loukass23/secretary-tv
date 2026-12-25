import { test } from "node:test";
import assert from "node:assert/strict";
import { channelFace, cleanGroup, FORGET_MS, followersOf, mergeTvMedia, NO_TV_MEDIA, noteChannel, readTvMedia, writeTvMedia } from "../src/index.ts";

const A = `UC${"a".repeat(22)}`;
const B = `UC${"b".repeat(22)}`;
const T = 1_800_000_000_000;

test("a channel's group and quiet are one mark: the last thing said of it wins, whichever TV is read first", () => {
  const x = noteChannel(NO_TV_MEDIA, A, { group: "Cooking" }, T);
  const y = noteChannel(noteChannel(NO_TV_MEDIA, A, { quiet: true }, T + 1), B, { group: "  News  " }, T);
  for (const m of [mergeTvMedia(x, y, T + 2), mergeTvMedia(y, x, T + 2)]) assert.deepEqual([m.channels.get(A), m.channels.get(B)?.group], [{ on: true, at: T + 1, group: "", quiet: true }, "News"]);
});

test("taken back it is remembered for a while, or the other TV would bring it back", () => {
  const off = noteChannel(noteChannel(NO_TV_MEDIA, A, { group: "Cooking" }, T), A, { group: "" }, T + 1);
  assert.equal(mergeTvMedia(off, noteChannel(NO_TV_MEDIA, A, { group: "Cooking" }, T), T + 2).channels.get(A)?.on, false);
  assert.equal(mergeTvMedia(off, NO_TV_MEDIA, T + 1 + FORGET_MS).channels.size, 0);
});

test("stored and read back the same, with what else the entry holds, and a stranger's object does no harm", () => {
  const t = noteChannel(noteChannel(NO_TV_MEDIA, A, { group: "Cooking", quiet: true }, T), B, { quiet: false }, T);
  const kept = writeTvMedia(t, { v: 2, music: 1 });
  assert.deepEqual([kept!.v, kept!.music], [2, 1]);
  assert.deepEqual(readTvMedia(JSON.parse(JSON.stringify(kept))), t);
  assert.equal(writeTvMedia(NO_TV_MEDIA), null);
  for (const v of [null, 3, "x", { channels: [] }, { channels: { nobody: { at: 1, quiet: true }, [A]: { quiet: true } } }]) assert.deepEqual(readTvMedia(v), NO_TV_MEDIA);
  assert.equal(cleanGroup(`  ${"long ".repeat(20)}`).length <= 30, true);
});

test("how many follow a channel, in either language", () => {
  const n = (subscribers?: string) => followersOf({ subscribers });
  assert.deepEqual([n("23,1\u00a0M\u00a0d’abonnés"), n("1.2M subscribers"), n("748 k abonnés"), n("12 345 abonnés"), n("1,234 subscribers"), n("1,1 Md d'abonnés"), n("abonnés"), n(undefined)], [23.1e6, 1.2e6, 748e3, 12345, 1234, 1.1e9, 0, 0]);
});

test("a channel's picture comes without its videos, and is asked for one that can be a channel only", async () => {
  const asked: string[] = [];
  const f = (async (_url: string, o: { body: string }) => {
    asked.push(JSON.parse(o.body).params);
    return new Response(JSON.stringify({ metadata: { channelMetadataRenderer: { title: "Example", avatar: { thumbnails: [{ url: "https://example.com/a=s900-c", width: 900 }] } } } }));
  }) as unknown as typeof fetch;
  assert.equal((await channelFace(A, { fetch: f }))?.avatar, "https://example.com/a=s176-c");
  assert.equal(await channelFace("nobody", { fetch: f }), null);
  assert.equal(asked.length, 1);
});
