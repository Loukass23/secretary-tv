import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../src/lib/autoplay.ts";
import { pickIndex, rankSources, type Rules } from "../src/lib/rules.ts";
import { forgetSpeeds, linkMbps, loadFor, noteSpeed, runtimeMin, sourceMbps, tooHeavy } from "../src/lib/speed.ts";
import type { Stream } from "../src/lib/streams.ts";
import { heavyNote, sheetRows } from "../src/ui/sheet.ts";

const data = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) } });
beforeEach(() => (data.clear(), forgetSpeeds()));

const s = (title: string, extra: Partial<Stream> = {}): Stream => ({ name: title, title, url: `https://x.example/${title}`, ...extra });
/** The 4K files of one film of 155 minutes, as a TV on Wi-Fi was offered them. */
const film = ["102.0 GB", "95 GB", "73 GB", "37.4 GB", "12.9 GB"].map((gb) => s(`Film.2160p.HDR.mkv ${gb}`));
const names = (list: readonly Stream[]) => list.map((x) => x.title.split(" ")[1]);
const wifi = loadFor(155, false, 80);

test("the connection's speed is the lowest but one of the last five sources, each counted once", () => {
  assert.equal(linkMbps(), null);
  assert.equal(loadFor(155, false), undefined);
  noteSpeed(1, 80);
  noteSpeed(1, 90);
  assert.equal(linkMbps(), 90);
  // One slow server among them changes little.
  for (const [from, mbps] of [[2, 3], [3, 100], [4, 85]]) noteSpeed(from, mbps);
  assert.equal(linkMbps(), 85);
  noteSpeed(5, 0);
  noteSpeed(5, Number.NaN);
  assert.equal(linkMbps(), 85);
  // Kept for the next start; a cable plugged in counts after four films.
  forgetSpeeds();
  assert.equal(linkMbps(), 85);
  for (const from of [1, 2, 3]) noteSpeed(from, 400);
  assert.equal(linkMbps(), 100);
  noteSpeed(4, 400);
  assert.equal(linkMbps(), 400);
});

test("speeds that differ from file to file: the largest file waits at the end, as it stalled at the middle speed", () => {
  // A Shield's, one night. The file of 88 Mb/s came at 54 to 60 and stopped every few seconds; one of 67 played through.
  const remux = (mbps: number) => s(`Film.2160p.REMUX.mkv ${mbps} Mb/s`);
  for (const [from, mbps] of [71.8, 115.3, 124.4, 107.5, 120.6].entries()) noteSpeed(10 + from, mbps);
  assert.equal(linkMbps(), 107.5);
  assert.deepEqual([88, 67].map((n) => tooHeavy(remux(n), loadFor(155, false))), [88, null]);
  for (const [from, mbps] of [99, 59.7, 97.3, 99.6].entries()) noteSpeed(20 + from, mbps);
  assert.equal(linkMbps(), 97.3);
  assert.deepEqual([88, 80, 67].map((n) => tooHeavy(remux(n), loadFor(155, false))), [88, 80, null]);
});

test("a title's length is read however it is written", () => {
  assert.deepEqual(["155 min", "2h 35min", "2 h 35", "1h", "45", "", "N/A", undefined].map(runtimeMin), [155, 155, 155, 60, 45, null, null, null]);
});

test("a source's rate: what its text says, else its size over the length", () => {
  const film155 = { minutes: 155 };
  assert.equal(sourceMbps(s("Film 2160p 88 Mb/s 95,0 Go"), film155), 88);
  assert.equal(sourceMbps(s("Film 2160p 67,5 Mbps"), {}), 67.5);
  assert.equal(Math.round(sourceMbps(film[3], film155)!), 35);
  assert.equal(sourceMbps(s("Film 2160p"), film155), null);
  assert.equal(sourceMbps(film[3], {}), null);
});

test("a size that may be a whole season's, or no single film's, says nothing", () => {
  const episode = { minutes: 45, series: true };
  assert.equal(Math.round(sourceMbps(s("Show.S01E02.2160p.mkv 20 GB"), episode)!), 64);
  assert.equal(sourceMbps(s("Show.S01.2160p 40 GB"), episode), null);
  assert.equal(sourceMbps(s("Show.S01E02.1080p.mkv 30 GB"), episode), null);
  assert.equal(sourceMbps(s("Film.Trilogy.2160p 300 GB"), { minutes: 155 }), null);
});

test("autoplay takes the files too heavy for the connection last, the lightest of them first", () => {
  assert.deepEqual(film.map((x) => tooHeavy(x, wifi) != null), [true, true, true, false, false]);
  assert.equal(pickIndex(film), 0);
  assert.deepEqual(names(rankSources(film, { load: wifi })), ["37.4", "12.9", "73", "95", "102.0"]);
  // A size limit does not bring one back, and a lighter picture that plays beats a finer one that stops.
  assert.equal(names(rankSources([film[0], s("Film.1080p.mkv 5 GB")], { load: wifi, minSizeGb: 8 }))[0], "5");
  // Fast enough, or not known: the order of before.
  for (const load of [loadFor(155, false, 400), undefined]) assert.equal(pickIndex(film, { load }), 0);
});

test("a 4K source too heavy for the connection does not start before the wait is over", () => {
  const go = (list: Stream[], rules: Rules) => "go" in decide({ candidates: list, status: [], done: false, elapsedMs: 300, waitMs: 5000, rules });
  assert.equal(go([film[0]], { load: wifi }), false);
  assert.equal(go([film[0]], {}), true);
  assert.equal(go([film[0], film[3]], { load: wifi }), true);
});

test("the sheet lists what the connection takes first, the largest on top, and says why the rest comes after", () => {
  const dead = film[4];
  const rows = sheetRows(film, { isLow: (x) => x === dead, heavy: (x) => tooHeavy(x, wifi) });
  assert.deepEqual(names(rows.flatMap((r) => (r.kind === "row" ? [r.stream] : []))), ["37.4", "73", "95", "102.0", "12.9"]);
  assert.equal(heavyNote(tooHeavy(film[1], wifi)), "Too heavy for your connection · 88 Mb/s · ");
  assert.equal(heavyNote(null), "");
});
