import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { ANDROID_SEEK_SETTLE_MS, createAndroidPlayer } from "../src/player/android.ts";
import { failureReason } from "../src/lib/failures.ts";
import type { Stream } from "../src/lib/streams.ts";
import { probeCaps, playsUhd, soundCaps } from "../src/lib/device.ts";
import { decide } from "../src/lib/autoplay.ts";
import { pickIndex, rankSources } from "../src/lib/rules.ts";
import { pressSound, soundLines } from "../src/lib/soundswitch.ts";
import type { SoundWish } from "../src/player/tracks.ts";
import type { PlayerEvents } from "../src/player/types.ts";

type Msg = Record<string, unknown> & { op?: string; token?: number };
const g = globalThis as { SecretaryAndroid?: unknown; __secretaryAndroid?: (e: unknown) => void };

/** The shell's side: what it was sent, and a way to answer. */
function shell(caps: string[] = []) {
  const sent: Msg[] = [];
  g.SecretaryAndroid = { info: () => JSON.stringify({ model: "test", sdk: 34, lowRam: true, caps }), post: (m: string) => sent.push(JSON.parse(m) as Msg) };
  const token = () => sent.filter((m) => m.op === "open").at(-1)!.token!;
  const emit = (e: string, fields: object = {}, tok = token()) => g.__secretaryAndroid!({ t: "player", token: tok, e, ...fields });
  return { sent, token, emit, ops: () => sent.map((m) => m.op) };
}
const track = (index: number, language: string, codec = "audio/eac3", on = false) => ({ index, language, codec, channels: 6, on });
const ready = { pos: 60_000, dur: 6_000_000, audio: [track(0, "en", "audio/eac3", true), track(2, "fr-ca", "audio/true-hd")] };

function make() {
  const log: string[] = [];
  const events: PlayerEvents = {
    onTime: (p) => log.push(`time ${p}`),
    onEnded: () => log.push("ended"),
    onBuffering: (b) => log.push(`buffering ${b}`),
    onPlaying: (p) => log.push(`playing ${p}`),
    onError: (m) => log.push(`error ${m}`),
  };
  return { log, player: createAndroidPlayer(events) };
}
async function playing() {
  const s = shell();
  const m = make();
  const loaded = m.player.load("https://example.com/a.mkv", 60);
  s.emit("ready", ready);
  await loaded;
  const started = m.player.start();
  s.emit("playing", { pos: 60_000 });
  await started;
  return { ...m, s };
}

test("android player: opens at the resume point, prepares without playing, then plays", async () => {
  const s = shell();
  const { player } = make();
  const loaded = player.load("https://example.com/a.mkv", 60);
  assert.deepEqual({ ...s.sent[0], token: 0 }, { m: "player", op: "open", token: 0, url: "https://example.com/a.mkv", at: 60_000, voices: 0, softer: false });
  s.emit("ready", ready);
  await loaded;
  assert.equal(player.isPlaying(), false);
  assert.equal(player.duration(), 6000);
  assert.deepEqual(player.audioTracks!().map((t) => [t.index, t.lang, t.label]), [[0, "en", "English · E-AC3 5.1"], [2, "fr", "French · TrueHD 5.1 · VFQ"]]);
  const started = player.start();
  s.emit("playing", { pos: 60_000 });
  await started;
  assert.equal(player.isPlaying(), true);
  assert.deepEqual(s.ops(), ["open", "play"]);
  player.stop();
});

test("android player: a film starts with the track wanted, and not with its own default until the picture comes", async () => {
  const audio = [track(0, "en", "audio/true-hd", true), track(1, "fr-ca"), { ...track(2, "fr"), label: "VFF" }];
  const open = async (sound: SoundWish | undefined, on: number) => {
    const s = shell();
    const { player } = make();
    const loaded = player.load("https://example.com/a.mkv", 0, sound);
    s.emit("ready", { ...ready, audio: audio.map((t) => ({ ...t, on: t.index === on })) });
    await loaded;
    const told = s.sent.map((m) => (m.op === "open" ? m.langs : m.index));
    player.stop();
    return told;
  };
  // The shell takes a French one by itself, and the page sets which before Play.
  assert.deepEqual(await open({ langs: ["fr"] }, 1), [["fr"], 2]);
  assert.deepEqual(await open({ langs: ["fr"] }, 2), [["fr"]]);
  // The one picked by hand for the title goes first.
  assert.deepEqual(await open({ langs: ["fr"], chosen: { lang: "en" } }, 0), [["en", "fr"]]);
  // No such language: the file's own default stays.
  assert.deepEqual(await open({ langs: ["ja"] }, 0), [["ja"]]);
  assert.deepEqual(await open(undefined, 0), [undefined]);
});

test("android player: Play asks for the film's own rate, unless Settings says not to", async () => {
  const { saveSettings, DEFAULT_SETTINGS } = await import("../src/lib/settings.ts");
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), key: () => null, length: 0 } });
  const asked = async () => (await playing()).s.sent.find((m) => m.op === "play")?.match;
  assert.equal(await asked(), undefined);
  saveSettings({ ...DEFAULT_SETTINGS, picture: { ...DEFAULT_SETTINGS.picture, matchFrameRate: false } });
  assert.equal(await asked(), false);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

test("android player: a film waits for the screen's rate without being taken for a dead source", async () => {
  const s = shell();
  const { player } = make();
  const loaded = player.load("https://example.com/a.mkv", 0);
  s.emit("ready", ready);
  await loaded;
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const started = player.start();
    s.emit("hold", { ms: 23_000 });
    mock.timers.tick(32_000);
    s.emit("playing", { pos: 0 });
    await started;
    assert.equal(player.isPlaying(), true);
    // Without a word from the shell, or once its time is over too, the source is given up.
    player.stop();
    const again = player.load("https://example.com/b.mkv", 0);
    s.emit("ready", ready);
    await again;
    const late = assert.rejects(player.start(), /no first frame/);
    s.emit("hold", { ms: 5_000 });
    mock.timers.tick(15_000);
    await late;
  } finally {
    mock.timers.reset();
  }
  player.stop();
});

test("android player: the screen keeps the film's rate only when another film follows", async () => {
  const a = await playing();
  a.player.stop(true);
  assert.equal(a.s.sent.at(-1)?.next, true);
  const b = await playing();
  b.player.stop();
  assert.deepEqual([b.s.sent.at(-1)?.op, b.s.sent.at(-1)?.next], ["close", undefined]);
});

test("android player: a source with no sound this output can play fails, so the next one runs", async () => {
  const s = shell();
  const { player } = make();
  const loaded = player.load("https://example.com/a.mkv", 0);
  s.emit("ready", { ...ready, audio: [] });
  await assert.rejects(loaded, /no playable audio track/);
  player.stop();
});

test("android player: errors reject before the picture and are reported after it", async () => {
  const s = shell();
  const a = make();
  const loaded = a.player.load("https://example.com/a.mkv", 0);
  s.emit("error", { message: "IO_BAD_HTTP_STATUS" });
  await assert.rejects(loaded, (e: Error) => failureReason(e.message) === "server refused");
  assert.deepEqual(a.log, []);
  a.player.stop();

  // Between prepared and OK: start() fails at once instead of waiting for a picture.
  const b = make();
  const second = b.player.load("https://example.com/b.mkv", 0);
  s.emit("ready", ready);
  await second;
  s.emit("error", { message: "DECODING_FAILED" });
  await assert.rejects(b.player.start(), (e: Error) => failureReason(e.message) === "a format this TV cannot play");
  b.player.stop();

  const c = await playing();
  c.s.emit("error", { message: "IO_NETWORK_CONNECTION_FAILED" });
  assert.equal(c.log.at(-1), "error IO_NETWORK_CONNECTION_FAILED");
  assert.equal(c.player.isPlaying(), false);
  c.player.stop();
});

test("android player: louder voices and softer loud scenes go with each source, and at once when they change", async () => {
  const kept = globalThis.localStorage;
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) } });
  try {
    const { player, s } = await playing();
    const told = () => s.sent.filter((m) => m.op === "sound").map((m) => [m.voices, m.softer]);
    for (const [id, dir] of [["voices", 1], ["voices", 1], ["softer", 1], ["voices", 1], ["voices", -1]] as const) {
      assert.equal(pressSound(id, dir), true);
      player.soundChanged!();
    }
    assert.deepEqual(told(), [[1, false], [2, false], [2, true], [0, true], [2, true]]);
    assert.equal(pressSound("3", 1), false, "a track is none of its lines");
    assert.deepEqual(soundLines().map((r) => [r.id, r.value]), [["voices", "Strong"], ["softer", "On"]]);
    void player.load("https://example.com/b.mkv", 0, { langs: ["fr"] }).catch(() => {});
    const { voices, softer, langs } = s.sent.at(-1)!;
    assert.deepEqual([voices, softer, langs], [2, true, ["fr"]], "the next film has them from its first second, in the language wanted");
    player.stop();
  } finally {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: kept });
  }
});

test("android player: rapid seeks go out as one, and late positions do not pull the shown one back", async () => {
  const { player, s, log } = await playing();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    player.seekBy(10);
    player.seekBy(10);
    s.emit("time", { pos: 60_250 });
    assert.equal(player.position(), 80);
    assert.ok(!log.includes("time 60.25"));
    mock.timers.tick(ANDROID_SEEK_SETTLE_MS);
    assert.deepEqual(s.sent.filter((m) => m.op === "seek").map((m) => m.at), [80_000]);
    s.emit("time", { pos: 80_250 });
    assert.equal(player.position(), 80.25);
  } finally {
    mock.timers.reset();
  }
  player.stop();
});

test("android player: a pause by Android itself reaches the page, the page's own does not echo", async () => {
  const { player, s, log } = await playing();
  player.toggle();
  s.emit("wanted", { on: false });
  assert.ok(!log.some((l) => l.startsWith("playing")));
  player.toggle();
  s.emit("wanted", { on: false });
  assert.equal(log.at(-1), "playing false");
  assert.equal(player.isPlaying(), false);
  player.stop();
});

test("android player: events of a closed or replaced source are ignored", async () => {
  const { player, s, log } = await playing();
  const old = s.token();
  const next = make();
  const loaded = next.player.load("https://example.com/b.mkv", 0);
  player.stop();
  const before = log.length;
  s.emit("ended", {}, old);
  assert.equal(log.length, before);
  assert.deepEqual(next.log, []);
  // The stop names its own source, so the shell leaves the new one alone.
  assert.equal(s.sent.at(-1)!.op, "close");
  assert.equal(s.sent.at(-1)!.token, old);
  s.emit("ready", ready);
  await loaded;
  next.player.stop();
});

test("4K sources rank last only where the device has no 4K", () => {
  const list = [
    { name: "2160p HEVC", title: "Film 20 GB", url: "https://example.com/4k" },
    { name: "720p", title: "Film 1 GB", url: "https://example.com/720" },
    { name: "1080p", title: "Film 4 GB", url: "https://example.com/1080" },
  ];
  const order = (uhd?: boolean) => rankSources(list, { uhd }).map((s) => s.url.split("/").at(-1));
  assert.deepEqual(order(), ["4k", "1080", "720"]);
  assert.deepEqual(order(false), ["1080", "720", "4k"]);
  assert.equal(pickIndex(list, { uhd: false }), 2);
  // With no 4K to hope for, a 1080p source starts without waiting for the rest.
  const early = { candidates: list, status: [], done: false, elapsedMs: 0, waitMs: 5000, rules: { uhd: false } };
  assert.ok("go" in decide(early));
  assert.ok("wait" in decide({ ...early, candidates: list.slice(1), rules: {} }));
});

test("a source whose sound the device cannot play ranks last, and only where the shell answers", () => {
  const list: Stream[] = [
    { name: "1080p AC3", title: "Film 4 GB", url: "https://example.com/dolby" },
    { name: "1080p", title: "Film 3 GB", url: "https://example.com/meta", meta: { verified: false, trusted: false, audio: "DTS" } },
    { name: "720p AAC", title: "Film 1 GB", url: "https://example.com/aac" },
  ];
  const order = (sound?: ReadonlySet<string>) => rankSources(list, { sound }).map((s) => s.url.split("/").at(-1));
  assert.deepEqual(order(), ["dolby", "meta", "aac"]);
  assert.deepEqual(order(new Set(["aac"])), ["aac", "dolby", "meta"]);
  assert.deepEqual(order(new Set(["aac", "ac3", "dts"])), ["dolby", "meta", "aac"]);
  // It does not start early either, as the best there can be.
  const early = { candidates: list.slice(0, 1), status: [], done: false, elapsedMs: 0, waitMs: 5000 };
  assert.ok("wait" in decide({ ...early, rules: { uhd: false, sound: new Set(["aac"]) } }));
  assert.ok("go" in decide({ ...early, rules: { uhd: false, sound: new Set(["aac", "ac3"]) } }));
  delete g.SecretaryAndroid;
  assert.equal(soundCaps(), undefined);
});

test("playsUhd: the Android shell's word, always yes on a Samsung TV", () => {
  delete g.SecretaryAndroid;
  assert.equal(playsUhd(), true);
  assert.ok(probeCaps({}).includes("4k"));
  shell(["avc", "hevc", "aac"]);
  assert.equal(playsUhd(), false);
  delete g.SecretaryAndroid;
});
