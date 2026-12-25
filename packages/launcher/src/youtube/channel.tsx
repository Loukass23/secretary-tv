// A channel: whether the profile follows it, and its videos, newest first.
import { tr, useKeys, useLanguage, useOkHold } from "@secretary/tv-kit";
import { BirdLoader, ButtonRow, InfoPanel } from "@secretary/tv-kit/src/glass/index.ts";
import { type Channel, uniqueVideos, type Video } from "@secretary/youtube";
import { useEffect, useRef, useState } from "preact/hooks";
import { usePanelHeader } from "../panel-header.tsx";
import { stepGrid } from "./nav.ts";
import { ago, CAPTION_H, factsOf, Grid, PAD, PAGE_W, type ScreenProps, useLibrary, useSeen, VideoTile } from "./parts.tsx";

const COLS = 4;
const GAP = 26;
const W = Math.floor((PAGE_W - (COLS - 1) * GAP) / COLS);
const STRIDE = Math.round((W * 9) / 16) + CAPTION_H + GAP;

export function ChannelScreen({ active, lib, api, header, play, menu, search, back, of }: ScreenProps & { of: { id: string; name: string } }) {
  useLanguage();
  const seen = useSeen(lib, useLibrary(lib, active));
  const ph = usePanelHeader(header, -1);
  const [got, setGot] = useState<{ channel: Channel; videos: Video[]; more?: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  /** -1: the button over the videos. */
  const [at, setAt] = useState(-1);
  const asking = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  useEffect(() => {
    setFailed(false);
    void api.channel(of.id).then(
      (p) => {
        if (!alive.current) return;
        setGot({ channel: p.channel, videos: p.items, more: p.more });
        if (p.channel.avatar) lib.setFace(of.id, p.channel.avatar);
        if (p.items.length) setAt((i) => (i < 0 ? 0 : i));
      },
      () => alive.current && setFailed(true),
    );
  }, [tries]);

  const videos = got?.videos ?? [];
  // The next page while the last rows of this one come into view.
  useEffect(() => {
    if (!got?.more || asking.current || at < videos.length - 2 * COLS) return;
    asking.current = true;
    void api
      .more(got.channel, got.more)
      .then(
        (p) => alive.current && setGot((g) => g && { ...g, videos: uniqueVideos([...g.videos, ...p.items]), more: p.more }),
        () => alive.current && setGot((g) => g && { ...g, more: undefined }),
      )
      .finally(() => (asking.current = false));
  }, [at, videos.length]);

  const name = got?.channel.name ?? of.name;
  const on = lib.follows(of.id);
  const video = videos[at];
  const mine = active && ph.head === null;
  useOkHold(mine && !!video, () => video && play(video), () => video && menu(video));
  useKeys(active, (key, e) => {
    if (key === "ChannelDown" || key === "Search") return search();
    if (ph.key(key)) return;
    if (key === "Back") return back();
    if (key === "PlayPause" || key === "Play") return video && play(video);
    if (key === "Enter") {
      if (video || e.repeat) return;
      return failed ? setTries((n) => n + 1) : lib.follow({ id: of.id, name }, !on);
    }
    if (key !== "Left" && key !== "Right" && key !== "Up" && key !== "Down") return false;
    if (at < 0) {
      if (key === "Up") ph.enter();
      else if (key === "Down" && videos.length) setAt(0);
      return;
    }
    const next = stepGrid(at, key, videos.length, COLS);
    setAt(next === "up" ? -1 : next);
  });

  return (
    <>
      {ph.view}
      <span class="yt-face">{got?.channel.avatar ? <img src={got.channel.avatar} alt="" decoding="async" /> : name.slice(0, 1)}</span>
      <InfoPanel
        x={PAD + 140}
        y={150}
        w={1060}
        kicker={video ? name : tr("Channel")}
        title={video ? video.title : failed ? tr("YouTube is not answering") : name}
        meta={video ? factsOf(video) : [got?.channel.handle ?? "", got?.channel.subscribers ?? ""]}
      />
      <div class="yt-bar">
        <ButtonRow items={[{ id: "do", label: failed ? tr("Try again") : on ? tr("Unfollow") : tr("Follow"), primary: !on }]} focusIndex={mine && at < 0 ? 0 : -1} />
      </div>
      {!got && !failed && <BirdLoader />}
      <Grid
        x={PAD}
        y={300}
        w={PAGE_W}
        n={videos.length}
        cols={COLS}
        stride={STRIDE}
        at={Math.max(0, at)}
        tile={(i) => <VideoTile key={videos[i].id} v={videos[i]} x={(i % COLS) * (W + GAP)} y={Math.floor(i / COLS) * STRIDE} w={W} line={[videos[i].views, videos[i].when ?? (videos[i].at ? ago(videos[i].at) : "")].filter(Boolean).join(" · ")} seen={seen.get(videos[i].id)} focused={mine && i === at} />}
      />
    </>
  );
}
