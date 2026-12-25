// The pieces the YouTube screens share: a video's tile and its line of facts, a grid, and what each screen can do.
import { localeTag, tr } from "@secretary/tv-kit";
import { LANDSCAPE, Scroller, showImg } from "@secretary/tv-kit/src/glass/index.ts";
import type { Subscription, Video } from "@secretary/youtube";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { PanelHeader } from "../panel-header.tsx";
import type { YoutubeApi } from "./api.ts";
import { type Library, resumeAt, type Seen } from "./library.ts";

export const PAD = 80;
export const PAGE_W = 1920 - 2 * PAD;

/** What a screen is handed; `active` while it is the one on show, with the remote. */
export interface ScreenProps {
  active: boolean;
  lib: Library;
  api: YoutubeApi;
  header: PanelHeader;
  play(v: Video): void;
  /** A long OK on a video. */
  menu(v: Video): void;
  channel(c: Subscription): void;
  /** A long OK on a channel. */
  channelMenu(c: Subscription): void;
  search(): void;
  back(): void;
  /** YouTube's own app, on a video or as it opens. */
  app(id?: string): void;
}
/** What a part under the tabs is handed: the header over it is not its own. */
export interface TabProps extends Omit<ScreenProps, "header"> {
  /** Up out of its first row. */
  up(): void;
}

/** Counts up as what the profile keeps changes, while the screen is on show. */
export function useLibrary(lib: Library, active: boolean): number {
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!active) return;
    setRev((n) => n + 1);
    return lib.onChange(() => setRev((n) => n + 1));
  }, [lib, active]);
  return rev;
}

/** 5:14, 1:21:39. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

const STEPS: readonly [Intl.RelativeTimeFormatUnit, number][] = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3_600], ["minute", 60]];
/** "3 days ago", in the page's language. */
export function ago(at: number, now = Date.now()): string {
  const sec = Math.max(60, (now - at) / 1000);
  const [unit, size] = STEPS.find(([, n]) => sec >= n)!;
  try {
    return new Intl.RelativeTimeFormat(localeTag()).format(-Math.floor(sec / size), unit);
  } catch {
    // An older TV's browser: a video without its age.
    return "";
  }
}

export const lengthOf = (v: Video): string | undefined => (v.live ? tr("Live") : v.seconds ? clock(v.seconds) : undefined);
export const factsOf = (v: Video): string[] => [v.views ?? "", v.when ?? (v.at ? ago(v.at) : ""), lengthOf(v) ?? ""];

/** The larger picture of the same video: what the lists hand out is 320 px wide, and a tile 448. */
const picture = (v: Video) => v.thumb.replace(/^(https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/)mqdefault\.jpg$/, "$1hqdefault.jpg");

/** The title and the line under a picture, at the Large text size too. */
export const CAPTION_H = 78;
export const TILE = { ...LANDSCAPE, all: LANDSCAPE.h + CAPTION_H };

/**
 * A video: its picture, and its title under it, as the pictures are full of words themselves. One layer and nothing that
 * fades, unlike the kit's MediaTile: a page of twenty scrolled at half the frames with three layers each
 * (docs/performance.md, "YouTube screens"). `line`: under the title, in place of the channel.
 */
export function VideoTile({ v, x, y, w = TILE.w, focused, seen, line = v.channel }: { v: Video; x: number; y: number; w?: number; focused: boolean; seen?: Seen; line?: string }) {
  const done = seen && seen.dur > 0 ? seen.pos / seen.dur : 0;
  const length = lengthOf(v);
  return (
    <div class={`yt-video${focused ? " is-focus" : ""}${done >= 0.95 ? " is-watched" : ""}`} style={{ left: `${x}px`, top: `${y}px`, width: `${w}px` }}>
      <span class="yt-pic" style={{ height: `${Math.round((w * 9) / 16)}px` }}>
        <img src={picture(v)} alt="" decoding="async" onLoad={showImg} />
        {length && <em class={v.live ? "is-live" : undefined}>{length}</em>}
        {done >= 0.95 && <em class="yt-seen">✓</em>}
        {resumeAt(seen) > 0 && (
          <u>
            <i style={{ width: `${done * 100}%` }} />
          </u>
        )}
      </span>
      <b>{v.title}</b>
      <small>{line}</small>
    </div>
  );
}

/** How far each video of the history got, by its id. */
export const useSeen = (lib: Library, rev: number): ReadonlyMap<string, Seen> => useMemo(() => new Map(lib.history().map((s) => [s.video.id, s])), [lib, rev]);

/** The tiles of a grid that are drawn: those of the rows around the one in view. */
export function gridWindow(at: number, n: number, cols: number, below = 3): { from: number; to: number } {
  const row = Math.floor(at / cols);
  return { from: Math.max(0, row - 2) * cols, to: Math.min(n, (row + below) * cols) };
}

/** Tiles in rows, moved a row at a time. `below`: how many rows are drawn from the one in view on, for rows lower than a video's. */
export function Grid({ x, y, w, n, cols, stride, at, below, tile }: { x: number; y: number; w: number; n: number; cols: number; stride: number; at: number; below?: number; tile(i: number): ComponentChildren }) {
  const { from, to } = gridWindow(at, n, cols, below);
  return (
    <Scroller x={x} y={y} w={w} h={1080 - y - 20} axis="y" offset={Math.max(0, Math.floor(at / cols) - 1) * stride}>
      {Array.from({ length: Math.max(0, to - from) }, (_, k) => tile(from + k))}
    </Scroller>
  );
}
