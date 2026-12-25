// YouTube inside Secretary (docs/youtube.md, "The screens"): home, search, channels and the player, one over the other. A
// screen left for another keeps its place, so Back comes down on the video it was opened from.
import { currentLang, isAndroid, tr, useKeys } from "@secretary/tv-kit";
import { Glass } from "@secretary/tv-kit/src/glass/index.ts";
import type { FeedRow, Video } from "@secretary/youtube";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { PanelHeader } from "../panel-header.tsx";
import { networkApi, type YoutubeApi } from "./api.ts";
import { ChannelScreen } from "./channel.tsx";
import { YoutubeHome } from "./home.tsx";
import type { Library } from "./library.ts";
import type { ScreenProps } from "./parts.tsx";
import { createYoutubePlayer, linkFor, type OpenLink, type YoutubeEvents, type YoutubePlayer } from "./player.ts";
import { YoutubeSearch } from "./search.tsx";
import { type PlayerHandle, WatchScreen } from "./watch.tsx";
import "./youtube.css";

export type Place = { on: "home" } | { on: "search"; text?: string } | { on: "channel"; id: string; name: string } | { on: "watch"; video: Video };

export interface YoutubeAppProps {
  lib: Library;
  header: PanelHeader;
  /** The newest videos of the channels followed. */
  news: readonly Video[];
  /** The shelves of a Google sign-in, or what is popular. */
  feed: readonly FeedRow[];
  /** Not on show yet: only the player is made, so that a first video starts sooner. */
  ahead?: boolean;
  /** What it opens on; the home without it. */
  open?: Place;
  /** The hosted player page; empty: videos play in the YouTube app. */
  playerUrl: string;
  desk?: string;
  /** YouTube's own app, on a video or as it opens. */
  onApp(id?: string): void;
  /** A video is on, with the whole screen. */
  onWatching(on: boolean): void;
  flash(msg: string): void;
  onClose(): void;
  /** The workbench's make-believe YouTube and player. */
  api?: YoutubeApi;
  link?: (host: HTMLElement) => OpenLink;
}

/** Screens kept under the one on show. */
const DEEP = 6;
const MENU_W = 560;
const LINE = 76;

/** Making YouTube's player holds the page up for half a second on a TV: it waits until the remote has rested this long. */
const REST_MS = 1_000;

/** The one player for as long as YouTube is open, under its screens. */
export default function YoutubeApp(props: YoutubeAppProps) {
  const { ahead, playerUrl, link, onWatching } = props;
  const host = useRef<HTMLDivElement>(null);
  const made = useRef<YoutubePlayer | null>(null);
  const hears = useRef<YoutubeEvents | null>(null);
  const plays = Boolean(playerUrl || link);
  const player = useMemo<PlayerHandle>(
    () => ({
      get: () =>
        (made.current ??= createYoutubePlayer(
          {
            onTime: (p, d) => hears.current?.onTime(p, d),
            onPlaying: (p) => hears.current?.onPlaying(p),
            onBuffering: (b) => hears.current?.onBuffering(b),
            onEnded: () => hears.current?.onEnded(),
            onFailed: (w) => hears.current?.onFailed(w),
          },
          link ? link(host.current!) : linkFor(host.current!, playerUrl),
        )),
      now: () => made.current,
      listen: (e) => void (hears.current = e),
      drop() {
        made.current?.close();
        made.current = null;
      },
    }),
    [],
  );
  useEffect(() => {
    if (!plays) return;
    let rest: ReturnType<typeof setTimeout>;
    const wait = () => {
      clearTimeout(rest);
      rest = setTimeout(() => {
        window.removeEventListener("keydown", wait);
        player.get().warm(currentLang());
      }, REST_MS);
    };
    window.addEventListener("keydown", wait);
    wait();
    return () => {
      clearTimeout(rest);
      window.removeEventListener("keydown", wait);
      player.drop();
    };
  }, []);

  const [watching, setWatching] = useState(false);
  const watch = useCallback((on: boolean) => {
    setWatching(on);
    onWatching(on);
    // On Android the video is under Secretary's page, which lets it through.
    document.documentElement.classList.toggle("yt-behind", on && isAndroid());
  }, []);
  return (
    <div class={`yt-app${watching ? " is-watching" : ""}`}>
      <div ref={host} class="yt-host" />
      {!ahead && <Screens {...props} plays={plays} player={player} onWatching={watch} />}
    </div>
  );
}

function Screens({ lib, header, news, feed, open, desk, onApp, onWatching, flash, onClose, api: given, plays, player }: YoutubeAppProps & { plays: boolean; player: PlayerHandle }) {
  const api = useMemo(() => given ?? networkApi(), [given]);
  const n = useRef(0);
  const [stack, setStack] = useState<{ key: number; place: Place }[]>(() => [{ key: 0, place: open ?? { on: "home" } }]);
  const stackNow = useRef(stack);
  stackNow.current = stack;
  const go = (place: Place) =>
    setStack((s) => {
      // The player is never kept under another screen: the video would run on there.
      const under = s.filter((x) => x.place.on !== "watch");
      return [...under.slice(-DEEP), { key: ++n.current, place }];
    });
  const back = () => (stackNow.current.length > 1 ? setStack((s) => s.slice(0, -1)) : onClose());
  const top = stack[stack.length - 1];
  const watching = top.place.on === "watch";

  useEffect(() => {
    onWatching(watching);
    return () => onWatching(false);
  }, [watching]);

  const [menu, setMenu] = useState<{ v: Video; at: number } | null>(null);
  const act: Omit<ScreenProps, "active"> = {
    lib,
    api,
    header,
    play: (v) => (plays ? go({ on: "watch", video: v }) : onApp(v.id)),
    menu: (v) => setMenu({ v, at: 0 }),
    channel: (c) => go({ on: "channel", id: c.id, name: c.name }),
    search: () => top.place.on !== "search" && go({ on: "search" }),
    back,
    app: onApp,
  };

  const lines = menu ? videoMenu(menu.v, lib, act) : [];
  useKeys(menu !== null, (key, e) => {
    if (!menu) return;
    if (key === "Back" || key === "Left") return setMenu(null);
    if (key === "Up" || key === "Down") return setMenu({ ...menu, at: Math.max(0, Math.min(lines.length - 1, menu.at + (key === "Down" ? 1 : -1))) });
    // The OK that opened it is still held.
    if (key !== "Enter" || e.repeat) return;
    setMenu(null);
    lines[menu.at]?.run();
  });

  return (
    <>
      {stack.map(({ key, place }) => {
        const active = key === top.key && !menu;
        return (
          <div key={key} class="yt-screen" style={key === top.key ? undefined : { display: "none" }}>
            {place.on === "home" ? (
              <YoutubeHome {...act} active={active} news={news} feed={feed} />
            ) : place.on === "search" ? (
              <YoutubeSearch {...act} active={active} desk={desk} initial={place.text} />
            ) : place.on === "channel" ? (
              <ChannelScreen {...act} active={active} of={place} />
            ) : (
              <WatchScreen {...act} active={active} video={place.video} player={player} flash={flash} />
            )}
          </div>
        );
      })}
      {menu && (
        <Glass x={(1920 - MENU_W) / 2} y={300} w={MENU_W} h={100 + lines.length * LINE} class="nest-menu nest-style yt-menu">
          <span class="nest-kicker nest-style-head">{menu.v.title}</span>
          {lines.map((l, i) => (
            <span key={l.label} class={`nest-menu-item${menu.at === i ? " is-focus" : ""}`} style={{ top: `${80 + i * LINE}px` }}>
              {l.label}
            </span>
          ))}
        </Glass>
      )}
    </>
  );
}

function videoMenu(v: Video, lib: Library, act: Omit<ScreenProps, "active">): { label: string; run(): void }[] {
  const later = lib.isLater(v.id);
  const of = v.channelId ? { id: v.channelId, name: v.channel } : null;
  const follows = !!of && lib.follows(of.id);
  return [
    { label: later ? tr("Remove from Watch later") : tr("Watch later"), run: () => lib.setLater(v, !later) },
    ...(of
      ? [
          { label: tr("Go to the channel"), run: () => act.channel(of) },
          { label: follows ? tr("Unfollow the channel") : tr("Follow the channel"), run: () => lib.follow(of, !follows) },
        ]
      : []),
    ...(lib.history().some((s) => s.video.id === v.id) ? [{ label: tr("Remove from the history"), run: () => lib.forget(v.id) }] : []),
    { label: tr("Open in the YouTube app"), run: () => act.app(v.id) },
  ];
}
