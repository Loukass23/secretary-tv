import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { ASKED_MS, createYoutubePlayer, failureOf, frameLink, type OpenLink, type PageState, SEEK_SETTLE_MS, shellLink, SILENT_MS } from "../src/youtube/player.ts";

type Msg = Record<string, unknown>;
const URL_ = "https://example.com/player";
const at = (over: Partial<PageState> = {}): PageState => ({ yt: 1, token: 1, ready: true, state: 1, pos: 10, dur: 100, rate: 1, quality: "hd1080", muted: false, error: 0, device: false, ...over }) as PageState;

function make() {
  const log: string[] = [];
  const sent: Msg[] = [];
  let tell: (s: PageState) => void = () => {};
  const link: OpenLink = (t) => {
    tell = t;
    return { send: (m) => void sent.push(m), close: () => void log.push("closed") };
  };
  const player = createYoutubePlayer({
    onTime: (p) => log.push(`time ${p}`),
    onPlaying: (p) => log.push(`playing ${p}`),
    onBuffering: (b) => log.push(`buffering ${b}`),
    onEnded: () => log.push("ended"),
    onFailed: (w) => log.push(`failed ${w}`),
  }, link);
  return { log, sent, player, tell: (over?: Partial<PageState>) => tell(at(over)) };
}

test("youtube player: stopped, it no longer hears of that video, and the next one plays", () => {
  const { log, sent, player, tell } = make();
  player.open("aaaaaaaaaaa");
  tell();
  player.stop();
  assert.deepEqual([sent.at(-1), player.isPlaying(), player.position()], [{ op: "stop" }, false, 0]);
  log.length = 0;
  tell({ state: 0 });
  assert.deepEqual(log, []);
  player.open("bbbbbbbbbbb");
  tell({ token: sent.at(-1)!.token as number });
  assert.equal(player.isPlaying(), true);
  player.close();
});

test("youtube player: plays, pauses and ends once", () => {
  const { log, sent, player, tell } = make();
  player.open("aaaaaaaaaaa", 30, { lang: "fr" });
  assert.deepEqual(sent, [{ op: "open", token: 1, id: "aaaaaaaaaaa", at: 30, rate: 1, lang: "fr" }]);
  tell({ ready: false, state: -1, pos: 0 });
  tell();
  assert.equal(player.isPlaying(), true);
  player.toggle();
  tell({ state: 2 });
  player.toggle();
  assert.deepEqual(sent.slice(1), [{ op: "pause" }, { op: "play" }]);
  log.length = 0;
  tell({ state: 0 });
  tell({ state: 0 });
  assert.deepEqual(log, ["ended"]);
  player.close();
});

test("youtube player: loading in the middle of a video is not a pause", () => {
  const { log, player, tell } = make();
  player.open("aaaaaaaaaaa");
  tell();
  log.length = 0;
  tell({ state: 3 });
  assert.equal(player.isPlaying(), true);
  tell();
  assert.deepEqual(log.filter((l) => !l.startsWith("time")), ["buffering true", "buffering false"]);
  player.close();
});

test("youtube player: OK while a jump loads pauses, and OK again plays", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    const { sent, player, tell } = make();
    player.open("aaaaaaaaaaa");
    tell();
    sent.length = 0;
    tell({ state: 3 });
    player.toggle();
    // Still loading, for longer than any answer takes (measured on a TV: over five seconds).
    for (let i = 0; i < 6; i++) {
      mock.timers.tick(1000);
      tell({ state: 3 });
    }
    player.toggle();
    assert.deepEqual(sent, [{ op: "pause" }, { op: "play" }]);
    tell({ state: 1 });
    player.toggle();
    tell({ state: 2 });
    player.toggle();
    assert.deepEqual(sent.slice(2), [{ op: "pause" }, { op: "play" }]);
    player.close();
  } finally {
    mock.timers.reset();
  }
});

test("youtube player: a page that rests in another state than asked is believed after a while", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    const { sent, player, tell } = make();
    player.open("aaaaaaaaaaa");
    tell({ state: 2 });
    mock.timers.tick(ASKED_MS + 1);
    tell({ state: 2 });
    sent.length = 0;
    player.toggle();
    assert.deepEqual(sent, [{ op: "play" }]);
    player.close();
  } finally {
    mock.timers.reset();
  }
});

test("youtube player: what the video before still tells is not this one's", () => {
  const { log, player, tell } = make();
  player.open("aaaaaaaaaaa");
  player.open("bbbbbbbbbbb");
  tell({ token: 1, state: 0 });
  tell({ token: 1, error: 150 });
  assert.deepEqual(log, []);
  tell({ token: 2 });
  assert.equal(player.isPlaying(), true);
  player.close();
});

test("youtube player: rapid presses are one seek, and the bar shows the target meanwhile", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { sent, player, tell } = make();
    player.open("aaaaaaaaaaa");
    tell({ pos: 10 });
    sent.length = 0;
    player.seekBy(10);
    player.seekBy(10);
    tell({ pos: 10.5 });
    assert.equal(player.position(), 30);
    mock.timers.tick(SEEK_SETTLE_MS);
    assert.deepEqual(sent, [{ op: "seek", to: 30 }]);
    tell({ pos: 11 });
    assert.equal(player.position(), 30);
    mock.timers.tick(SEEK_SETTLE_MS);
    tell({ pos: 30.2 });
    assert.equal(player.position(), 30.2);
    player.seekBy(-500);
    assert.equal(player.position(), 0);
    player.seekTo(500);
    assert.equal(player.position(), 99);
    player.close();
  } finally {
    mock.timers.reset();
  }
});

test("youtube player: says why a video does not play, once", () => {
  assert.deepEqual([101, 150, 100, 153, 2, 5, -1].map(failureOf), ["forbidden", "forbidden", "gone", "refused", "refused", "refused", "offline"]);
  const { log, player, tell } = make();
  player.open("aaaaaaaaaaa");
  tell({ error: 150 });
  tell({ error: 150 });
  assert.deepEqual(log, ["failed forbidden"]);
  player.close();
});

test("youtube player: a page that never answers is a failure", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { log, player } = make();
    player.open("aaaaaaaaaaa");
    mock.timers.tick(SILENT_MS);
    assert.deepEqual(log, ["failed offline"]);
    player.close();
    player.close();
    assert.deepEqual(log, ["failed offline", "closed"]);
  } finally {
    mock.timers.reset();
  }
});

test("youtube player: closes the page at once when it can reach the TV's interfaces", () => {
  const { log, player, tell } = make();
  mock.method(console, "error", () => {}, { times: 1 });
  player.open("aaaaaaaaaaa");
  tell({ device: true, token: 0 });
  assert.deepEqual(log, ["failed refused", "closed"]);
  tell();
  assert.equal(player.isPlaying(), false);
});

/** A page with one iframe. */
function browser() {
  const on: Record<string, (e: unknown) => void> = {};
  const got: { m: Msg; to: string }[] = [];
  const inner = { postMessage: (m: Msg, to: string) => got.push({ m, to }) };
  const attrs: Record<string, string> = {};
  const frame = { contentWindow: inner, style: {}, setAttribute: (k: string, v: string) => void (attrs[k] = v), blur: () => got.push({ m: { blurred: true }, to: "" }), remove: () => got.push({ m: { removed: true }, to: "" }) };
  const doc = { createElement: () => frame, activeElement: null as unknown };
  const win = { document: doc, focus() {}, addEventListener: (n: string, f: (e: unknown) => void) => void (on[n] = f), removeEventListener: (n: string) => void delete on[n] };
  return { on, got, inner, frame, attrs, doc, win: win as unknown as Window, host: { appendChild() {} } as unknown as HTMLElement };
}

test("youtube frame: waits for the page, then speaks to its address only", () => {
  const b = browser();
  const told: PageState[] = [];
  const link = frameLink(b.host, URL_, b.win)((s) => told.push(s));
  link.send({ op: "open", id: "aaaaaaaaaaa" });
  assert.deepEqual(b.got, []);
  b.on.message({ source: b.inner, origin: "https://example.com", data: at() });
  assert.deepEqual(b.got, [{ m: { yt: 1, op: "open", id: "aaaaaaaaaaa" }, to: "https://example.com" }]);
  link.send({ op: "pause" });
  assert.equal(b.got.length, 2);
  assert.equal(told.length, 1);
  link.close();
  assert.deepEqual(Object.keys(b.on), []);
});

test("youtube frame: believes the player page and nobody else", () => {
  const b = browser();
  const told: PageState[] = [];
  frameLink(b.host, URL_, b.win)((s) => told.push(s));
  b.on.message({ source: {}, origin: "https://example.com", data: at() });
  b.on.message({ source: b.inner, origin: "https://www.youtube.com", data: at() });
  b.on.message({ source: b.inner, origin: "https://example.com", data: "{}" });
  b.on.message({ source: b.inner, origin: "https://example.com", data: null });
  assert.deepEqual(told, []);
});

test("youtube frame: cannot open windows or leave, and gives the remote back", () => {
  const b = browser();
  frameLink(b.host, URL_, b.win)(() => {});
  assert.equal(b.attrs.sandbox, "allow-scripts allow-same-origin");
  b.on.blur({});
  assert.deepEqual(b.got, []);
  b.doc.activeElement = b.frame;
  b.on.blur({});
  assert.deepEqual(b.got, [{ m: { blurred: true }, to: "" }]);
});

test("youtube on Android: goes through the shell, which shows and hides the page", () => {
  const g = globalThis as { SecretaryAndroid?: unknown; __secretaryAndroid?: (e: unknown) => void };
  const sent: Msg[] = [];
  g.SecretaryAndroid = { info: () => "{}", post: (m: string) => sent.push(JSON.parse(m) as Msg) };
  try {
    const told: PageState[] = [];
    const link = shellLink(URL_)((s) => told.push(s));
    link.send({ op: "pause" });
    g.__secretaryAndroid!({ t: "ytpage", state: at() });
    g.__secretaryAndroid!({ t: "ytpage", state: null });
    link.close();
    g.__secretaryAndroid!({ t: "ytpage", state: at() });
    assert.equal(told.length, 1);
    assert.deepEqual(sent, [{ m: "ytpage", op: "show", url: URL_ }, { m: "ytpage", op: "command", command: { yt: 1, op: "pause" } }, { m: "ytpage", op: "hide" }]);
  } finally {
    delete g.SecretaryAndroid;
  }
});
