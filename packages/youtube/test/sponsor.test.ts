import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createSponsors, parseSegments, skipFrom } from "../src/index.ts";

const ID = "video000001";
const seg = (start: number, end: number, o: Record<string, unknown> = {}) => ({ segment: [start, end], category: "sponsor", actionType: "skip", videoDuration: 600, votes: 1, ...o });
const answer = (...segments: unknown[]) => [{ videoID: "video000099", segments: [seg(0, 500)] }, { videoID: ID, segments }];

test("the segments of this video alone, in order, those that touch as one", () => {
  assert.deepEqual(parseSegments(answer(seg(300, 330), seg(10, 40), seg(35, 60, { category: "selfpromo" }), seg(60, 62)), ID, 600), [{ start: 10, end: 62, kind: "sponsor" }, { start: 300, end: 330, kind: "sponsor" }]);
});

test("nothing is skipped on a doubt", () => {
  const odd = [seg(10, 40, { videoDuration: 700 }), seg(10, 10.4), seg(40, 10), seg(-5, 10), seg(10, 40, { category: "intro" }), seg(10, 40, { actionType: "mute" }), seg(610, 640, { videoDuration: 0 }), { segment: "x" }, null];
  assert.deepEqual(parseSegments(answer(...odd), ID, 600), []);
  assert.deepEqual(parseSegments(answer(seg(590, 640, { videoDuration: 0 })), ID, 600), [{ start: 590, end: 600, kind: "sponsor" }], "never past the end");
  for (const v of [null, {}, "x", [], [null], [{ videoID: ID }]]) assert.deepEqual(parseSegments(v, ID), []);
});

function service(reply: () => Response | Promise<Response>) {
  const asked: string[] = [];
  const state = { now: 0 };
  return { asked, state, s: createSponsors({ fetch: (async (u: string) => (asked.push(u), reply())) as typeof fetch, now: () => state.now }) };
}

test("the service learns only how the video's hash starts", async () => {
  const { asked, state, s } = service(() => Response.json(answer(seg(10, 40))));
  assert.equal((await s.find(ID, 600)).length, 1);
  const url = new URL(asked[0]);
  assert.equal(url.pathname, `/api/skipSegments/${createHash("sha256").update(ID).digest("hex").slice(0, 4)}`);
  assert.ok(!asked[0].includes(ID));
  assert.deepEqual(JSON.parse(url.searchParams.get("categories")!), ["sponsor", "selfpromo", "interaction"]);
  await s.find(ID, 600);
  assert.equal(asked.length, 1, "opened again, it is not asked again");
  state.now += 3_600_001;
  await s.find(ID, 600);
  assert.equal(asked.length, 2);
});

test("a service that is down, or a TV that cannot hash, lets the video play through", async () => {
  for (const reply of [() => new Response("", { status: 500 }), () => new Response("<html>"), () => Promise.reject(new TypeError("offline"))]) assert.deepEqual(await service(reply).s.find(ID), []);
  assert.deepEqual(await createSponsors({ hash: () => Promise.reject(new TypeError("no subtle")) }).find(ID), []);
  const none = service(() => new Response("Not Found", { status: 404 }));
  await none.s.find(ID);
  await none.s.find(ID);
  assert.equal(none.asked.length, 1, "nobody marked it: that is an answer");
  assert.deepEqual(await none.s.find("../x"), []);
});

test("a segment is skipped once: going back into it plays it", () => {
  const list = parseSegments(answer(seg(10, 40)), ID, 600);
  assert.deepEqual([9.9, 10, 39, 39.8, 40].map((p) => skipFrom(list, p, new Set())?.end), [undefined, 40, 40, undefined, undefined]);
  assert.equal(skipFrom(list, 20, new Set(list)), null);
});
