// The YouTube card on the home (app.tsx) and its rows: what the viewer left halfway, the new videos of their channels and
// Watch later, then the shelves of a sign-in or what is popular. What was watched to its end is on none of them, and no
// video is there twice. Pure, so it is unit tested.
import { tr } from "@secretary/tv-kit";
import type { FeedRow, Video } from "@secretary/youtube";
import { timeLeft } from "../card-rows.ts";
import { THUMBS_STYLE } from "../card-style.ts";
import type { MediaItem, OwnLine, RowColumn } from "../cards.tsx";
import { CARD_VIDEOS } from "../youtube.ts";
import { isGoing, isSeen, type Seen } from "./library.ts";

const ROW_MAX = 20;

export interface CardVideo {
  video: Video;
  /** Watched so far, 0 to 1, and what is left in seconds, for one left halfway. */
  progress?: number;
  left?: number;
}
export interface CardRow {
  /** "going", "new", "later", or "feed:0" and on. */
  key: string;
  label: string;
  videos: CardVideo[];
}

export function cardRows({ history, news, later, feed }: { history: readonly Seen[]; news: readonly Video[]; later: readonly Video[]; feed: readonly FeedRow[] }): CardRow[] {
  const used = new Set(history.filter(isSeen).map((s) => s.video.id));
  const take = <T,>(list: readonly T[], video: (t: T) => Video): T[] => list.filter((t) => !used.has(video(t).id) && used.add(video(t).id)).slice(0, ROW_MAX);
  const plain = (list: readonly Video[]) => take(list, (v) => v).map((video) => ({ video }));
  return [
    { key: "going", label: tr("Continue watching"), videos: take(history.filter(isGoing), (s) => s.video).map(halfwayVideo) },
    { key: "new", label: tr("New from your channels"), videos: plain(news) },
    { key: "later", label: tr("Watch later"), videos: plain(later) },
    ...feed.map((r, i) => ({ key: `feed:${i}`, label: tr(r.label), videos: plain(r.videos) })),
  ].filter((r) => r.videos.length);
}

/** The rows of the YouTube home: the card's, with more like the last video watched before the shelves, and the history, which has everything. */
export function homeRows({ history, news, later, like, feed }: { history: readonly Seen[]; news: readonly Video[]; later: readonly Video[]; like?: { to: Video; videos: readonly Video[] } | null; feed: readonly FeedRow[] }): { key: string; label: string; videos: Video[] }[] {
  const used = new Set(history.filter(isSeen).map((s) => s.video.id));
  const take = (list: readonly Video[]): Video[] => list.filter((v) => !used.has(v.id) && used.add(v.id)).slice(0, ROW_MAX);
  return [
    { key: "going", label: tr("Continue watching"), videos: take(history.filter(isGoing).map((s) => s.video)) },
    { key: "new", label: tr("New from your channels"), videos: take(news) },
    { key: "later", label: tr("Watch later"), videos: take(later) },
    { key: "like", label: like ? tr("Because you watched “{title}”", { title: like.to.title }) : "", videos: take(like?.videos ?? []) },
    { key: "history", label: tr("History"), videos: history.slice(0, 2 * ROW_MAX).map((s) => s.video) },
    ...feed.map((r, i) => ({ key: `feed:${i}`, label: tr(r.label), videos: take(r.videos) })),
  ].filter((r) => r.videos.length);
}

/**
 * What the folded card shows: two videos left halfway at most, so there is always something new when there is any. With
 * the Continue watching card on the home (`elsewhere`), those come only where there is nothing else.
 */
export function foldedVideos(rows: readonly CardRow[], count: number, elsewhere?: boolean): CardVideo[] {
  const all = rows.flatMap((r) => r.videos);
  const going = all.filter((v) => v.progress !== undefined);
  const rest = all.filter((v) => v.progress === undefined);
  const lead = elsewhere ? 0 : 2;
  return [...going.slice(0, lead), ...rest, ...going.slice(lead)].slice(0, count);
}

const halfwayVideo = (s: Seen): CardVideo => ({ video: s.video, progress: s.pos / s.dur, left: s.dur - s.pos });

const videoItem = ({ video: v, progress, left }: CardVideo): MediaItem => ({
  poster: v.thumb,
  still: v.thumb,
  title: v.title,
  sub: v.channel,
  ...(progress === undefined ? {} : { resume: true, progress, episode: v.channel, left: timeLeft(0, left ?? 0) }),
});

/** A video on the Continue watching card, among films and shows: its title is where theirs have the episode, under the picture. */
export const halfwayVideoItem = (s: Seen): MediaItem => ({ ...videoItem(halfwayVideo(s)), episode: s.video.title, ownWords: true });

/**
 * A media card of wide thumbnails, or with no video to show one way into Secretary's YouTube. Opened, its videos are rows
 * of landscape tiles: OK plays one there, a long OK opens its menu (`lines`), and the end bar goes to the YouTube home.
 */
export function youtubeCard(rows: readonly CardRow[], act: { watch(v?: Video): void; lines(v: Video): readonly OwnLine[] }, elsewhere?: boolean): RowColumn {
  const home = () => act.watch();
  const [first, ...rest] = rows;
  if (!first) return { kind: "list", key: "youtube", label: "YouTube", items: [{ title: "YouTube", sub: "Search and channels" }], run: home };
  const row = (r: CardRow) => ({
    items: r.videos.map(videoItem),
    shape: "landscape" as const,
    run: (i: number) => void (r.videos[i] && act.watch(r.videos[i].video)),
    own(i: number) {
      const v = r.videos[i]?.video;
      return v ? { name: v.title, lines: () => act.lines(v) } : null;
    },
  });
  return {
    kind: "media",
    key: "youtube",
    name: "YouTube",
    unit: "videos",
    label: "YouTube",
    ...row(first),
    small: foldedVideos(rows, CARD_VIDEOS, elsewhere).map(videoItem),
    style: THUMBS_STYLE,
    heading: first.label,
    more: rest.map((r) => ({ label: r.label, ...row(r) })),
    seeAll: home,
    allLabel: "Open YouTube",
  };
}
