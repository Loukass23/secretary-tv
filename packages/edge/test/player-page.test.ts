import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

type Msg = Record<string, unknown>;
const SOURCE = readFileSync(new URL("../player/public/player.js", import.meta.url), "utf8");
const A = "aaaaaaaaaaa";
const B = "bbbbbbbbbbb";

/** The page in a make-believe browser, with a make-believe YouTube. `alone`: not inside another page (Android). */
function page({ alone = false, blocked = false } = {}) {
  const told: Msg[] = [];
  const calls: unknown[][] = [];
  let onMessage: (e: { source: unknown; data: unknown }) => void = () => {};
  let events: Record<string, (e?: unknown) => void> = {};
  let made: { videoId: string; playerVars: Msg } | null = null;
  const log = (name: string) => (...args: unknown[]) => void calls.push([name, ...args]);
  class Player {
    constructor(_id: string, o: { videoId: string; playerVars: Msg; events: typeof events }) {
      made = o;
      events = o.events;
    }
    getPlayerState = () => 1;
    getCurrentTime = () => 12;
    getDuration = () => 100;
    getPlaybackRate = () => 1;
    getPlaybackQuality = () => "hd1080";
    isMuted = () => false;
    playVideo = log("play");
    pauseVideo = log("pause");
    stopVideo = log("stop");
    seekTo = log("seek");
    setPlaybackRate = log("rate");
    loadVideoById = log("load");
    loadModule = log("loadModule");
    unloadModule = log("unloadModule");
    setOption = log("setOption");
    getOption = () => shows;
  }
  const parent = { postMessage: (m: Msg) => told.push(m) };
  const win: Msg = { location: { origin: "https://example.com" }, addEventListener: (_: string, f: typeof onMessage) => (onMessage = f) };
  win.window = win;
  win.parent = alone ? win : parent;
  let shows: { languageCode?: string } = {};
  const every: (() => void)[] = [];
  const scripts: string[] = [];
  const document = {
    createElement: () => ({}) as { src: string; onerror(): void },
    head: {
      appendChild: (s: { src: string; onerror(): void }) => {
        scripts.push(s.src);
        queueMicrotask(() => {
          if (blocked) return s.onerror();
          win.YT = { Player };
          (win.onYouTubeIframeAPIReady as () => void)();
        });
      },
    },
  };
  vm.runInNewContext(SOURCE, { window: win, document, setInterval: (f: () => void) => every.push(f), Math, Number, String, Promise, Error });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    told, calls, scripts, win, settle,
    made: () => made,
    ready: () => events.onReady(),
    /** YouTube's player shows subtitles in this language, "" for none. */
    shows: (lang: string) => void (shows = lang ? { languageCode: lang } : {}),
    changed: () => events.onApiChange(),
    /** Time goes by. */
    tick: () => every.forEach((f) => f()),
    turned: (state: number) => events.onStateChange({ data: state }),
    fail: (code: number) => events.onError({ data: code }),
    say: (data: unknown, source: unknown = parent) => onMessage({ source, data }),
    command: (m: Msg) => (win.secretaryCommand as (m: Msg) => void)(m),
    last: () => told.at(-1)!,
  };
}

test("player page: opens the video at its place, without YouTube's own controls or keys", async () => {
  const p = page();
  p.say({ yt: 1, op: "open", id: A, at: 61.7, token: 4, lang: "fr" });
  await p.settle();
  assert.deepEqual(p.scripts, ["https://www.youtube.com/iframe_api"]);
  const { videoId, playerVars } = p.made()!;
  assert.equal(videoId, A);
  assert.deepEqual([playerVars.start, playerVars.controls, playerVars.disablekb, playerVars.hl, playerVars.origin], [61, 0, 1, "fr", "https://example.com"]);
  p.ready();
  assert.deepEqual(p.calls, [["play"]]);
  assert.deepEqual([p.last().token, p.last().state, p.last().pos, p.last().dur, p.last().quality, p.last().error], [4, 1, 12, 100, "hd1080", 0]);
});

test("player page: obeys only the page that holds it", async () => {
  const p = page();
  p.say({ yt: 1, op: "open", id: A }, { postMessage() {} });
  p.say({ yt: 1, op: "open", id: A }, null);
  await p.settle();
  assert.deepEqual(p.scripts, []);
  // Alone in a WebView nobody holds it: messages, its own included, are not commands. The shell calls it instead.
  const alone = page({ alone: true });
  alone.say({ yt: 1, op: "open", id: A }, alone.win);
  await alone.settle();
  assert.deepEqual(alone.scripts, []);
  alone.command({ yt: 1, op: "open", id: A, token: 2 });
  await alone.settle();
  alone.ready();
  assert.equal(alone.made()!.videoId, A);
  assert.equal((alone.win.secretaryState as Msg).token, 2);
  assert.deepEqual(alone.told, []);
});

test("player page: takes nothing but a video's id", async () => {
  const p = page();
  for (const id of ["", "short", "aaaaaaaaaaaa", "../../../ab", "aaaaaaaaaa\"", 12345678901, null]) p.say({ yt: 1, op: "open", id });
  for (const m of [null, "open", { op: "open", id: A }, { yt: 1, op: "eval", id: A }]) p.say(m);
  await p.settle();
  assert.deepEqual(p.scripts, []);
  p.say({ yt: 1, op: "open", id: A, at: -5, lang: "fr\"><script>" });
  await p.settle();
  assert.deepEqual([p.made()!.playerVars.start, p.made()!.playerVars.hl], [0, "en"]);
});

test("player page: a second video asked for while the player is made plays instead of the first", async () => {
  const p = page();
  p.say({ yt: 1, op: "open", id: A, token: 1 });
  await p.settle();
  p.say({ yt: 1, op: "open", id: B, at: 30, token: 2 });
  p.ready();
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls)), [["load", { videoId: B, startSeconds: 30 }], ["rate", 1]]);
  assert.equal(p.last().token, 2);
});

test("player page: a refusal carries its number, and the next video clears it", async () => {
  const p = page();
  p.say({ yt: 1, op: "open", id: A, token: 1 });
  await p.settle();
  p.ready();
  p.fail(150);
  assert.equal(p.last().error, 150);
  p.say({ yt: 1, op: "open", id: B, token: 2 });
  assert.deepEqual([p.last().error, p.last().token], [0, 2]);
});

test("player page: says so when YouTube does not answer, and tries again when asked", async () => {
  const p = page({ blocked: true });
  p.say({ yt: 1, op: "open", id: A });
  await p.settle();
  assert.equal(p.last().error, -1);
  p.say({ yt: 1, op: "open", id: A });
  await p.settle();
  assert.equal(p.scripts.length, 2);
});

test("player page: play, pause, seek, speed and stop", async () => {
  const p = page();
  // Before there is a player they are nothing, not a crash.
  p.say({ yt: 1, op: "pause" });
  p.say({ yt: 1, op: "open", id: A });
  await p.settle();
  p.ready();
  p.calls.length = 0;
  for (const m of [{ op: "pause" }, { op: "play" }, { op: "seek", to: 40 }, { op: "seek", to: -3 }, { op: "rate", rate: 1.5 }, { op: "stop" }]) p.say({ yt: 1, ...m });
  assert.deepEqual(p.calls, [["pause"], ["play"], ["seek", 40, true], ["seek", 0, true], ["rate", 1.5], ["stop"]]);
});

test("player page: the player can be made ahead, without a video, and the first one then plays in it", async () => {
  const p = page();
  p.say({ yt: 1, op: "warm", lang: "fr" });
  await p.settle();
  assert.deepEqual([p.scripts.length, p.made()!.videoId, p.made()!.playerVars.autoplay, p.made()!.playerVars.hl], [1, undefined, 0, "fr"]);
  p.ready();
  p.fail(2);
  assert.deepEqual([p.calls, p.last().error, p.last().token], [[], 0, 0], "nothing plays, and that is no failure");
  p.say({ yt: 1, op: "open", id: A, at: 12, token: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls)), [["load", { videoId: A, startSeconds: 12 }], ["rate", 1]]);
});

test("player page: a video asked for while the player is made ahead plays once it is there", async () => {
  const p = page();
  p.say({ yt: 1, op: "warm" });
  await p.settle();
  p.say({ yt: 1, op: "open", id: A, at: 5, token: 1 });
  await p.settle();
  p.ready();
  assert.deepEqual([p.scripts.length, JSON.parse(JSON.stringify(p.calls[0]))], [1, ["load", { videoId: A, startSeconds: 5 }]]);
  // Asked for first, the player is made with it, and only once.
  const q = page();
  q.say({ yt: 1, op: "open", id: A, token: 1 });
  q.say({ yt: 1, op: "warm" });
  await q.settle();
  assert.equal(q.made()!.videoId, A);
});

test("player page: made ahead without YouTube answering, it tries again with the video", async () => {
  const p = page({ blocked: true });
  p.say({ yt: 1, op: "warm" });
  await p.settle();
  assert.equal(p.last().error, 0, "nobody asked for a video yet");
  p.say({ yt: 1, op: "open", id: A });
  await p.settle();
  assert.equal(p.scripts.length, 2);
});

const OFF = [["setOption", "captions", "track", {}], ["unloadModule", "captions"]];

test("player page: subtitles are set for each video as it starts, and taken off", async () => {
  const p = page();
  p.say({ yt: 1, op: "captions", lang: "fr" });
  p.say({ yt: 1, op: "open", id: A, token: 1 });
  await p.settle();
  p.ready();
  p.calls.length = 0;
  p.turned(1);
  p.turned(1);
  const on = [["loadModule", "captions"], ["setOption", "captions", "track", { languageCode: "fr" }]];
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls)), on);
  assert.equal(p.last().captions, "fr");
  p.calls.length = 0;
  p.say({ yt: 1, op: "captions", lang: "" });
  assert.deepEqual([JSON.parse(JSON.stringify(p.calls)), p.last().captions], [OFF, ""]);
});

test("player page: subtitles nobody asked for go, whenever YouTube brings them", async () => {
  const p = page();
  p.say({ yt: 1, op: "open", id: A, token: 1 });
  await p.settle();
  p.ready();
  p.turned(1);
  p.calls.length = 0;
  p.changed();
  p.tick();
  assert.deepEqual(p.calls, [], "none show");
  p.shows("en");
  p.tick();
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls)), OFF);
  p.calls.length = 0;
  p.changed();
  assert.deepEqual(JSON.parse(JSON.stringify(p.calls)), OFF);
});

test("player page: a language asked for is told again as the player can take it, but not for ever", async () => {
  const p = page();
  p.say({ yt: 1, op: "captions", lang: "fr" });
  p.say({ yt: 1, op: "open", id: A, token: 1 });
  await p.settle();
  p.ready();
  p.turned(1);
  p.calls.length = 0;
  // A video without French ones.
  for (let i = 0; i < 20; i++) p.changed();
  assert.equal(p.calls.length, 5);
  p.say({ yt: 1, op: "captions", lang: "fr" });
  p.calls.length = 0;
  p.shows("fr");
  p.changed();
  p.tick();
  assert.deepEqual(p.calls, [], "they show");
});

test("player page: tells when the TV's own interfaces reach it", () => {
  const p = page();
  assert.equal(p.last().device, false);
  p.win.tizen = {};
  p.say({ yt: 1, op: "pause" });
  assert.equal(p.last().device, true);
});
