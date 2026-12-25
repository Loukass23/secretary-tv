// The YouTube card's rows on the home (app.tsx): what the viewer left halfway, the new videos of their channels and
// Watch later, then the shelves of a sign-in or what is popular. What was watched to its end is on none of them, and no
// video is there twice. Pure, so it is unit tested.
import { tr } from "@secretary/tv-kit";
import type { FeedRow, Video } from "@secretary/youtube";
import { isSeen, resumeAt, type Seen } from "./library.ts";

const ROW_MAX = 20;

export interface CardVideo {
  video: Video;
  /** Watched so far, 0 to 1, and what is left in seconds, for one left halfway. */
  progress?: number;
  left?: number;
}
export interface CardRow {
  label: string;
  videos: CardVideo[];
}

export function cardRows({ history, news, later, feed }: { history: readonly Seen[]; news: readonly Video[]; later: readonly Video[]; feed: readonly FeedRow[] }): CardRow[] {
  const used = new Set(history.filter(isSeen).map((s) => s.video.id));
  const take = <T,>(list: readonly T[], video: (t: T) => Video): T[] => list.filter((t) => !used.has(video(t).id) && used.add(video(t).id)).slice(0, ROW_MAX);
  const plain = (list: readonly Video[]) => take(list, (v) => v).map((video) => ({ video }));
  return [
    { label: tr("Continue watching"), videos: take(history.filter((s) => resumeAt(s)), (s) => s.video).map((s) => ({ video: s.video, progress: s.pos / s.dur, left: s.dur - s.pos })) },
    { label: tr("New from your channels"), videos: plain(news) },
    { label: tr("Watch later"), videos: plain(later) },
    ...feed.map((r) => ({ label: tr(r.label), videos: plain(r.videos) })),
  ].filter((r) => r.videos.length);
}

/** What the folded card shows: two videos left halfway at most, so there is always something new when there is any. */
export function foldedVideos(rows: readonly CardRow[], count: number): CardVideo[] {
  const all = rows.flatMap((r) => r.videos);
  const going = all.filter((v) => v.progress !== undefined);
  const rest = all.filter((v) => v.progress === undefined);
  return [...going.slice(0, 2), ...rest, ...going.slice(2)].slice(0, count);
}
