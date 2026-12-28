// The TV's YouTube for its phones (docs/phone.md): YouTube refuses web pages, so a phone asks the TV for what it shows of
// it. Never on a child's profile (phone-line.ts checks that first).
import type { VideoInfo, VideoRow } from "@secretary/phone/src/relay/protocol.ts";
import { type FeedRow, readLink, type Video, videoById } from "@secretary/youtube";
import { type CardRow, cardRows } from "./youtube/card-rows.ts";
import { networkApi } from "./youtube/api.ts";
import { youtubeNow } from "./youtube/keep.ts";

const NEWS = 40;
/** What the phones were told of, to have the rest of a video when one of them names it. */
const MAX_TOLD = 300;
const told = new Map<string, Video>();

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function infoOf(v: Video, later: boolean, progress?: number): VideoInfo {
  told.delete(v.id);
  told.set(v.id, v);
  if (told.size > MAX_TOLD) told.delete(told.keys().next().value!);
  return {
    id: v.id, title: cut(v.title, 110), by: cut(v.channel, 50), ...(v.seconds && { sec: v.seconds }), ...(v.live && { live: true }), ...(v.when && { when: cut(v.when, 40) }),
    ...(progress && { part: Math.round(progress * 100) / 100 }), ...(later && { later: true }),
  };
}

const rowOf = (r: CardRow): VideoRow => {
  const { lib } = youtubeNow();
  return { key: r.key, label: cut(r.label, 60), videos: r.videos.map((v) => infoOf(v.video, lib.isLater(v.video.id), v.progress)) };
};

/** The rows of the YouTube card. */
export function youtubeRows(feed: readonly FeedRow[]): VideoRow[] {
  const { lib, uploads } = youtubeNow();
  return cardRows({ history: lib.history(), news: uploads.kept(lib.loud(), NEWS), later: lib.later(), feed }).map(rowOf);
}

let search: AbortController | null = null;
/** What YouTube finds, or the one video a link is of; a newer search ends the one before. */
export async function youtubeFind(text: string): Promise<VideoRow[]> {
  search?.abort();
  const mine = (search = new AbortController());
  const link = readLink(text);
  const one = link && "videoId" in link ? await videoNamed(link.videoId) : null;
  const videos = link && "videoId" in link ? (one ? [one] : []) : await networkApi().videos(text, mine.signal);
  return [rowOf({ key: "found", label: "", videos: videos.map((video) => ({ video })) })];
}

/** A video a phone names: one it was told of, or that of a link shared to it. Null when YouTube has none. */
export const videoNamed = async (id: string): Promise<Video | null> => told.get(id) ?? videoById(id);
