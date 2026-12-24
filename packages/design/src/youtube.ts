// A made-up YouTube for the workbench: invented channels and videos, and a player that only counts the seconds. Nothing is
// asked of the network.
import type { Channel, Video, YoutubeApi } from "@secretary/launcher/src/youtube/api.ts";
import { createLibrary, type Library } from "@secretary/launcher/src/youtube/library.ts";
import type { OpenLink, PageState } from "@secretary/launcher/src/youtube/player.ts";
import type { Art } from "./art.ts";

const TITLES = [
  "A long walk through Example Bay", "Ten tips for tidy shelves, and three that nobody ever tells you about before you buy the wood", "The evening news", "How bread rises", "Fixing a squeaky door", "Night trains of the north",
  "One-pan dinners", "The quietest place in town", "Building a boat, part 4", "Why the sea is loud",
];
const NAMES = ["Example Channel", "Home Hacks", "News Desk", "Kitchen Lab", "A Channel With Quite a Long Name"];
const LENGTHS = [754, 1312, 0, 498, 12, 4899, 610, 3725, 2210, 95];

const channel = (i: number, art: Art): Channel => ({ id: `UC${String(i).padStart(22, "0")}`, name: NAMES[i], handle: `@example${i}`, subscribers: `${(i + 1) * 128} k`, ...(i !== 1 && { avatar: art.posters[i] }) });

export function youtubeVideos(art: Art, from: number, n: number): Video[] {
  return Array.from({ length: n }, (_, k) => {
    const i = from + k;
    const c = channel(i % NAMES.length, art);
    const seconds = LENGTHS[i % LENGTHS.length];
    return { id: `example${String(i).padStart(4, "0")}`, title: TITLES[i % TITLES.length], channel: c.name, channelId: c.id, thumb: art.stills[i % art.stills.length], ...(seconds ? { seconds } : { live: true }), at: Date.now() - (i + 1) ** 3 * 3_600_000 };
  });
}

/** Kept in this page alone. */
export function youtubeLibrary(fresh: boolean, art?: Art): Library {
  const mem = new Map<string, string>();
  const lib = createLibrary({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) });
  if (fresh || !art) return lib;
  for (let i = 0; i < NAMES.length; i++) lib.follow(channel(i, art), true);
  const v = youtubeVideos(art, 0, 12);
  for (const i of [8, 7, 6]) lib.setLater(v[i], true);
  for (const [i, part] of [[9, 1], [3, 1], [5, 0.3], [1, 0.62]] as const) lib.watched(v[i], v[i].seconds! * part, v[i].seconds!);
  // What is kept for later has its picture from YouTube: here, the drawn one.
  const later = lib.later;
  return { ...lib, later: () => later().map((x) => ({ ...x, thumb: v.find((y) => y.id === x.id)?.thumb ?? art.stills[0] })) };
}

const soon = <T>(v: T, ms = 400) => new Promise<T>((r) => setTimeout(() => r(v), ms));

export function youtubeFixture(art: Art): YoutubeApi {
  const find = async <T>(q: string, all: T[]): Promise<T[]> => {
    await soon(null);
    if (q.includes("offline")) throw new Error("offline");
    return q.includes("nothing") ? [] : all;
  };
  return {
    videos: (q) => find(q, youtubeVideos(art, 3, 17)),
    channels: (q) => find(q, [3, 1, 4].map((i) => channel(i, art))),
    channel: (id) => {
      const c = channel(Number(id.slice(2)) % NAMES.length, art);
      return soon({ channel: c, items: youtubeVideos(art, 0, 18).map((v) => ({ ...v, channel: c.name, channelId: c.id })), more: "2" });
    },
    more: (c, token) => soon({ items: youtubeVideos(art, Number(token) * 18, 18).map((v) => ({ ...v, channel: c.name, channelId: c.id })), ...(token === "2" && { more: "3" }) }),
    related: () => soon(youtubeVideos(art, 4, 14)),
    segments: () => soon([{ start: 20, end: 60, kind: "sponsor" }, { start: 400, end: 440, kind: "selfpromo" }]),
  };
}

/** Answers as the hosted player page does, over a still. */
export const fakePlayer = (host: HTMLElement, art: Art): OpenLink => (tell) => {
  const img = document.createElement("img");
  img.src = art.backgrounds[0];
  img.style.cssText = "width:100%;height:100%;object-fit:cover";
  const s: PageState = { token: 0, ready: false, state: -1, pos: 0, dur: 0, rate: 1, quality: "hd1080", muted: false, error: 0, captions: "", device: false };
  const known = youtubeVideos(art, 0, 80);
  const tick = setInterval(() => {
    if (s.state === 1) s.pos = Math.min(s.dur, s.pos + 0.25 * s.rate);
    if (s.state === 1 && s.pos >= s.dur) s.state = 0;
    tell({ ...s });
  }, 250);
  return {
    send(m) {
      if (m.op === "open") {
        Object.assign(s, { token: m.token, pos: m.at, rate: m.rate, dur: known.find((v) => v.id === m.id)?.seconds ?? 600, state: 3, ready: false });
        host.appendChild(img);
        setTimeout(() => s.token === m.token && Object.assign(s, { state: 1, ready: true }), 900);
      } else if (m.op === "play") s.state = 1;
      else if (m.op === "pause") s.state = 2;
      else if (m.op === "seek") s.pos = m.to as number;
      else if (m.op === "rate") s.rate = m.rate as number;
      else if (m.op === "captions") s.captions = m.lang as string;
      else if (m.op === "stop") s.state = -1;
    },
    close() {
      clearInterval(tick);
      img.remove();
    },
  };
};
