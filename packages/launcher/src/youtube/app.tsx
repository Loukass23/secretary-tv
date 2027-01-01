// YouTube inside Secretary (docs/youtube.md, "The screens"): its parts, under one line of tabs (tabs.tsx), and over them a
// channel's page, the choice of its group and the player. A screen left for another keeps its place, so Back comes down on the
// video it was opened from.
import { currentLang, isAndroid, tr, useKeys } from "@secretary/tv-kit";
import { waiting } from "@secretary/catalog-kit/src/lib/waits.ts";
import { MENU, Menu } from "@secretary/tv-kit/src/glass/index.ts";
import type { FeedRow, Subscription, Video } from "@secretary/youtube";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { type PanelHeader, usePanelHeader } from "../panel-header.tsx";
import { networkApi, type YoutubeApi } from "./api.ts";
import { ChannelScreen } from "./channel.tsx";
import { Channels } from "./channels.tsx";
import { GroupScreen } from "./group.tsx";
import { ImportScreen } from "./import.tsx";
import { YoutubeHome } from "./home.tsx";
import type { Library } from "./library.ts";
import { type ChannelLine, channelMenu, type VideoLine, videoMenu } from "./menu.ts";
import type { ScreenProps } from "./parts.tsx";
import { createYoutubePlayer, linkFor, type OpenLink, type YoutubeEvents, type YoutubePlayer } from "./player.ts";
import { YoutubeSearch } from "./search.tsx";
import { isTab, type Tab, TabLine, TABS } from "./tabs.tsx";
import { type PlayerHandle, WatchScreen } from "./watch.tsx";
import "./youtube.css";

/** Over the parts. */
type Over = { on: "channel"; id: string; name: string } | { on: "group"; of: Subscription } | { on: "import" } | { on: "watch"; video: Video };
export type Place = { on: "home" | "channels" } | { on: "search"; text?: string } | Over;

export interface YoutubeAppProps {
  lib: Library;
  header: PanelHeader;
  /** The new videos of the channels followed, without the quiet ones', and all there are, for each channel's newest. */
  news: readonly Video[];
  videos: readonly Video[];
  /** The shelves of a Google sign-in, or what is popular. */
  feed: readonly FeedRow[];
  /** Not on show yet: only the player is made, so that a first video starts sooner. */
  ahead?: boolean;
  /** What it opens on; the home without it. */
  open?: Place;
  /** The hosted player page; empty: videos play in the YouTube app. */
  playerUrl: string;
  /** YouTube's own app, on a video or as it opens. */
  onApp(id?: string): void;
  /** A video is on, with the whole screen. */
  onWatching(on: boolean): void;
  flash(msg: string): void;
  onClose(): void;
  /** The microphone key over a video, which waits meanwhile: Secretary's assistant. Absent where the device hears nothing. */
  onVoice?(): void;
  /** The assistant is over YouTube and has the remote. */
  talking?: boolean;
  /** The workbench's make-believe YouTube and player. */
  api?: YoutubeApi;
  link?: (host: HTMLElement) => OpenLink;
}

/** Screens kept under the one on show. */
const DEEP = 6;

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

/** The part under the remote on the tabs shows once the remote rests: going past one does not build it. */
const TAB_REST_MS = 180;

function Screens({ lib, header, news, videos, feed, open, onApp, onWatching, flash, onClose, onVoice, talking = false, api: given, plays, player }: YoutubeAppProps & { plays: boolean; player: PlayerHandle }) {
  const api = useMemo(() => given ?? networkApi(), [given]);
  const n = useRef(0);
  // A video or a channel opened from Secretary's home has no part under it: Back goes home from there.
  const [tab, setTab] = useState<Tab | null>(() => (!open ? "home" : isTab(open.on) ? open.on : null));
  const [built, setBuilt] = useState<readonly Tab[]>(tab ? [tab] : []);
  const [stack, setStack] = useState<{ key: number; place: Over }[]>(() => (open && !isTab(open.on) ? [{ key: 0, place: open as Over }] : []));
  const now = useRef({ tab, stack });
  now.current = { tab, stack };
  // Asked for something else while it is open, by a phone: over what is there, or in place of the video that plays.
  const asked = useRef(open);
  useEffect(() => {
    if (!open || open === asked.current) return;
    asked.current = open;
    if (isTab(open.on)) into(open.on);
    else go(open as Over);
  }, [open]);
  /** The tab the remote is on, or null while it is in the part itself. */
  const [onTabs, setOnTabs] = useState<Tab | null>(null);
  const ph = usePanelHeader(header, -1);

  const show = (t: Tab) => {
    setTab(t);
    setBuilt((b) => (b.includes(t) ? b : [...b, t]));
  };
  const into = (t: Tab) => {
    show(t);
    setStack([]);
    setOnTabs(null);
  };
  useEffect(() => {
    if (!onTabs || onTabs === tab) return;
    const rest = setTimeout(() => show(onTabs), TAB_REST_MS);
    return () => clearTimeout(rest);
  }, [onTabs]);
  const go = (place: Over) =>
    setStack((s) => {
      // The player is never kept under another screen: the video would run on there.
      const under = s.filter((x) => x.place.on !== "watch");
      return [...under.slice(-DEEP), { key: ++n.current, place }];
    });
  const back = () => {
    const { tab, stack } = now.current;
    if (stack.length > (tab ? 0 : 1)) setStack((s) => s.slice(0, -1));
    else if (tab && tab !== "home" && !stack.length) into("home");
    else onClose();
  };
  const top = stack[stack.length - 1];
  const watching = top?.place.on === "watch";

  useEffect(() => {
    onWatching(watching);
    return () => onWatching(false);
  }, [watching]);

  const [menu, setMenu] = useState<{ title: string; lines(): readonly (VideoLine | ChannelLine)[]; at: number } | null>(null);
  const act: Omit<ScreenProps, "active"> = {
    lib,
    api,
    header,
    play: (v) => (plays ? go({ on: "watch", video: v }) : onApp(v.id)),
    menu: (v) => setMenu({ title: v.title, lines: () => videoMenu(v, lib, act), at: 0 }),
    channel: (c) => go({ on: "channel", id: c.id, name: c.name }),
    channelMenu: (c) => setMenu({ title: c.name, lines: () => channelMenu(c, lib, { group: (of) => go({ on: "group", of }) }), at: 0 }),
    search: () => into("search"),
    back,
    app: onApp,
  };

  const lines = menu?.lines() ?? [];
  const run = (line: (typeof lines)[number] | undefined) => {
    const said = line?.run();
    if (said) flash(said);
  };
  useKeys(menu !== null, (key, e) => {
    if (!menu) return;
    if (key === "Back" || key === "Left") return setMenu(null);
    if (key === "Up" || key === "Down") return setMenu({ ...menu, at: Math.max(0, Math.min(lines.length - 1, menu.at + (key === "Down" ? 1 : -1))) });
    // The OK that opened it is still held.
    if (key !== "Enter" || e.repeat) return;
    setMenu(null);
    run(lines[menu.at]);
  });
  useKeys(!menu && !talking && !top && onTabs !== null, (key) => {
    if (!onTabs || ph.key(key)) return;
    if (key === "Back") return back();
    if (key === "Up") return ph.enter();
    if (key === "Down" || key === "Enter") return into(onTabs);
    if (key === "ChannelDown" || key === "Search") return into("search");
    if (key !== "Left" && key !== "Right") return false;
    const next = TABS[TABS.indexOf(onTabs) + (key === "Right" ? 1 : -1)];
    if (next) setOnTabs(next);
  });

  // The microphone key: over a video it is the assistant's, and the video waits for it; elsewhere it searches YouTube, but
  // for the parts that have a field of their own.
  const [asks, setAsks] = useState(0);
  const waits = useMemo(waiting, []);
  useEffect(() => {
    const p = player.now();
    if (!talking && p && waits.release(p.isPlaying())) p.play();
  }, [talking]);
  useKeys(Boolean(onVoice) && !menu && !talking, (key) => {
    if (key !== "SearchVoice" || top?.place.on === "group" || (!top && tab === "search" && !onTabs)) return false;
    if (!watching) {
      into("search");
      return setAsks((n) => n + 1);
    }
    const p = player.now();
    if (waits.hold(p?.isPlaying() ?? false)) p?.pause();
    onVoice?.();
  });

  const part = { ...act, up: () => setOnTabs(now.current.tab) };
  return (
    <>
      {tab && (
        <div class="yt-screen" style={top ? { display: "none" } : undefined}>
          {ph.view}
          <TabLine tab={onTabs ?? tab} focused={onTabs !== null && ph.head === null} />
          {built.map((t) => {
            const active = t === tab && !top && !menu && !talking && onTabs === null;
            return (
              <div key={t} class="yt-screen" style={t === tab ? undefined : { display: "none" }}>
                {t === "home" ? (
                  <YoutubeHome {...part} active={active} news={news} feed={feed} />
                ) : t === "channels" ? (
                  <Channels {...part} active={active} videos={videos} bring={() => go({ on: "import" })} />
                ) : (
                  <YoutubeSearch {...part} active={active} initial={open?.on === "search" ? open.text : undefined} voice={asks} />
                )}
              </div>
            );
          })}
        </div>
      )}
      {stack.map(({ key, place }) => {
        const active = key === top.key && !menu && !talking;
        return (
          <div key={key} class="yt-screen" style={key === top.key ? undefined : { display: "none" }}>
            {place.on === "channel" ? (
              <ChannelScreen {...act} active={active} of={place} />
            ) : place.on === "group" ? (
              <GroupScreen {...act} active={active} of={place.of} flash={flash} />
            ) : place.on === "import" ? (
              <ImportScreen {...act} active={active} flash={flash} />
            ) : (
              <WatchScreen {...act} active={active} video={place.video} player={player} flash={flash} />
            )}
          </div>
        );
      })}
      {menu && <Menu x={(1920 - MENU.w) / 2} y={300} title={menu.title} lines={lines} at={menu.at} />}
    </>
  );
}
