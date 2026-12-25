// YouTube's own player inside Secretary (docs/youtube.md, "The player page"). The video plays in a small hosted page
// (packages/edge/player), which Secretary drives: in an iframe on a Samsung TV, and in a WebView of its own on Android,
// where the shell's bridge must stay out of reach of pages that are not Secretary's.
import { isAndroid, onAndroid, postAndroid } from "@secretary/tv-kit";

/** What the player page tells, four times a second (player.js, `snapshot`). */
export interface PageState {
  /** The `open` it belongs to. */
  token: number;
  ready: boolean;
  /** YouTube's numbers: -1 not started, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued. */
  state: number;
  pos: number;
  dur: number;
  rate: number;
  quality: string;
  muted: boolean;
  error: number;
  /** The language of the subtitles, "" for none; not there when the page is older than they are. */
  captions?: string;
  /** The TV's own interfaces reach the page: it must be closed. */
  device: boolean;
}

/** Why a video does not play. `forbidden`: its owner allows it on YouTube only, so the YouTube app can still play it. */
export type YoutubeFailure = "forbidden" | "gone" | "offline" | "refused";

export interface YoutubeEvents {
  onTime(posSec: number, durSec: number): void;
  onPlaying(playing: boolean): void;
  onBuffering(buffering: boolean): void;
  onEnded(): void;
  onFailed(why: YoutubeFailure): void;
}

export interface YoutubePlayer {
  open(id: string, at?: number, o?: { rate?: number; lang?: string }): void;
  play(): void;
  pause(): void;
  toggle(): void;
  seekBy(sec: number): void;
  seekTo(sec: number): void;
  setRate(rate: number): void;
  /** Subtitles in this language, "" for none. */
  setCaptions(lang: string): void;
  /** Has YouTube's player made before the first video, which then starts sooner; `lang` is for its own words. */
  warm(lang: string): void;
  /** Stops the video and keeps the page for the next one. */
  stop(): void;
  isPlaying(): boolean;
  position(): number;
  duration(): number;
  /** The last thing the page told, for the test view and the CDP scripts. */
  state(): PageState | null;
  /** Takes the page away. Safe to call more than once. */
  close(): void;
}

export const failureOf = (code: number): YoutubeFailure => (code === 101 || code === 150 ? "forbidden" : code === 100 ? "gone" : code === -1 ? "offline" : "refused");

/** A way to the page: `send` waits until the page can hear. */
export interface PageLink {
  send(m: Record<string, unknown>): void;
  close(): void;
}
export type OpenLink = (tell: (s: PageState) => void) => PageLink;

/** The page never said a word: no connection, or not there. */
export const SILENT_MS = 15_000;
/** Rapid Left and Right become one seek. */
export const SEEK_SETTLE_MS = 300;
/** How long the page may rest in another state than the one asked for before its own counts again. */
export const ASKED_MS = 2_000;

const isState = (d: unknown): d is PageState => !!d && typeof d === "object" && (d as { yt?: unknown }).yt === 1 && typeof (d as PageState).state === "number";

export function createYoutubePlayer(events: YoutubeEvents, link: OpenLink): YoutubePlayer {
  let token = 0;
  let last: PageState | null = null;
  let playing = false;
  let buffering = false;
  let failed = false;
  let ended = false;
  let closed = false;
  let wanted: number | null = null;
  /** Play or pause as last asked, until the page has done it: it can load for seconds first, and OK then means the
   *  opposite of what was asked, not of what still shows. */
  let asked: { on: boolean; at: number } | null = null;
  let settle: ReturnType<typeof setTimeout> | null = null;
  let silent: ReturnType<typeof setTimeout> | null = null;

  const quiet = () => {
    if (silent) clearTimeout(silent);
    silent = null;
  };
  const fail = (why: YoutubeFailure) => {
    if (failed || closed) return;
    failed = true;
    quiet();
    events.onFailed(why);
  };

  const page = link((s) => {
    if (closed) return;
    if (s.device) {
      console.error("[youtube] the player page can reach the TV's interfaces: closed");
      fail("refused");
      return close();
    }
    if (s.token !== token || !token) return;
    last = s;
    if (s.error) return fail(failureOf(s.error));
    if (s.ready) quiet();
    const now = s.state === 1;
    const wait = s.state === 3 || !s.ready;
    if (asked) {
      if (s.state === 3) asked.at = Date.now();
      else if (s.state === 0 || now === asked.on || Date.now() - asked.at > ASKED_MS) asked = null;
    }
    // Buffering in the middle of a video is not a pause.
    if (s.state !== 3 && now !== playing) events.onPlaying((playing = now));
    if (wait !== buffering) events.onBuffering((buffering = wait));
    if (s.state === 0) {
      if (!ended) events.onEnded();
      ended = true;
      return;
    }
    if (now) ended = false;
    if (wanted === null) events.onTime(s.pos, s.dur);
  });

  const close = () => {
    if (closed) return;
    closed = true;
    quiet();
    if (settle) clearTimeout(settle);
    page.close();
  };
  const ask = (on: boolean) => {
    asked = { on, at: Date.now() };
    page.send({ op: on ? "play" : "pause" });
  };
  const position = () => wanted ?? last?.pos ?? 0;
  const seekTo = (sec: number) => {
    const dur = last?.dur ?? 0;
    wanted = Math.max(0, dur > 0 ? Math.min(sec, dur - 1) : sec);
    events.onTime(wanted, dur);
    if (settle) clearTimeout(settle);
    settle = setTimeout(() => {
      settle = null;
      page.send({ op: "seek", to: wanted });
      // The page's next states still tell the old place for a moment.
      setTimeout(() => settle === null && (wanted = null), SEEK_SETTLE_MS);
    }, SEEK_SETTLE_MS);
  };

  return {
    open(id, at = 0, { rate = 1, lang = "en" } = {}) {
      if (settle) clearTimeout(settle);
      settle = null;
      wanted = null;
      last = null;
      playing = buffering = failed = ended = false;
      asked = { on: true, at: Date.now() };
      token++;
      quiet();
      silent = setTimeout(() => fail("offline"), SILENT_MS);
      page.send({ op: "open", token, id, at, rate, lang });
    },
    play: () => ask(true),
    pause: () => ask(false),
    toggle: () => ask(!(asked?.on ?? playing)),
    seekBy: (sec) => seekTo(position() + sec),
    seekTo,
    setRate: (rate) => page.send({ op: "rate", rate }),
    setCaptions: (lang) => page.send({ op: "captions", lang }),
    warm: (lang) => page.send({ op: "warm", lang }),
    stop() {
      if (settle) clearTimeout(settle);
      settle = wanted = last = asked = null;
      playing = buffering = false;
      quiet();
      // What the page still tells is of the video that was.
      token++;
      page.send({ op: "stop" });
    },
    isPlaying: () => playing,
    position,
    duration: () => last?.dur ?? 0,
    state: () => last,
    close,
  };
}

/** The page in an iframe over `host`. The remote stays with Secretary: a frame that has the focus also gets the keys. */
export const frameLink =
  (host: HTMLElement, url: string, win: Window = window): OpenLink =>
  (tell) => {
    const { origin } = new URL(url);
    const frame = win.document.createElement("iframe");
    frame.src = url;
    frame.tabIndex = -1;
    frame.allow = "autoplay; encrypted-media";
    // No popups and no leaving: a link in YouTube's player cannot take the TV's page away.
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none;background:#000";
    let queue: Record<string, unknown>[] | null = [];
    const post = (m: Record<string, unknown>) => frame.contentWindow?.postMessage({ yt: 1, ...m }, origin);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || e.origin !== origin || !isState(e.data)) return;
      const held = queue;
      queue = null;
      held?.forEach(post);
      tell(e.data);
    };
    const keepKeys = () => {
      if (win.document.activeElement !== frame) return;
      frame.blur();
      win.focus();
    };
    win.addEventListener("message", onMessage);
    win.addEventListener("blur", keepKeys);
    host.appendChild(frame);
    return {
      send: (m) => (queue ? void queue.push(m) : post(m)),
      close() {
        win.removeEventListener("message", onMessage);
        win.removeEventListener("blur", keepKeys);
        frame.remove();
      },
    };
  };

/** The page in the Android shell's second WebView, under Secretary's own (YoutubeView.kt). The shell holds commands until
 *  the page has loaded. */
export const shellLink =
  (url: string): OpenLink =>
  (tell) => {
    const off = onAndroid("ytpage", (e) => isState(e.state) && tell(e.state));
    postAndroid("ytpage", { op: "show", url });
    return {
      send: (m) => postAndroid("ytpage", { op: "command", command: { yt: 1, ...m } }),
      close() {
        off();
        postAndroid("ytpage", { op: "hide" });
      },
    };
  };

export const linkFor = (host: HTMLElement, url: string): OpenLink => (isAndroid() ? shellLink(url) : frameLink(host, url));
