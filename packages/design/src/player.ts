// The player's own screens on made-up data: a Samsung player that only counts, sources at documentation-only addresses, and
// a party's room with nobody in it but its fixtures. Nothing is fetched, opened or sent.
import type { PartySession, PartyView } from "@secretary/catalog-kit/src/lib/party.ts";
import { deadLinks } from "@secretary/catalog-kit/src/player/session.ts";
import type { Subtitle } from "@secretary/catalog-kit/src/lib/addons.ts";
import { noteSpeed } from "@secretary/catalog-kit/src/lib/speed.ts";
import type { Stream } from "@secretary/catalog-kit/src/lib/streams.ts";
import type { Title, Video } from "@secretary/catalog-kit/src/lib/types.ts";
import type { TvSettings } from "@secretary/catalog-kit/src/lib/tvpicture.ts";
import type { AvplayListener, AvplayState, AvplayTrack, Webapis } from "@secretary/catalog-kit/src/player/webapis.ts";
import type { Art } from "./art.ts";

const DUR = 3120;
const track = (index: number, language: string, fourCC: string, channels: string): AvplayTrack => ({ index, type: "AUDIO", extra_info: JSON.stringify({ language, fourCC, channels }) });

/** The TV's own picture modes, as its settings tell them (docs/smartthings.md); the last is another source's. */
function fakePictures(): TvSettings {
  const modes = ["Dynamic", "Standard", "Eco", "Movie"].map((osdName, i) => ({ osdName, value: 65536 + i })).concat({ osdName: "Game", value: 327680 });
  let now = modes[1];
  return {
    getItemValue: () => now,
    getItemDataList: () => modes,
    setItemValue: (_id, value) => ((now = modes.find((m) => String(m.value) === value) ?? now), true),
  };
}

type ShellWindow = { SecretaryAndroid?: { info(): string; post(m: string): void }; __secretaryAndroid?: (e: Record<string, unknown>) => void };
/** An Android box in place of the Samsung TV: its shell, which counts seconds as well (packages/android, Player.kt). The answer takes it away. */
export function fakeShell(): () => void {
  const w = window as ShellWindow;
  let [at, token]: [number, unknown] = [0, 0];
  let timer: ReturnType<typeof setInterval> | undefined;
  const tell = (e: string, more: object = {}) => w.__secretaryAndroid?.({ t: "player", token, e, pos: at * 1000, dur: DUR * 1000, ...more });
  const audio = [["fr", "audio/true-hd", 8], ["en", "audio/eac3", 6], ["en", "audio/mp4a-latm", 2]].map(([language, codec, channels], index) => ({ index, language, codec, channels, on: index === 0 }));
  const stop = () => clearInterval(timer);
  w.SecretaryAndroid = {
    info: () => JSON.stringify({ model: "Example", sdk: 34, lowRam: false, caps: ["4k", "hdr10"] }),
    post(text) {
      const m = JSON.parse(text) as { m: string; op?: string; token?: unknown; at?: number };
      if (m.m !== "player") return;
      if (m.op === "open") {
        [at, token] = [(m.at ?? 0) / 1000, m.token];
        setTimeout(() => tell("ready", { audio }), 60);
      } else if (m.op === "play") {
        stop();
        timer = setInterval(() => ((at = Math.min(DUR, at + 0.5)), tell("time")), 500);
        setTimeout(() => (tell("wanted", { on: true }), tell("playing")), 60);
      } else if (m.op === "pause") {
        stop();
        tell("wanted", { on: false });
      } else if (m.op === "seek") at = (m.at ?? 0) / 1000;
      else if (m.op === "close") stop();
    },
  };
  return () => {
    stop();
    delete w.SecretaryAndroid;
  };
}

/** What the TV gives the page, counting seconds in place of playing; put on the page while a player screen is up. */
export function fakeTv(): Webapis & { settings: TvSettings } {
  let [state, at]: [AvplayState, number] = ["NONE", 0];
  let said: AvplayListener = {};
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = () => said.oncurrentplaytime?.(at * 1000);
  return {
    settings: fakePictures(),
    avplay: {
      open: () => void (state = "IDLE"),
      close: () => void (state = "NONE"),
      prepareAsync: (ok) => void setTimeout(() => ((state = "READY"), ok()), 60),
      play() {
        state = "PLAYING";
        clearInterval(timer);
        timer = setInterval(() => ((at = Math.min(DUR, at + 0.5)), tick()), 500);
      },
      pause() {
        state = "PAUSED";
        clearInterval(timer);
      },
      stop() {
        state = "IDLE";
        clearInterval(timer);
      },
      seekTo: (ms) => void (at = ms / 1000),
      getState: () => state,
      getDuration: () => DUR * 1000,
      getCurrentTime: () => at * 1000,
      setDisplayRect() {},
      setListener: (l) => void (said = l),
      getTotalTrackInfo: () => [track(1, "fra", "eac3", "6"), track(2, "eng", "ac3", "6"), track(3, "eng", "aac", "2"), track(4, "", "", "")],
      getCurrentStreamInfo: () => [track(1, "fra", "eac3", "6")],
    },
  };
}

/** An answer that lets a source through its check (catalog-kit lib/verify.ts): a video of eight gigabytes. */
export const videoAnswer = () => new Response("", { status: 206, headers: { "content-type": "video/mp4", "content-range": "bytes 0-1023/8589934592" } });

/** More languages than the list shows at once, French twice, and one that says nothing of its language. */
export const SUBTITLES: Subtitle[] = ["fre", "fre", "eng", "spa", "ger", "ita", "dut", "por", "pol", "tur", "und"].map((lang, i) => ({ id: `s${i}`, url: `https://subs.example.com/${i}.srt`, lang, addon: "Example" }));
/** One line that never ends, so a screen always has it. */
export const captionsAnswer = () => new Response("1\n00:00:00,000 --> 02:00:00,000\nThe fog came in before the ferry did.\nNobody has seen it since.\n");

const CODES: Record<string, number> = { Enter: 13, Left: 37, Up: 38, Right: 39, Down: 40, PlayPause: 10252 };
/** Presses the remote's keys one after another, once the film plays; the answer calls it off. */
export function press(keys: readonly string[]): () => void {
  const left = [...keys];
  const t = setInterval(() => {
    if (!document.querySelector(".player") || document.querySelector(".ply-start")) return;
    const key = left.shift();
    if (!key) return clearInterval(t);
    // `keyCode`, as a TV sends it: Chrome takes it, though the types do not know it.
    window.dispatchEvent(new KeyboardEvent("keydown", { keyCode: CODES[key], bubbles: true, cancelable: true } as KeyboardEventInit));
  }, 60);
  return () => clearInterval(t);
}

const HASH = "0123456789abcdef0123456789abcdef01234567";
/** One source of each kind the sheet tells apart: verified, by its audio, a loose match, a torrent, a failed one, a message. */
export const SOURCES: Stream[] = [
  { name: "Example 4K", title: "The.Quiet.Harbour.2160p.WEB-DL.HDR10.HEVC.Atmos.MULTI\n18.2 GB", url: "https://cdn.example.com/a.mkv", provider: "one", file: "The.Quiet.Harbour.2160p.WEB-DL.HDR10.HEVC.Atmos.MULTI.mkv", group: "EXAMPLE", meta: { verified: true, trusted: true, langs: { audio: ["fr", "en"], subs: ["fr", "en", "es"], multi: true } } },
  { name: "Example 4K ⚡", title: "The.Quiet.Harbour.2160p.WEB-DL.HEVC\n14.1 GB", url: `debrid:pm:${HASH}/0`, provider: "one", meta: { verified: false, trusted: false, match: "loose" } },
  { name: "Example 1080p", title: "The.Quiet.Harbour.1080p.WEB-DL.x264\n3.4 GB", url: "https://cdn.example.com/c.mp4", provider: "two" },
  { name: "Example 1080p", title: "The.Quiet.Harbour.1080p.WEB-DL.HEVC.MULTI", url: "https://cdn.example.com/d.mkv", provider: "two" },
  { name: "Example 720p", title: "The.Quiet.Harbour.720p.WEB-DL.x264\n820 MB", url: "https://cdn.example.com/e.mp4", provider: "two" },
  { name: "Example", title: "The.Quiet.Harbour.DVDRip\n700 MB", url: "https://cdn.example.com/f.avi", provider: "two" },
  { name: "Configure this addon", title: "", url: "https://example.com/configure", provider: "two", notice: true },
];
/** What the connection of `slowLink` cannot take of a film of 170 minutes, and the largest file that it can. */
export const HEAVY: Stream[] = [
  { name: "Example 4K", title: "The.Quiet.Harbour.2160p.BluRay.REMUX.HDR10.HEVC.TrueHD.7.1\n96.4 GB", url: "https://cdn.example.com/g.mkv", provider: "one" },
  { name: "Example 4K", title: "The.Quiet.Harbour.2160p.BluRay.REMUX.HDR10.HEVC.MULTI\n78 Mb/s · 92,8 Go", url: "https://cdn.example.com/h.mkv", provider: "two" },
  { name: "Example 4K", title: "The.Quiet.Harbour.2160p.BluRay.HDR10.HEVC.MULTI\n37.4 GB", url: "https://cdn.example.com/i.mkv", provider: "one" },
];
export const slowLink = () => noteSpeed(0, 80);
export const failOne = () => deadLinks.mark(SOURCES[2], "server refused (403)");

export const episodes = (art: Art): Video[] =>
  [1, 2, 3, 4].map((episode) => ({ id: `tt0000001:1:${episode}`, season: 1, episode, name: ["Landfall", "Low Tide", "A Door in the Fog", "Episode 4"][episode - 1], thumbnail: art.stills[episode % art.stills.length], overview: "The fog rolls in for a week and the ferry stops running. Ines finds a door in the old lighthouse that was bricked up before she was born, and her brother will not say why." }));
export const showTitle = (art: Art): Title => ({ id: "tt0000001", name: "The Quiet Harbour", year: "2024", rating: "8.1", genre: ["Drama", "Mystery"], runtime: "52 min", poster: art.posters[0], background: art.backgrounds[1 % art.backgrounds.length], logo: art.logos[0], videos: episodes(art) });

/** Where the intro and the recap are, as lib/skip.ts keeps an answer: it asks nobody then. */
export const keepSegments = () =>
  localStorage.setItem("sectv.skip.v1", JSON.stringify(Object.fromEntries([3, 4].map((e) => [`tt0000001:1:${e}`, { at: Date.now(), segments: [{ type: "recap", start: 5, end: 60, source: "theintrodb" }, { type: "intro", start: 90, end: 150, source: "theintrodb" }] }]))));

type MemberView = PartyView["members"][number];
const member = (id: string, name: string, color: string, more: Partial<MemberView> = {}): MemberView => ({ id, name, color, host: false, status: "synced", phase: "playing", connected: true, ...more });
/** A room of eight, each in a state of its own, playing this episode at `pos`. */
export function fakeParty(contentId: string, pos: number): PartySession {
  const view: PartyView = {
    status: "open",
    code: "7KQ2MX",
    joinUrl: "https://party.example.com/7KQ2MX",
    you: "a",
    control: "host",
    tl: { rev: 1, state: "playing", pos0: pos, t0: Date.now(), contentId, title: "The Quiet Harbour · S1E3", release: { infoHash: HASH, fileIdx: 0, size: 0 }, contentRev: 1, cause: "play" },
    members: [
      member("a", "Robin", "#e2703a", { host: true }),
      member("b", "Alex", "#5a7dff"),
      member("c", "Sam", "#93ad86", { phase: "loading" }),
      member("d", "Charlie", "#d4a03c", { status: "catching_up" }),
      member("e", "Noa", "#7d97bd", { phase: "error" }),
      member("f", "Lou", "#b06ab3", { connected: false }),
    ],
    notice: { text: "Someone else pressed first.", at: Date.now() },
    reactions: [],
  };
  return {
    get: () => view,
    subscribe: () => () => {},
    follow: (fn: ((tl: NonNullable<PartyView["tl"]>) => void) | null) => fn?.(view.tl!),
    connect() {},
    serverNow: () => Date.now(),
    rtt: () => 20,
    send: () => true,
    isHost: () => true,
    canControl: () => true,
    command: () => true,
    react: () => true,
    handOver: () => true,
    leave() {},
    suspend() {},
    resume() {},
  } as PartySession;
}
