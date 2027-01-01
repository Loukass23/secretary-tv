import { test } from "node:test";
import assert from "node:assert/strict";
import type { ProviderStatus } from "@secretary/plugins";
import { decide, type DecideInput, plannedIndex, waitMs } from "../src/lib/autoplay.ts";
import { partyRules } from "../src/lib/party.ts";
import { DEFAULT_PICTURE, keptForLast } from "../src/lib/picture.ts";
import { pickIndex, type Rules } from "../src/lib/rules.ts";
import { matchPref, prefOf } from "../src/lib/sourcepref.ts";
import type { Stream } from "../src/lib/streams.ts";

const s = (name: string): Stream => ({ name, title: `Film.${name}.mkv`, url: `https://x.example/${name}` });
const st = (id: string, state: ProviderStatus["state"]): ProviderStatus => ({ repo: "r", id, name: id, state, count: 0, ms: 0 });
const base: DecideInput = { candidates: [], status: [], done: false, elapsedMs: 0, waitMs: 5000 };

test("the pick: the first of the best resolution; AV1 only when nothing else", () => {
  assert.equal(pickIndex([s("1080p"), s("720p"), s("2160p"), s("2160p.HDR")]), 2);
  assert.equal(pickIndex([s("2160p.AV1"), s("1080p")]), 1);
  assert.equal(pickIndex([s("2160p.AV1")]), 0);
  assert.equal(pickIndex([]), -1);
});

test("decide: one case per rule, in order", () => {
  const cases: [string, Partial<DecideInput>, string][] = [
    ["nothing yet waits", {}, "wait"],
    ["nothing at the end gives up", { done: true }, "none"],
    ["a finished search plays its best", { candidates: [s("1080p"), s("2160p")], done: true }, "go 1"],
    [
      "a finished search plays the remembered source, ranked first or not",
      { candidates: [s("1080p"), s("2160p")], done: true, remembered: { url: "https://x.example/1080p" } },
      "go 0",
    ],
    ["and its best when the remembered one is not there", { candidates: [s("1080p"), s("2160p")], done: true, remembered: { url: "" } }, "go 1"],
    ["the remembered source plays when found", { candidates: [s("1080p"), s("720p")], remembered: { url: "https://x.example/720p" } }, "go 1"],
    [
      "its provider still searching is waited for",
      { candidates: [s("2160p")], status: [st("p", "searching")], remembered: { url: "https://x.example/other", provider: "p" } },
      "wait",
    ],
    [
      "but not past the wait",
      { candidates: [s("1080p")], status: [st("p", "searching")], remembered: { url: "u", provider: "p" }, elapsedMs: 5000 },
      "go 0",
    ],
    [
      "another release from its provider does not stand in for it while that one still searches",
      { candidates: [s("1080p")], status: [st("p", "searching")], remembered: { url: "https://x.example/1080p", provider: "p", other: true }, elapsedMs: 800 },
      "wait",
    ],
    [
      "it does once the provider has answered",
      { candidates: [s("2160p"), s("1080p")], status: [st("p", "ok"), st("q", "searching")], remembered: { url: "https://x.example/1080p", provider: "p", other: true }, elapsedMs: 800 },
      "go 1",
    ],
    [
      "or once the wait is over",
      { candidates: [s("2160p"), s("1080p")], status: [st("p", "searching")], remembered: { url: "https://x.example/1080p", provider: "p", other: true }, elapsedMs: 5000 },
      "go 1",
    ],
    [
      "the very release starts at once, its provider still searching or not",
      { candidates: [s("2160p"), s("1080p")], status: [st("p", "searching")], remembered: { url: "https://x.example/1080p", provider: "p", other: false }, elapsedMs: 800 },
      "go 1",
    ],
    ["the wait run out plays the best so far", { candidates: [s("720p"), s("1080p")], elapsedMs: 5200 }, "go 1"],
    ["a 4K source starts early", { candidates: [s("1080p"), s("2160p")], elapsedMs: 300 }, "go 1"],
    ["below 4K waits inside the wait", { candidates: [s("1080p")], elapsedMs: 300 }, "wait"],
    ["Instantly goes with anything", { candidates: [s("720p")], waitMs: waitMs("instant") }, "go 0"],
    ["every provider waits for the end, 4K or not", { candidates: [s("2160p")], elapsedMs: 60_000, waitMs: waitMs("all") }, "wait"],
  ];
  for (const [name, input, want] of cases) {
    const d = decide({ ...base, ...input });
    const got = "go" in d ? `go ${d.go}` : "wait" in d ? "wait" : "none";
    assert.equal(got, want, name);
  }
});

test("the pick and decide leave out sources that failed recently, unless every one has", () => {
  const list = [s("2160p"), s("1080p"), s("2160p.HDR")];
  const deadFirst = (x: Stream) => x === list[0];
  assert.equal(pickIndex(list, { isDead: deadFirst }), 2);
  assert.equal(pickIndex(list, { isDead: () => true }), 0);
  const d = decide({ ...base, candidates: list, done: true, rules: { isDead: deadFirst } });
  assert.deepEqual("go" in d && d.go, 2);
  // A recent failure is no reason to start early.
  assert.ok("wait" in decide({ ...base, candidates: [s("2160p")], elapsedMs: 300, rules: { isDead: () => true } }));
});

test("the remembered source stays out of what Require leaves out, while the search runs and after it", () => {
  const list = [s("1080p"), s("2160p.MULTI")];
  const input = { ...base, candidates: list, remembered: { url: list[0].url }, rules: { require: /multi/i } };
  assert.deepEqual(decide({ ...input, done: true }), { go: 1, reason: "every provider answered" });
  assert.deepEqual(decide(input), { go: 1, reason: "a source at the best resolution is here" });
  assert.deepEqual(decide({ ...input, candidates: [list[0]], done: true }), { sheet: "nothing autoplay may pick" });
});

test("a party takes the remembered source only when every TV plays it, with a sound it names", () => {
  const [best, plain, uhd] = [s("1080p.WEB-DL.AAC"), s("1080p.WEB-DL"), s("2160p.WEB-DL.AAC")];
  const other = s("720p.WEB-DL.AAC");
  const list = [best, plain, uhd, other];
  for (const done of [true, false]) {
    const start = (x: Stream) => {
      const d = decide({ ...base, candidates: list, done, remembered: { url: x.url }, rules: partyRules({}) });
      return "go" in d ? list[d.go] : undefined;
    };
    assert.equal(start(other), other, "as Play would");
    assert.equal(start(plain), best, "its sound may not play on another TV");
    assert.equal(start(uhd), best);
  }
});

test("what the title page plans and prepares is what Play starts, once the search is over", () => {
  const list = [
    { ...s("2160p.HDR.WEB-DL-AAA"), provider: "p" },
    { ...s("2160p.WEB-DL-BBB"), provider: "p" },
    { ...s("1080p.MULTI.WEB-DL-CCC"), provider: "p" },
  ];
  const failed = (x: Stream) => x === list[2];
  const avoidHdr = { ...DEFAULT_PICTURE, hdr: "avoid" as const };
  const cases: [string, Stream | null, Rules, (s: Stream) => boolean, number][] = [
    ["nothing remembered", null, {}, () => false, 0],
    ["remembered, not ranked first", list[2], {}, () => false, 2],
    ["remembered, but it failed recently", list[2], { isDead: failed }, failed, 0],
    ["remembered, but outside Require", list[1], { require: /multi/i }, () => false, 2],
    ["remembered by itself, but kept for last", list[0], { hdr: "avoid" }, (x) => keptForLast(x, avoidHdr), 1],
  ];
  for (const [name, last, rules, skip, want] of cases) {
    // As ui/Detail.tsx: the closest to last time, if any, goes to both.
    const remembered = last ? list[matchPref(prefOf(last, 1), list, skip)] : undefined;
    const planned = plannedIndex(list, rules, remembered);
    const d = decide({ ...base, candidates: list, done: true, rules, remembered });
    assert.equal(planned, want, name);
    assert.equal("go" in d && d.go, planned, name);
  }
});
