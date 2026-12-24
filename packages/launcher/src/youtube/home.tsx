// YouTube's home in Secretary: what is being watched, the new videos of the channels followed, Watch later, more like the
// last one, the history, then the shelves of a Google sign-in if there is one.
import { tr, useKeys, useLanguage, useOkHold } from "@secretary/tv-kit";
import { ButtonRow, InfoPanel, ListCard, RowLabel, Scroller } from "@secretary/tv-kit/src/glass/index.ts";
import type { FeedRow, Subscription, Video } from "@secretary/youtube";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { usePanelHeader } from "../panel-header.tsx";
import { resumeAt } from "./library.ts";
import { BAR, clampRows, type RowFocus, type RowLens, rowOffset, stepRows } from "./nav.ts";
import { factsOf, PAD, PAGE_W, type ScreenProps, TILE, useLibrary, useSeen, VideoTile } from "./parts.tsx";

const TOP = 290;
const LABEL_H = 46;
const CARD = { w: 380, h: 104, gap: 22 } as const;
const GAP = 30;
/** The rows run out of the screen on the right, where there is more. */
const BLEED = 1920 - PAD;

type Row = { key: string; label: string; videos: Video[]; channels?: undefined } | { key: string; label: string; channels: Subscription[]; videos?: undefined };
const count = (r: Row) => (r.channels ?? r.videos).length;

export function YoutubeHome({ active, lib, api, header, play, menu, channel, search, back, app, news, feed }: ScreenProps & { news: readonly Video[]; feed: readonly FeedRow[] }) {
  const lang = useLanguage();
  const rev = useLibrary(lib, active);
  const seen = useSeen(lib, rev);
  const ph = usePanelHeader(header, -1);
  const last = useMemo(() => lib.history()[0]?.video, [rev]);
  const [like, setLike] = useState<{ to: Video; videos: Video[] } | null>(null);
  useEffect(() => {
    if (!active || !last || like?.to.id === last.id) return;
    let live = true;
    void api.related(last.id).then((videos) => live && setLike({ to: last, videos }), () => {});
    return () => {
      live = false;
    };
  }, [active, last?.id]);

  const rows = useMemo(() => {
    const history = lib.history();
    const all: Row[] = [
      { key: "going", label: tr("Continue watching"), videos: history.filter((s) => resumeAt(s)).slice(0, 20).map((s) => s.video) },
      { key: "new", label: tr("New from your channels"), videos: [...news] },
      { key: "later", label: tr("Watch later"), videos: lib.later() },
      { key: "like", label: like ? tr("Because you watched “{title}”", { title: like.to.title }) : "", videos: like?.videos.slice(0, 20) ?? [] },
      { key: "channels", label: tr("Your channels"), channels: lib.channels() },
      { key: "history", label: tr("History"), videos: history.slice(0, 40).map((s) => s.video) },
      ...feed.map((r, i): Row => ({ key: `feed:${i}`, label: tr(r.label), videos: r.videos })),
    ];
    return all.filter((r) => count(r) > 0);
  }, [rev, like, news, feed, lang]);

  const buttons = [
    { id: "search", label: tr("Search") },
    { id: "app", label: tr("Open the YouTube app") },
  ];
  const lastAt = useRef<Record<string, number>>({});
  const lens: RowLens = { bar: buttons.length, rows: rows.map((r) => ({ key: r.key, n: count(r) })), last: lastAt.current };
  const [picked, setPicked] = useState<RowFocus>(() => clampRows({ row: rows[0]?.key ?? BAR, i: 0 }, lens));
  const focus = clampRows(picked, lens);
  if (focus.row !== BAR) lastAt.current[focus.row] = focus.i;
  const at = rows.findIndex((r) => r.key === focus.row);
  const row = rows[at];
  const video = row?.videos?.[focus.i];
  const mine = active && ph.head === null;

  useOkHold(mine && !!video, () => video && play(video), () => video && menu(video));
  useKeys(active, (key, e) => {
    if (key === "ChannelDown" || key === "Search") return search();
    if (ph.key(key)) return;
    if (key === "Back") return back();
    if (key === "PlayPause" || key === "Play") return video && play(video);
    if (key === "Enter") {
      if (video || e.repeat) return;
      if (row?.channels) return channel(row.channels[focus.i]);
      return buttons[focus.i]?.id === "search" ? search() : app();
    }
    if (key !== "Left" && key !== "Right" && key !== "Up" && key !== "Down") return false;
    const next = stepRows(focus, key, lens);
    if (next === "header") ph.enter();
    else setPicked(next);
  });

  // Each row's place: a row of channels is lower than one of videos.
  let y = 0;
  const places = rows.map((r) => {
    const here = y;
    y += LABEL_H + (r.channels ? CARD.h : TILE.all) + GAP;
    return here;
  });
  const empty = !lib.channels().length;
  const channelAt = row?.channels?.[focus.i];
  return (
    <>
      {ph.view}
      {video ? (
        <InfoPanel x={PAD} y={150} w={1110} kicker={video.channel || "YouTube"} title={video.title} meta={factsOf(video)} />
      ) : (
        <InfoPanel
          x={PAD}
          y={150}
          w={1100}
          kicker="YouTube"
          title={channelAt ? channelAt.name : empty ? tr("No channels yet") : "YouTube"}
          meta={channelAt ? tr("OK shows its videos") : undefined}
          about={!channelAt && empty ? tr("Find one with Search and follow it, or choose this profile's channels in the family manager.") : undefined}
          lines={2}
        />
      )}
      <div class="yt-bar">
        <ButtonRow items={buttons} focusIndex={mine && focus.row === BAR ? focus.i : -1} />
      </div>
      <Scroller x={PAD} y={TOP} w={BLEED} h={1080 - TOP} axis="y" offset={at > 0 ? places[at] : 0}>
        {rows.map((r, k) => {
          if (k < at - 1 || k > Math.max(0, at) + 3) return null;
          const on = r.key === focus.row;
          const i = on ? focus.i : (lastAt.current[r.key] ?? 0);
          const [w, h, gap] = r.channels ? [CARD.w, CARD.h, CARD.gap] : [TILE.w, TILE.all, TILE.gap];
          const n = count(r);
          const from = Math.max(0, i - 3);
          return (
            <div key={r.key} class="yt-row" style={{ top: `${places[k]}px` }}>
              <RowLabel x={0} y={0} label={r.label} />
              <Scroller x={0} y={LABEL_H} w={BLEED} h={h} axis="x" offset={rowOffset(Math.min(i, n - 1), n, w + gap, PAGE_W + gap)}>
                {r.channels
                  ? r.channels.slice(from, i + 6).map((c, j) => <ListCard key={c.id} x={(from + j) * (w + gap)} y={0} w={w} h={h} frost={false} title={c.name} focused={mine && on && from + j === i} />)
                  : r.videos.slice(from, i + 6).map((v, j) => <VideoTile key={v.id} v={v} x={(from + j) * (w + gap)} y={0} seen={seen.get(v.id)} focused={mine && on && from + j === i} />)}
              </Scroller>
            </div>
          );
        })}
      </Scroller>
    </>
  );
}
