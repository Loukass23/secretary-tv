import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../src/lib/autoplay.ts";
import { partyRules } from "../src/lib/party.ts";
import { abilities, DEFAULT_PICTURE, keptForLast, pictureOf, pictureRules, type PictureSettings, type TvAbilities } from "../src/lib/picture.ts";
import { rankSources, type Rules } from "../src/lib/rules.ts";
import { parseStreamInfo, type Stream } from "../src/lib/streams.ts";
import { setOwner } from "../src/lib/owner.ts";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "../src/lib/settings.ts";
import { viewerRules } from "../src/lib/viewerrules.ts";

// Settings › Picture and sound: what each choice does to the order of sources, and that it is kept for the TV.
const data = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } } });
afterEach(() => {
  setOwner(null);
  data.clear();
});

const s = (title: string, more: Partial<Stream> = {}): Stream => ({ name: "", title, url: title, ...more });
const SAMSUNG: TvAbilities = { caps: new Set(["avc", "hevc", "hdr10", "hdr10+", "4k", "aac", "ac3", "eac3", "atmos"]), uhd: true };
const SHIELD: TvAbilities = { caps: new Set([...SAMSUNG.caps, "dv", "dts", "truehd"]), uhd: true };
const order = (list: Stream[], p: Partial<PictureSettings> = {}, tv = SAMSUNG, more: Rules = {}) => rankSources(list, { ...pictureRules({ ...DEFAULT_PICTURE, ...p }, tv), ...more }).map((x) => x.title);

test("HDR: Avoid starts a source without it when there is one, Prefer puts it first among the sharpest", () => {
  const list = [s("A.2160p"), s("B.2160p.HDR10"), s("C.1080p"), s("D.1080p.HDR"), s("E.2160p.DV.HDR10")];
  assert.deepEqual(order(list), ["A.2160p", "B.2160p.HDR10", "E.2160p.DV.HDR10", "C.1080p", "D.1080p.HDR"]);
  assert.deepEqual(order(list, { hdr: "avoid" }), ["A.2160p", "C.1080p", "B.2160p.HDR10", "E.2160p.DV.HDR10", "D.1080p.HDR"]);
  assert.deepEqual(order(list, { hdr: "prefer" }), ["B.2160p.HDR10", "E.2160p.DV.HDR10", "A.2160p", "D.1080p.HDR", "C.1080p"]);
  assert.deepEqual(order([s("B.2160p.HDR10")], { hdr: "avoid" }), ["B.2160p.HDR10"], "never hidden");
  // The viewer's language still comes first.
  const french = s("F.2160p.HDR10", { meta: { verified: false, trusted: false, langs: { audio: ["fr"], subs: [], multi: false } } });
  assert.equal(order([s("A.1080p"), french], { hdr: "avoid" }, SAMSUNG, { langs: { audio: ["fr"], subs: [] } })[0], "F.2160p.HDR10");
});

test("Dolby Vision: a source with nothing else goes last where the TV has none, and is like any other where it has", () => {
  const list = [s("A.2160p.DV"), s("B.2160p.DV.HDR10"), s("C.1080p"), s("D.720p")];
  assert.deepEqual(order(list), ["B.2160p.DV.HDR10", "C.1080p", "D.720p", "A.2160p.DV"]);
  assert.deepEqual(order(list, {}, SHIELD), ["A.2160p.DV", "B.2160p.DV.HDR10", "C.1080p", "D.720p"]);
  assert.deepEqual(order(list, { dolbyVision: "avoid" }, SHIELD), ["C.1080p", "D.720p", "A.2160p.DV", "B.2160p.DV.HDR10"]);
  const only = (title: string, meta?: Partial<Stream["meta"]>) => Boolean(parseStreamInfo(s(title, meta ? { meta: { verified: false, trusted: false, ...meta } } : {})).dvOnly);
  assert.deepEqual(["Film.DV.2160p", "Film.DoVi.HDR10+", "Film.BluRay.REMUX.DV", "Film.DV.P8", "Film.HDR10", "DVDRip"].map((t) => only(t)), [true, false, false, false, false, false]);
  assert.deepEqual([only("Film", { dv: true }), only("Film", { dv: true, hdr: "hdr10" }), only("Film.HDR", { dv: true, hdr: false })], [true, false, true]);
});

test("Highest quality: 1080p keeps 4K for last, 4K counts it whatever the device says", () => {
  const list = [s("A.2160p"), s("B.1080p"), s("C.720p")];
  const chromecast: TvAbilities = { ...SAMSUNG, uhd: false };
  assert.deepEqual(order(list, { quality: "1080p" }), ["B.1080p", "C.720p", "A.2160p"]);
  assert.deepEqual(order(list, {}, chromecast), ["B.1080p", "C.720p", "A.2160p"]);
  assert.deepEqual(order(list, { quality: "4k" }, chromecast), ["A.2160p", "B.1080p", "C.720p"]);
});

test("Sound: surround or stereo first at the same picture, a source that names neither between them", () => {
  const list = [s("A.1080p.AAC"), s("B.1080p"), s("C.1080p.DDP5.1"), s("D.2160p.AAC2.0")];
  assert.deepEqual(order(list), ["D.2160p.AAC2.0", "A.1080p.AAC", "B.1080p", "C.1080p.DDP5.1"]);
  assert.deepEqual(order(list, { sound: "surround" }), ["D.2160p.AAC2.0", "C.1080p.DDP5.1", "B.1080p", "A.1080p.AAC"]);
  assert.deepEqual(order(list, { sound: "stereo" }), ["D.2160p.AAC2.0", "A.1080p.AAC", "B.1080p", "C.1080p.DDP5.1"]);
  const heard = (title: string) => parseStreamInfo(s(title)).channels;
  assert.deepEqual(["x.AAC.5.1", "x.DD5.1", "x.TrueHD.7.1", "x.DTS", "x.AC3"].map(heard), Array(5).fill("surround"));
  assert.deepEqual(["x.AAC.2.0", "x stereo", "x Opus"].map(heard), Array(3).fill("stereo"));
  assert.deepEqual(["x.x264 5.1 GB", "x 2.0 GB", "x.H.265.1080p", "x"].map(heard), Array(4).fill(undefined));
  assert.equal(parseStreamInfo(s("x.x264 5.1 GB")).audio, undefined, "a size is no sound");
});

test("Play starts early only with a source that suits these settings", () => {
  const now = (title: string, p: Partial<PictureSettings>) => "go" in decide({ candidates: [s(title)], status: [], done: false, elapsedMs: 0, waitMs: 5000, rules: pictureRules({ ...DEFAULT_PICTURE, ...p }, SAMSUNG) });
  assert.deepEqual([now("A.2160p.HDR10", {}), now("A.2160p.HDR10", { hdr: "avoid" }), now("A.2160p", { hdr: "prefer" }), now("A.2160p.HDR10", { hdr: "prefer" })], [true, false, false, true]);
  assert.deepEqual([now("A.1080p", { quality: "1080p" }), now("A.2160p", { quality: "1080p" }), now("A.2160p.DV", {})], [true, false, false]);
});

test("a party counts Dolby Vision as shown by nobody, whatever the host's TV", () => {
  const rules = partyRules(pictureRules(DEFAULT_PICTURE, SHIELD));
  assert.deepEqual(rankSources([s("A.1080p.DV.AC3"), s("B.1080p.AC3")], rules).map((x) => x.title), ["B.1080p.AC3", "A.1080p.DV.AC3"]);
});

test("what Settings keeps for last is not taken up again from an earlier title", () => {
  const p = (more: Partial<PictureSettings>) => ({ ...DEFAULT_PICTURE, ...more });
  assert.deepEqual([{}, { hdr: "avoid" as const }, { dolbyVision: "avoid" as const }, { quality: "1080p" as const }].map((x) => keptForLast(s("A.2160p.HDR10"), p(x))), [false, true, false, true]);
  assert.equal(keptForLast(s("A.1080p.DV.HDR10"), p({ dolbyVision: "avoid" })), true);
});

test("the choices are the TV's: every profile has them, and a build from before them still reads the rest", () => {
  setOwner("u:1");
  saveSettings({ ...DEFAULT_SETTINGS, domotics: { ...DEFAULT_SETTINGS.domotics, moodBackground: false }, picture: { ...DEFAULT_PICTURE, hdr: "avoid", matchFrameRate: false } });
  setOwner("u:2");
  assert.deepEqual([loadSettings().picture.hdr, loadSettings().picture.matchFrameRate, loadSettings().domotics.moodBackground], ["avoid", false, false]);
  const device = JSON.parse(data.get("sectv:settings:device:v1")!);
  assert.equal(device.moodBackground, false, "beside the lights and the background, where they were");
  // What such a build saved has no picture in it: back to Automatic, the rest kept.
  data.set("sectv:settings:device:v1", JSON.stringify({ cinemaAutoDim: true, moodBackground: false }));
  assert.deepEqual([loadSettings().picture, loadSettings().domotics.cinemaAutoDim], [DEFAULT_PICTURE, true]);
});

test("a choice that makes no sense is Automatic, and the TV's abilities are named", () => {
  assert.deepEqual(pictureOf({ hdr: "sometimes", quality: "8k", sound: 3, matchFrameRate: "x" }), DEFAULT_PICTURE);
  assert.deepEqual(pictureOf(null), DEFAULT_PICTURE);
  assert.deepEqual(pictureOf({ voices: "loudest", softer: "yes" }), DEFAULT_PICTURE);
  assert.deepEqual(pictureOf({ voices: "strong", softer: true }), { ...DEFAULT_PICTURE, voices: "strong", softer: true });
  assert.deepEqual(abilities(SHIELD.caps).filter((x) => x.has).map((x) => x.name), ["4K", "HDR10", "HDR10+", "Dolby Vision", "Dolby Atmos", "DTS"]);
  assert.deepEqual(abilities(SAMSUNG.caps).filter((x) => !x.has).map((x) => x.name), ["Dolby Vision", "DTS"]);
});

test("the rules of who watches hold their settings, and a pattern that is none is left out", () => {
  const r = viewerRules({ maxSizeGb: 15, require: "MULTI(", prefer: "remux", audioLangs: ["fr"], subLangs: [] }, { ...DEFAULT_PICTURE, hdr: "avoid" }, { title: { name: "Dune", year: "2021" } });
  assert.deepEqual([r.maxSizeGb, r.require, r.prefer?.source, r.hdr, r.langs, r.title?.name], [15, null, "remux", "avoid", { audio: ["fr"], subs: ["fr"] }, "Dune"]);
});
