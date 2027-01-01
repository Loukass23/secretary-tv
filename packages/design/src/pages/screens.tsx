// The real screens on fixture data: Nest's home (launcher/src/home.tsx) with its own remote navigation
// (nest-nav.ts), and the catalog home (catalog-kit/src/ui/Home.tsx), which handles its own keys.
import { loadSettings, onSettings, type DashboardSettings, DEFAULT_SETTINGS, type SettingTab } from "@secretary/catalog-kit/src/lib/settings.ts";
import { HubOverlay } from "@secretary/catalog-kit/src/ui/HubOverlay.tsx";
import type { VNode } from "preact";
import { nightLayer } from "@secretary/catalog-kit/src/lib/night.ts";
import { filmLevel, nightNow, nightSaid, pressMode } from "@secretary/catalog-kit/src/lib/nightswitch.ts";
import { ControlCentre, setNowPlaying } from "@secretary/catalog-kit/src/ui/ControlCentre.tsx";
import { SagaTimeline } from "@secretary/catalog-kit/src/ui/SagaTimeline.tsx";
import { PlayerView } from "@secretary/catalog-kit/src/ui/PlayerView.tsx";
import { CURATED_SAGAS } from "@secretary/catalog-kit/src/lib/sagas.ts";
import { addons } from "@secretary/catalog-kit/src/lib/plugins.ts";
import { captionsAnswer, episodes, failOne, fakeParty, fakeShell, fakeTv, HEAVY, keepSegments, press, showTitle, slowLink, SOURCES, SUBTITLES, videoAnswer } from "../player.ts";
import { NuvioFolder } from "@secretary/catalog-kit/src/ui/NuvioFolder.tsx";
import { Profiles, SignIn } from "@secretary/launcher/src/account.tsx";
import { ProfilePage } from "@secretary/launcher/src/profile.tsx";
import { WatchTogether } from "@secretary/launcher/src/party.tsx";
import type { Stream } from "@secretary/catalog-kit/src/lib/streams.ts";
import type { CatalogType } from "@secretary/catalog-kit/src/lib/types.ts";
import { Home as CatalogHome } from "@secretary/catalog-kit/src/ui/Home.tsx";
import { Detail } from "@secretary/catalog-kit/src/ui/Detail.tsx";
import type { StreamClient } from "@secretary/catalog-kit/src/lib/streams.ts";
import type { Title } from "@secretary/catalog-kit/src/lib/types.ts";
import "@secretary/catalog-kit/src/style.css";
import { stepTitleMenu, titleMenu } from "@secretary/catalog-kit/src/lib/titlemenu.ts";
import { currentLang, tr, useKeys, useLanguage, useButtonHold, useOkHold, type Focus as GridFocus } from "@secretary/tv-kit";
import { Glass, GlassRoot, glowImage, TINTS } from "@secretary/tv-kit/src/glass/index.ts";
import { setWaveLevel } from "@secretary/tv-kit/src/glass/VoiceWave.tsx";
import { type CardStyle, openStyleMenu, type StyleMenu, stepStyleMenu } from "@secretary/launcher/src/card-style.ts";
import { applyOrder, keepOrder, moveKey } from "@secretary/catalog-kit/src/lib/home/order.ts";
import { expands, ownAt, type OwnLine, type RowColumn, rowLayout, targetAt } from "@secretary/launcher/src/cards.tsx";
import { type ContinueTab, follow } from "@secretary/launcher/src/continue-card.ts";
import { APPS_ACROSS, type ShelfItem } from "@secretary/launcher/src/shelf.ts";
import { HEADER_ITEMS, HEADER_KIDS, HEADER_ORDER, headerButtons, type MoonView, Home as NestHome, type TileMenu } from "@secretary/launcher/src/home.tsx";
import { MoodPanel } from "@secretary/launcher/src/mood.tsx";
import { activeMood, allMoods, setActiveMood } from "@secretary/launcher/src/moods.ts";
import { setLightFx } from "@secretary/launcher/src/light-fx.ts";
import { accountsPart } from "@secretary/launcher/src/accounts-settings.tsx";
import { smartThingsPart } from "@secretary/launcher/src/smartthings-settings.tsx";
import type { HostHeader } from "@secretary/catalog-kit/src/host.ts";


import { fakeSpeech, SENTENCE, speakSlowly, TITLE_SAID } from "../speech.ts";
import { type ConversationFocus, dockItemCount, stepConversation } from "@secretary/launcher/src/conversation-nav.ts";
import { AssistantDock, ConversationOverlay } from "@secretary/launcher/src/conversation.tsx";
import { statusForInteraction, tailorAssistant } from "@secretary/launcher/src/assistant-context.ts";

import { ABOVE, enter, type Focus, HEADER_LIGHTS, HEADER_NIGHT, HEADER_PROFILE, type Layout, leave, step } from "@secretary/launcher/src/nest-nav.ts";

import "@secretary/launcher/src/style.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Art } from "../art.ts";
import type { PageProps } from "../app.tsx";
import { SearchScreen } from "@secretary/launcher/src/search.tsx";
import YoutubeApp, { type Place } from "@secretary/launcher/src/youtube/app.tsx";
import { cardRows, halfwayVideoItem, youtubeCard } from "@secretary/launcher/src/youtube/card-rows.ts";
import { isGoing } from "@secretary/launcher/src/youtube/library.ts";
import { videoMenu } from "@secretary/launcher/src/youtube/menu.ts";
import { youtubePart } from "@secretary/launcher/src/youtube/settings.tsx";
import { setPhoneState } from "@secretary/launcher/src/phone.ts";
import { phonesPart } from "@secretary/launcher/src/phone-settings.tsx";
import { updatesPart } from "@secretary/launcher/src/updates-settings.tsx";
import { updatesFixture } from "../updates.ts";
import { fakePlayer, youtubeFixture, youtubeLibrary, youtubeNewest, youtubeVideos } from "../youtube.ts";
import { allAppsFixture, ASK_ANSWER, ASK_IDLE, askConversationFixture, catalogRows, childRow, FOLDER_FIXTURE, folderAnswer, LIGHT_DEVICES, LIGHT_SCENES, LIGHTS_API, longRow, nestColumns, RECENT_SEARCHES, sagaFixture, searchFixture, searchOffline, SETTINGS_APPS, SETTINGS_FIXTURE, shelfFixture, smartThingsFixture } from "../fixtures.ts";

/** Nest home is the row; Nest assistant has the assistant under the cards focused; Nest chat is the full-screen one. */
/** Secretary's screens: its home (with the assistant and the chat), then the catalog pages it opens inside itself. */
export const SCREENS = [
  "Home",
  "Home · assistant",
  "Home · chat",
  "Home · mood strip",
  "Home · night mode",
  "Home · all apps",
  "Home · apps below",
  "Home · long row",
  "Home · child",
  "Mood",
  "Cinema",
  "Shows",
  "Anime",
  "Film page",
  "Show page",
  "Film page · slim",
  "Film page · offline",
  "Show page · blur",
  "Show page · hide",
  "Search",
  "Search · results",
  "Search · offline",
  "Settings",
  "Settings · picture",
  "Settings · sources",
  "Settings · home screen",
  "Settings · appearance",
  "Settings · automation",
  "Player · paused",
  "Player · paused, sound",
  "Player · picture",
  "YouTube",
  "YouTube · new",
  "YouTube · search",
  "YouTube · channels",
  "YouTube · group",
  "YouTube · import",
  "YouTube · channel",
  "YouTube · player",
  "Settings · accounts",
  "Player · buttons",
  "Player · subtitles",
  "Control centre",
  "Player · intro",
  "Player · up next",
  "Player · together",
  "Film page · sources",
  "Timeline",
  "Timeline · our own",
  "Folder",
  "Profile",
  "Who's watching",
  "Watch together",
  "Settings · system",
  "Search · phone here",
  "Phone app",
  "Sign in",
  "Home · speaking",
  "Player · speaking",
  "Search · speaking",
] as const;

/** Settings' look rows, shared with the toolbar: a change in either shows in both (catalog-kit applyLook). */
type Look = DashboardSettings["general"];
const SETTINGS_TABS: Record<string, SettingTab> = {
  "Settings · picture": "Picture and sound",
  "Settings · sources": "Sources",
  "Settings · home screen": "Home screen",
  "Settings · appearance": "Appearance",
  "Settings · automation": "Automation",
  "Settings · accounts": "Accounts",
  "Settings · system": "System",
};

/** The avatar's menu, as app.tsx has it; of the themes, the longest line. */
const menuLines = () => [tr("Switch profile"), tr("TV settings"), tr("Theme: automatic (Daylight 7–19h)"), `🔇 ${tr("Spoken replies: off")}`];
const CATALOG: Record<string, CatalogType> = { Cinema: "movie", Shows: "series", Anime: "anime" };

export function ScreensPage(props: PageProps & { art: Art; screen: number; look: Omit<Look, "bootAnimation" | "clockFormat" | "language">; onLook(g: Look): void }) {
  const name = SCREENS[props.screen] ?? SCREENS[0];
  const type = CATALOG[name];
  if (name.startsWith("Settings")) return <SettingsPage key={name} tab={SETTINGS_TABS[name] ?? "Playback"} look={props.look} onLook={props.onLook} />;
  if (name.startsWith("Search")) return <SearchPage key={name} {...props} results={name !== "Search" && name !== "Search · speaking"} offline={name === "Search · offline"} phone={name === "Search · phone here"} speaking={name === "Search · speaking"} />;
  if (name === "Phone app") return <PhoneApp />;
  if (name.startsWith("YouTube")) return <YoutubePage key={name} {...props} name={name} />;
  if (name === "Control centre") return <OverVideo art={props.art} />;
  if (name === "Player · speaking") return <SpeakingOverFilm key={name} {...props} />;
  if (name.startsWith("Player")) return <Playing key={name} art={props.art} name={name} />;
  if (name === "Timeline · our own") return <OwnSagas art={props.art} />;
  if (name === "Timeline") return <SagaTimeline collection={sagaFixture(props.art)} active onOpenTitle={noop} onStateChange={noop} onBack={noop} />;
  if (name === "Folder") return <Folder art={props.art} />;
  if (name === "Profile" || name === "Who's watching" || name === "Watch together" || name === "Sign in") return <People key={name} {...props} name={name} />;
  if (name === "Mood") return <Lights {...props} />;
  if (name.includes("page")) return <DetailScreen key={name} variant={name} art={props.art} />;
  if (type) return <Catalog key={type} type={type} art={props.art} />;
  return <Nest key={name} {...props} nightSettings={(close) => <SettingsPage tab="Appearance" item="night.mode" onClose={close} look={props.look} onLook={props.onLook} />} start={HOME_START[name] ?? "row"} row={name === "Home · long row" ? longRow : name === "Home · child" ? childRow : nestColumns} child={name === "Home · child"} below={name === "Home · apps below"} speaking={name === "Home · speaking"} />;
}

/** What the assistant shows while an Android remote listens (launcher app.tsx, `hearRemote`), from a make-believe voice. */
function useSpeaking(on: boolean) {
  const [now, setNow] = useState({ phase: "off" as "off" | "opening" | "listening" | "asking", said: "", loud: false });
  const lang = useLanguage();
  useEffect(() => {
    if (!on) return;
    let stop = () => {};
    let again: ReturnType<typeof setTimeout>;
    const start = () => {
      setNow({ phase: "opening", said: "", loud: false });
      stop = speakSlowly(SENTENCE[lang], (what, text, level) => {
        if (what === "level") return setWaveLevel(level), setNow((n) => (n.loud ? n : { ...n, loud: true }));
        if (what === "ready") return setNow({ phase: "listening", said: "", loud: false });
        if (what === "words") return setNow({ phase: "listening", said: text, loud: true });
        setWaveLevel(null);
        setNow({ phase: "asking", said: text, loud: false });
        again = setTimeout(start, 3500);
      });
    };
    start();
    return () => {
      stop();
      clearTimeout(again);
      setWaveLevel(null);
      setNow({ phase: "off", said: "", loud: false });
    };
  }, [on, lang]);
  const listening = now.phase === "opening" || now.phase === "listening";
  const asking = now.phase === "asking";
  return {
    listening,
    asking,
    said: listening ? now.said : "",
    prompt: asking ? now.said : undefined,
    wave: listening ? ("listening" as const) : asking ? ("thinking" as const) : ("idle" as const),
    status: statusForInteraction({ listening, opening: now.phase === "opening", hearing: now.loud, transcribing: false, asking, speaking: false }),
  };
}

const REMOTE_MIC = { hasMic: true, roomMic: false, bluetooth: false };

/** The microphone key over a film: it waits, the assistant listens over it, and Back (Escape) lets it go on. F6 is the key. */
function SpeakingOverFilm({ art, mode, theme }: PageProps & { art: Art }) {
  const [open, setOpen] = useState(true);
  const talk = useSpeaking(open);
  useKeys(open, (key) => key === "Back" && setOpen(false));
  return (
    <>
      <Playing art={art} name="Player · speaking" onVoice={() => setOpen(true)} talking={open} />
      {open && <div style={{ position: "absolute", inset: 0, zIndex: 80, pointerEvents: "none" }}>
        <GlassRoot mode={mode} class={theme === "day" ? "nest sg-day" : "nest"}>
          <ConversationOverlay
            open
            turns={[]}
            wave={talk.wave}
            status={talk.status}
            listening={talk.listening}
            asking={talk.asking}
            said={talk.said}
            pendingPrompt={talk.prompt}
            tailored={tailorAssistant({ screen: "home", userName: "Robin", hasContinue: true }, null)}
            focus={{ zone: "controls", i: 0 }}
            audio={REMOTE_MIC}
            speakOn
            canSpeak
            canListen
          />
        </GlassRoot>
      </div>}
    </>
  );
}

const NO_APPS: ShelfItem[] = [];
type HomeStart = "row" | "ask" | "chat" | "moods" | "apps" | "night";
const HOME_START: Record<string, HomeStart> = { "Home · chat": "chat", "Home · assistant": "ask", "Home · mood strip": "moods", "Home · all apps": "apps", "Home · night mode": "night" };

/** Night mode as this browser keeps it, with its layer, and the header's moon: OK is the next mode, held it is `onHold` (launcher app.tsx). */
function useNight(say: (text: string) => void = noop, onHold: () => void = noop) {
  const [settings, setSettings] = useState(loadSettings);
  useEffect(() => onSettings(setSettings), []);
  const { on, level } = nightNow(settings.night);
  const layer = (film: boolean) => <i class="nest-dim" style={{ position: "absolute", inset: 0, zIndex: 90, pointerEvents: "none", transition: "opacity 600ms linear", ...nightLayer(film ? filmLevel(settings.night) : level, on && (!film || settings.night.films) ? settings.night.warm : "off") }} />;
  const hold = useButtonHold(() => {
    pressMode(1);
    say(nightSaid());
  }, onHold);
  const moon: MoonView = { mode: settings.night.mode, on };
  return { settings, moon, press: () => hold.down(), layer };
}

function Nest({ mode, theme, backdrop, art, start, row, child, below, speaking, nightSettings: settingsPage }: PageProps & { nightSettings(close: () => void): VNode; art: Art; start: HomeStart; row: typeof nestColumns; child: boolean; below: boolean; speaking: boolean }) {
  // The card styles live in this page only: the TV keeps its own (nest.cardStyles).
  const [styles, setStyles] = useState<Record<string, CardStyle>>({});
  const [styleMenu, setStyleMenu] = useState<StyleMenu | null>(null);
  const shown = styleMenu ? { ...styles, [styleMenu.key]: styleMenu.style } : styles;
  // Move mode, as on the TV (long OK, then Left and Right): the order lives in this page only.
  const [order, setOrder] = useState<string[]>([]);
  const [moving, setMoving] = useState<{ key: string; orig: string[] } | null>(null);
  // The folded cards' covers move on every 6 s here (every few minutes on the TV), to show how they change.
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTurn((n) => n + 1), 6000);
    return () => clearInterval(t);
  }, []);
  const talk = useSpeaking(speaking);
  const [said, setSaid] = useToast();
  // The YouTube card's videos and the titles in progress: their menus (a long OK on a tile of an opened card) act on them.
  const lib = useMemo(() => youtubeLibrary(false, art), [art]);
  const [rev, setRev] = useState(0);
  useEffect(() => lib.onChange(() => setRev((n) => n + 1)), [lib]);
  const [gone, setGone] = useState<string[]>([]);
  const takeOff = (name: string) => setGone((l) => [...l, name]);
  const [played, setPlayed] = useState<string[]>([]);
  const [tab, setTab] = useState<ContinueTab>("all");
  const [tileMenu, setTileMenu] = useState<{ menu: TileMenu; own?: readonly OwnLine[] } | null>(null);
  const base = useMemo(() => {
    const youtube = youtubeCard(cardRows({ history: lib.history(), news: youtubeVideos(art, 0, 12), later: lib.later(), feed: [{ label: "Popular on YouTube", videos: youtubeVideos(art, 12, 8) }] }), {
      watch: (v) => setSaid(v ? `Plays: ${v.title}` : "Secretary's YouTube"),
      lines: (v) => videoMenu(v, lib, { channel: (c) => setSaid(`Channel: ${c.name}`), app: () => setSaid("YouTube app") }),
    }, !child);
    const videos = lib.history().filter(isGoing).map(halfwayVideoItem);
    const cards = row(art, shown, turn, { youtube, gone, leave: takeOff, videos: videos.filter((v) => !gone.includes(v.title)), played, tab, pickTab: setTab, play: (name) => {
      setPlayed((l) => [name, ...l.filter((n) => n !== name)]);
      setSaid(`Played: ${name}`);
    } });
    if (child || below) return cards;
    // Before "Add to home", which ends the row.
    const at = cards.at(-1)?.key === "add" ? cards.length - 1 : cards.length;
    return [...cards.slice(0, at), { kind: "apps" as const, key: "apps", label: tr("Apps"), run: noop, items: shelfFixture(art) }, ...cards.slice(at)];
  }, [art, JSON.stringify(shown), turn, rev, gone, played, tab]);
  const columns = useMemo(() => applyOrder(base, order), [base, order]);
  const [focus, setFocus] = useState<Focus>(start === "row" ? { area: "row", col: 0, i: 0 } : start === "night" ? { area: "header", i: HEADER_NIGHT } : { area: start, i: 0 });
  const [nightSettings, setNightSettings] = useState(false);
  const night = useNight(setSaid, () => setNightSettings(true));
  // As on the TV: a title that changes places keeps the remote (continue-card.ts).
  const cardsWere = useRef<readonly RowColumn[]>([]);
  useLayoutEffect(() => {
    const to = follow(cardsWere.current, columns, focus);
    cardsWere.current = columns;
    if (focus.area === "row" && to !== focus) setFocus(to);
  }, [columns]);
  // The TV's apps, as one card or on the shelf ("apps below"), and All apps; a child's home has none, nor the assistant.
  const appItems = useMemo(() => (child ? [] : shelfFixture(art)), [art, child]);
  const shelf = below ? appItems : NO_APPS;
  const apps = useMemo(() => allAppsFixture(art), [art]);
  const lastCol = useRef(0);
  const lastShelf = useRef(0);
  if (focus.area === "row") lastCol.current = focus.col ?? 0;
  if (focus.area === "shelf") lastShelf.current = focus.i;
  const [convFocus, setConvFocus] = useState<ConversationFocus>({ zone: "chips", i: 0 });
  const lang = useLanguage();
  const chatTurns = useMemo(() => askConversationFixture(art), [art, lang]);
  /** The screens of the assistant show an answer; the others the home at rest. */
  const answered = start === "ask" || start === "chat" || start === "moods";
  const [menuOpen, setMenuOpen] = useState(false);
  // The mood strip under the lights button (launcher mood-strip.tsx), on the workbench's routines (LIGHT_SCENES).
  const [stripOpen, setStripOpen] = useState(start === "moods");
  const [mood, setMood] = useState<string | null>(activeMood);
  const moods = useMemo(() => allMoods(LIGHT_SCENES), [stripOpen]);
  const [glow, setGlow] = useState<string | undefined>();
  useEffect(() => void glowImage(TINTS.orange).then(setGlow), []);

  const openCol = focus.area === "row" && focus.inside && expands(columns[focus.col ?? 0]) ? (focus.col ?? 0) : -1;
  const continueOpen = columns[openCol]?.key === "continue";
  useEffect(() => {
    if (!continueOpen) setTab("all");
  }, [continueOpen]);
  // As in Nest (app.tsx): on a media card as a whole, a short OK opens it and a long one opens its style menu.
  const pickedMedia = !styleMenu && !moving && focus.area === "row" && !focus.inside && expands(columns[focus.col ?? 0]);
  const holdable = !styleMenu && !moving && focus.area === "row" && !focus.inside;
  const layout: Layout = {
    ask: child ? 0 : dockItemCount(3),
    shelf: shelf.length,
    apps: focus.area === "apps" ? apps.length : 0,
    appsAcross: APPS_ACROSS,
    cols: rowLayout(columns, openCol).nav,
    menu: menuOpen ? menuLines().length : 0,
    moods: stripOpen ? moods.length + 1 : 0,
    header: child ? HEADER_KIDS : HEADER_ITEMS,
  };

  const open = () => setFocus(enter(focus, layout));
  // Any card but the assistant: a long OK lifts it to move (media cards open their style menu, whose Move line does the same).
  const hold = useOkHold(holdable && columns[focus.col ?? 0]?.kind !== "assistant", open, () => {
    const c = columns[focus.col ?? 0];
    if (c?.kind === "media") setStyleMenu(openStyleMenu(c.key, c.style));
    else if (c) setMoving({ key: c.key, orig: order });
  });

  // On a tile inside an opened card, the title's menu or the video's (app.tsx, `tileHold`).
  const tileCol = focus.area === "row" && focus.inside ? columns[focus.col ?? 0] : undefined;
  const target = tileCol?.kind === "media" ? targetAt(tileCol, focus.i) : null;
  const own = tileCol?.kind === "media" ? ownAt(tileCol, focus.i) : null;
  const tilePicked = !tileMenu && !!(target ?? own);
  const tileHold = useOkHold(tilePicked, () => tileCol?.run(focus.i), () => {
    if (own) return setTileMenu({ menu: { name: own.name, lines: [...own.lines()], at: 0 }, own: own.lines() });
    if (target) setTileMenu({ menu: { name: target.title.name, lines: titleMenu({ series: tileCol?.key !== "cinema", hasProgress: target.resume, watched: false, saved: false, saga: false, tile: true, going: target.resume }), at: 0 } });
  });

  useKeys(!nightSettings, (key) => {
    if (tileMenu) {
      if (key === "Enter" && tileHold.holding()) return true;
      const { menu, own } = tileMenu;
      const r = stepTitleMenu(menu.at, menu.lines.length, key);
      if (typeof r === "number") setTileMenu({ ...tileMenu, menu: { ...menu, at: r } });
      else {
        setTileMenu(null);
        const line = r === "run" ? menu.lines[menu.at] : undefined;
        const words = r === "run" ? own?.[menu.at]?.run() : undefined;
        if (words) setSaid(words);
        else if (line?.id === "leave") {
          takeOff(menu.name);
          setSaid(tr("{name} removed from Continue watching", { name: menu.name }));
        }
      }
      return true;
    }
    if (key === "Enter" && (tilePicked || tileHold.holding())) return true;
    if (moving) {
      if (key === "Enter" && hold.holding()) return true;
      if (key === "Left" || key === "Right") {
        const keys = columns.map((c) => c.key);
        const next = moveKey(keys, moving.key, key === "Left" ? -1 : 1);
        setOrder(keepOrder(next, order));
        setFocus({ area: "row", col: next.indexOf(moving.key), i: 0 });
      } else if (key === "Enter") setMoving(null);
      else if (key === "Back") {
        setOrder(moving.orig);
        setMoving(null);
      }
      return true;
    }
    if (styleMenu) {
      if (key === "Enter" && hold.holding()) return true;
      const r = stepStyleMenu(styleMenu, key);
      if (r === "keep") {
        setStyles({ ...styles, [styleMenu.key]: styleMenu.style });
        setStyleMenu(null);
      } else if (r === "move") {
        setStyles({ ...styles, [styleMenu.key]: styleMenu.style });
        setStyleMenu(null);
        setMoving({ key: styleMenu.key, orig: order });
      } else if (r === "undo" || r === "remove") setStyleMenu(null);
      else setStyleMenu(r);
      return true;
    }
    if (key === "Enter" && ((holdable && columns[focus.col ?? 0]?.kind !== "assistant") || hold.holding())) return true;
    if (stripOpen && (key === "Back" || key === "Up" || key === "Down" || key === "Enter")) {
      // OK sets the mood (here: marks it active) or, on "more", stands for opening the Mood panel; either closes the strip.
      const m = key === "Enter" ? moods[focus.i] : undefined;
      if (m) {
        setActiveMood(m.key);
        setMood(m.key);
      }
      setStripOpen(false);
      setFocus({ area: "header", i: HEADER_LIGHTS });
      return true;
    }
    if (key === "Back") {
      if (menuOpen) {
        setMenuOpen(false);
        setFocus({ area: "header", i: HEADER_PROFILE });
      } else if (focus.area === "apps") setFocus(below ? { area: "shelf", i: shelf.length - 1 } : { area: "row", col: columns.findIndex((c) => c.kind === "apps"), i: appItems.length - 1, inside: true });
      else if (focus.area === "chat" || focus.area === "ask" || focus.area === "shelf") setFocus({ area: "row", col: lastCol.current, i: 0 });
      else setFocus(leave(focus));
      return true;
    }
    const on = focus.inside && focus.i === ABOVE ? columns[focus.col ?? 0] : undefined;
    if (on?.kind === "media" && on.tabs && (key === "Left" || key === "Right")) {
      on.tabs.pick(on.tabs.at + (key === "Left" ? -1 : 1));
      return true;
    }
    if (key === "Enter" && on) {
      setFocus({ ...focus, i: 0 });
      return true;
    }
    if (key === "Enter") {
      if (focus.area === "header" && focus.i === HEADER_PROFILE) {
        setMenuOpen(true);
        setFocus({ area: "menu", i: 0 });
      } else if (focus.area === "header" && focus.i === HEADER_NIGHT) {
        night.press();
      } else if (focus.area === "header" && focus.i === HEADER_LIGHTS) {
        setStripOpen(true);
        setFocus({ area: "moods", i: Math.max(0, moods.findIndex((m) => m.key === mood)) });
      } else if (focus.area === "shelf") {
        if (shelf[focus.i]?.kind === "all") setFocus({ area: "apps", i: 0 });
      } else if (focus.area === "row" && focus.inside && columns[focus.col ?? 0]?.kind === "apps") {
        if (appItems[focus.i]?.kind === "all") setFocus({ area: "apps", i: 0 });
      } else if (focus.area === "row" && !focus.inside && columns[focus.col ?? 0]?.kind === "assistant") setFocus({ area: "chat", i: 0 });
      else if (focus.area !== "ask" && focus.area !== "chat") setFocus(enter(focus, layout));
      return true;
    }
    if (focus.area === "chat" && (key === "Left" || key === "Right" || key === "Up" || key === "Down")) {
      setConvFocus((cur) => stepConversation(cur, key, { resultRows: [6], chips: 4, controls: 3 }));
      return true;
    }
    const to = step(focus, key, { ...layout, col: lastCol.current });
    const next = to.area === "shelf" && focus.area !== "shelf" ? { ...to, i: Math.min(lastShelf.current, shelf.length - 1) } : to;
    if (next !== focus) setFocus(next);
    return true;
  });

  // The moon held: night mode's lines in Settings, and Back.
  if (nightSettings) return settingsPage(() => setNightSettings(false));
  return (
    <GlassRoot mode={mode} wallpaper={backdrop?.wallpaper} frost={backdrop?.frost} sheen={{ palette: null }} class={theme === "day" ? "nest sg-day" : "nest"}>
      <NestHome
        focus={focus}
        time="16:20"
        ask={{ ...(answered ? ASK_ANSWER : ASK_IDLE), focused: focus.area === "ask", full: focus.area === "chat" }}
        menu={menuOpen ? menuLines() : null}
        glow={glow}
        columns={columns}
        styleMenu={styleMenu}
        tileMenu={tileMenu?.menu ?? null}
        moving={moving?.key ?? null}
        open={2}
        status=""
        links={["sync"]}
        menuInfo={[tr("Nuvio · synced as {name}", { name: "Robin" })]}
        me={{ name: "Robin", color: "#5b52e6" }}
        mood={mood}
        night={child ? null : night.moon}
        moodStrip={stripOpen ? { moods, active: mood } : null}
        shelf={shelf}
        apps={focus.area === "apps" ? apps : null}
        marks={!child}
      />
      {!child && <AssistantDock
        wave={speaking ? talk.wave : (answered ? ASK_ANSWER : ASK_IDLE).wave}
        status={speaking ? talk.said || talk.status : (answered ? ASK_ANSWER : ASK_IDLE).status}
        reply={(answered ? ASK_ANSWER : ASK_IDLE).reply}
        tailored={tailorAssistant({ screen: "home", card: columns[focus.col ?? 0]?.key, userName: "Robin", hasContinue: true }, chatTurns[chatTurns.length - 1])}
        focused={focus.area === "ask"}
        focusIndex={focus.area === "ask" ? focus.i : 0}
        compact={openCol >= 0 || shelf.length > 0}
        hidden={focus.area === "chat" || (openCol >= 0 && talk.wave === "idle")}
        listening={start === "ask" || talk.listening}
        canListen
        audio={speaking ? REMOTE_MIC : { hasMic: true, roomMic: true, bluetooth: true }}
      />}
      <ConversationOverlay
        open={focus.area === "chat"}
        turns={answered ? chatTurns : []}
        wave={(answered ? ASK_ANSWER : ASK_IDLE).wave}
        status={(answered ? ASK_ANSWER : ASK_IDLE).status}
        listening={false}
        asking={false}
        tailored={tailorAssistant({ screen: "home", card: columns[focus.col ?? 0]?.key, userName: "Robin", hasContinue: true }, chatTurns[chatTurns.length - 1])}
        focus={convFocus}
        audio={{ hasMic: true, roomMic: true, bluetooth: true }}
        speakOn
        canSpeak
        canListen
      />
      <Said text={said} />
      {night.layer(false)}
    </GlassRoot>
  );
}

const noop = () => {};

/** The control centre over a film. */
function OverVideo({ art }: { art: Art }) {
  const [settings, setSettings] = useState<DashboardSettings>(SETTINGS_FIXTURE);
  const night = useNight();
  useMemo(() => setNowPlaying({ title: "The Quiet Harbour", badges: ["4K", "HDR10"] }), []);
  useEffect(() => () => setNowPlaying(null), []);
  return (
    <div class="player" style={{ position: "absolute", inset: 0, background: "#000" }}>
      <img src={art.backgrounds[2 % art.backgrounds.length]} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
      <ControlCentre open settings={{ ...settings, night: night.settings.night }} clock="20:41" onChange={setSettings} onClose={noop} />
      {night.layer(true)}
    </div>
  );
}

/** The presses that bring up what a player screen is there to show, once the film plays. */
const PRESSES: Record<string, string[]> = {
  "Player · paused": ["PlayPause"],
  "Player · paused, sound": ["PlayPause", "Down", "Right", "Right", "Right", "Right", "Enter", "Down", "Down", "Down", "Right"],
  "Player · picture": ["Down", "Right", "Right", "Right", "Right", "Right", "Enter", "Down"],
  "Player · buttons": ["Down"],
  "Player · subtitles": ["Down", "Right", "Right", "Right", "Enter"],
};

/**
 * The player itself (catalog-kit ui/PlayerView.tsx) on a TV that only counts (../player.ts): with its buttons, a list over
 * them, paused, with the intro's pill, with the next episode's card, or in a party. Its keys are the TV's: Down goes to the
 * buttons, Space pauses.
 */
function Playing({ art, name, onVoice, talking }: { art: Art; name: string; onVoice?(): void; talking?: boolean }) {
  const [ready, setReady] = useState(false);
  const night = useNight();
  const eps = useMemo(() => episodes(art), [art]);
  const start = name === "Player · up next" ? 3085 : name === "Player · intro" ? 89 : 1394;
  const party = useMemo(() => (name === "Player · together" ? fakeParty(eps[2].id, start) : undefined), [name]);
  useEffect(() => {
    const w = window as { webapis?: unknown };
    const real = window.fetch;
    const asked = addons.subtitles;
    window.fetch = (async (url: unknown) => (String(url).endsWith(".srt") ? captionsAnswer() : videoAnswer())) as typeof fetch;
    addons.subtitles = async () => SUBTITLES;
    // The sound's own settings are an Android box's; the picture's modes a Samsung TV's.
    const unplug = name === "Player · paused, sound" ? fakeShell() : undefined;
    if (!unplug) w.webapis = fakeTv();
    keepSegments();
    setReady(true);
    const stop = press(PRESSES[name] ?? []);
    return () => {
      stop();
      unplug?.();
      window.fetch = real;
      addons.subtitles = asked;
      delete w.webapis;
    };
  }, []);
  return (
    <>
      <img src={art.backgrounds[1 % art.backgrounds.length]} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
      {ready && (
        <PlayerView
          type="series"
          title={showTitle(art)}
          episode={eps[2]}
          next={eps[3]}
          streams={SOURCES.slice(0, 1)}
          startSec={start}
          countdown="off"
          remember={false}
          party={party}
          room={{ lights: true, scenes: true, softLights: noop, darkLights: noop, movieScene: noop, restoreScene: noop }}
          findSources={async () => SOURCES}
          onSwitchSource={noop}
          onVoice={onVoice}
          talking={talking}
          onExit={noop}
          onNext={() => new Promise(noop)}
          onPrefetchNext={noop}
        />
      )}
      {night.layer(true)}
    </>
  );
}

/** The app's own sagas (catalog-kit lib/sagas.ts) with the fixtures' art; OK on a step goes to the next saga. */
function OwnSagas({ art }: { art: Art }) {
  const [at, setAt] = useState(0);
  const saga = CURATED_SAGAS[at];
  const steps = useMemo(() => saga.steps.map((s, i) => ({ ...s, poster: art.posters[i % art.posters.length], background: art.backgrounds[i % art.backgrounds.length] })), [saga, art]);
  return <SagaTimeline key={saga.id} collection={{ ...saga, steps }} active onOpenTitle={() => setAt((n) => (n + 1) % CURATED_SAGAS.length)} onStateChange={noop} onBack={noop} />;
}

/** A collection's folder (catalog-kit ui/NuvioFolder.tsx) of three lists; `fetch` answers from the fixtures while it is up. */
function Folder({ art }: { art: Art }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const real = window.fetch;
    window.fetch = (async (input: RequestInfo | URL) => ({ ok: true, json: async () => folderAnswer(art, String(input)) })) as typeof fetch;
    setReady(true);
    return () => {
      window.fetch = real;
    };
  }, []);
  if (!ready) return null;
  return <NuvioFolder type="movie" {...FOLDER_FIXTURE} keys={{}} look={{ ...DEFAULT_SETTINGS.collections, folderView: "rows" }} active onOpen={noop} onBack={noop} />;
}

/** What Nuvio would answer a TV that asks to sign in: a made-up code that nothing takes. Anything else is not there. */
const nuvioAnswer = (url: string): unknown =>
  url.includes("/signup") ? { access_token: "example", refresh_token: "example", expires_in: 3600, user: { id: "example" } }
  : url.includes("start_tv_login_session") ? [{ code: "example", web_url: "https://nuvio.example.com/tv-login?code=a-code-for-the-workbench-only", poll_interval_seconds: 60 }]
  : url.includes("poll_tv_login_session") ? [{ status: "pending" }]
  : null;

/** The profile page, the picker (no account signed in here), Watch together and the sign-in, over the home's wallpaper. Nothing is asked of Nuvio. */
function People({ mode, theme, backdrop, art, name }: PageProps & { art: Art; name: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const real = window.fetch;
    window.fetch = (async (input: RequestInfo | URL) => {
      const body = nuvioAnswer(String(input));
      return new Response(JSON.stringify(body), { status: body ? 200 : 503 });
    }) as typeof fetch;
    setReady(true);
    return () => {
      window.fetch = real;
    };
  }, []);
  if (!ready) return null;
  return (
    <GlassRoot mode={mode} wallpaper={backdrop?.wallpaper} frost={backdrop?.frost} sheen={{ palette: null }} class={theme === "day" ? "nest sg-day" : "nest"}>
      {name === "Profile" ? (
        <ProfilePage
          header={PANEL_HEADER}
          person={PANEL_HEADER.person}
          menu={menuLines()}
          onMenu={noop}
          accounts={[
            { label: "Nuvio", value: tr("Watching as {name}", { name: "Alex" }), run: noop },
            { label: "Simkl", value: tr("Not connected"), run: noop },
            { label: "SmartThings", value: tr("Connected"), run: noop },
          ]}
          recent={art.posters.slice(0, 10).map((poster, i) => ({ poster, title: `Title ${i + 1}`, open: noop }))}
          onJoinRoom={noop}
          flash={noop}
          onClose={noop}
        />
      ) : name === "Watch together" ? (
        <WatchTogether header={PANEL_HEADER} onClose={noop} onJoinHere={noop} />
      ) : name === "Sign in" ? (
        <SignIn onDone={noop} onClose={noop} />
      ) : (
        <Profiles onPicked={noop} onSignIn={noop} onSignedOut={noop} onClose={noop} />
      )}
    </GlassRoot>
  );
}

/**
 * YouTube's screens (launcher/src/youtube) on made-up videos and a player that only counts: "YouTube" with channels, a
 * history and Watch later, "new" for a profile with none (the subject "Comedy" does not answer), then search, the channels,
 * the choice of a group, a channel and a video. A search for "nothing"
 * finds nothing, one for "offline" does not answer; the video "Fixing a squeaky door" ends after a few seconds.
 */
function YoutubePage({ mode, theme, backdrop, art, name }: PageProps & { art: Art; name: string }) {
  const api = useMemo(() => youtubeFixture(art), [art]);
  const lib = useMemo(() => youtubeLibrary(name === "YouTube · new", art), []);
  const videos = useMemo(() => youtubeVideos(art, 0, 12), [art]);
  const [watching, setWatching] = useState(false);
  const [said, setSaid] = useToast();
  // A channel quieted leaves the new videos here too.
  const [, setRev] = useState(0);
  useEffect(() => lib.onChange((what) => what === "tv" && setRev((n) => n + 1)), [lib]);
  const loud = new Set(lib.loud().map((c) => c.id));
  const open: Record<string, Place> = {
    "YouTube · channels": { on: "channels" },
    "YouTube · import": { on: "import" },
    "YouTube · group": { on: "group", of: { id: videos[0].channelId!, name: videos[0].channel } },
    "YouTube · search": { on: "search", text: "bread" },
    "YouTube · channel": { on: "channel", id: videos[0].channelId!, name: videos[0].channel },
    "YouTube · player": { on: "watch", video: videos[0] },
  };
  return (
    <GlassRoot mode={mode} wallpaper={backdrop?.wallpaper} frost={backdrop?.frost} sheen={{ palette: null }} class={theme === "day" && !watching ? "nest sg-day" : "nest"}>
      <YoutubeApp
        lib={lib}
        header={PANEL_HEADER}
        news={videos.filter((v) => loud.has(v.channelId!))}
        videos={name === "YouTube · new" ? [] : youtubeNewest(art)}
        feed={name === "YouTube · new" ? [] : [{ label: "Popular on YouTube", videos: youtubeVideos(art, 5, 8) }]}
        open={open[name]}
        playerUrl=""
        onApp={(id) => setSaid(id ? `YouTube app: ${id}` : "YouTube app")}
        onWatching={setWatching}
        flash={setSaid}
        onClose={() => setSaid("Back to the home screen")}
        api={api}
        link={(host) => fakePlayer(host, art)}
      />
      <Said text={said} />
    </GlassRoot>
  );
}

/** Paired phones and a code that pairs nothing: the workbench has no line to a relay. */
function phoneFixture(here: boolean): void {
  setPhoneState({ code: { url: "https://secretary.example.com/#/pair/a-code-for-the-workbench-only", letters: "K7WM-3XQA" }, phones: [{ id: "a", name: "Pixel 9", here }, { id: "b", name: "iPhone", here: false }] });
}

/** The phone app itself (packages/phone), beside the TV's screens: it runs on its own, against a make-believe Nuvio. */
function PhoneApp() {
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: "90px", background: "#0b0807", color: "#f4f4f6", font: "28px/1.5 system-ui" }}>
      <iframe title="Secretary on the phone" src="http://localhost:5182/" style={{ width: "390px", height: "844px", border: "0", borderRadius: "44px", transform: "scale(1.18)", outline: "10px solid #26201c" }} />
      <p style={{ width: "640px" }}>
        The app runs in two terminals: <code>pnpm --filter @secretary/phone demo</code> and <code>pnpm --filter @secretary/phone dev</code>. Its Nuvio is make-believe and keeps nothing.
      </p>
    </div>
  );
}

/** What a page did, in words, for three seconds. */
function useToast() {
  const [said, setSaid] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSaid(""), 3000);
    return () => clearTimeout(t);
  }, [said]);
  return [said, setSaid] as const;
}
const Said = ({ text }: { text: string }) =>
  text ? (
    <Glass x={560} y={1000} w={800} h={60} class="nest-toast">
      <span>{text}</span>
    </Glass>
  ) : null;

/**
 * The one search (launcher/src/search.tsx) on fixture titles: "Search" opens empty on the recent searches, "Search ·
 * results" with a query typed, "Search · offline" with no catalog answering (the error state). Type with the keyboard's
 * letters or the panel's keys; the results follow.
 */
function SearchPage({ mode, theme, backdrop, art, results, offline, phone, speaking }: PageProps & { art: Art; results: boolean; offline: boolean; phone: boolean; speaking: boolean }) {
  const find = useMemo(() => (offline ? searchOffline : searchFixture(art)), [art, offline]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    localStorage.setItem("sectv:recent-searches:v1", JSON.stringify(RECENT_SEARCHES));
    phoneFixture(phone);
    const away = speaking ? fakeSpeech(() => TITLE_SAID[currentLang()]) : undefined;
    setReady(true);
    return away;
  }, []);
  if (!ready) return null;
  return (
    <GlassRoot mode={mode} wallpaper={backdrop?.wallpaper} frost={backdrop?.frost} sheen={{ palette: null }} class={theme === "day" ? "nest sg-day" : "nest"}>
      <SearchScreen
        time="16:20"
        person={{ name: "Robin", color: "#5b52e6" }}
        buttons={headerButtons(undefined, true, 2)}
        find={find}
        initialQuery={offline ? "harbour" : results ? "the" : ""}
        voice={speaking}
        onOpen={noop}
        onHeader={noop}
        onClose={noop}
      />
    </GlassRoot>
  );
}

/**
 * Settings (catalog-kit ui/HubOverlay.tsx) under Secretary's header, on fixture settings and apps: "Settings" opens on
 * Watching, the others on Home screen's feature switches, the Apps picker and Appearance. Changes live in this page
 * only, except the look (accent, type style, text size, Reduce motion), which goes to the toolbar and the page.
 */
function SettingsPage({ tab, item, onClose = noop, look, onLook }: { tab: SettingTab; /** The line it opens on. */ item?: string; onClose?(): void; look: Omit<Look, "bootAnimation" | "clockFormat" | "language">; onLook(g: Look): void }) {
  // The language is the workbench's own (main.tsx follows it): picking one here turns the page into it.
  const [own, setSettings] = useState<DashboardSettings>(() => ({ ...SETTINGS_FIXTURE, general: { ...SETTINGS_FIXTURE.general, language: loadSettings().general.language } }));
  // Settings › Automation as Secretary fills it, on the fixture home (its switches redraw this page).
  const [, setRev] = useState(0);
  const devices = useMemo(() => LIGHT_DEVICES.map((d) => ({ ...d })), []);
  const st = smartThingsPart(smartThingsFixture(devices, () => setRev((n) => n + 1)));
  const updates = useMemo(updatesFixture, []);
  useMemo(() => phoneFixture(true), []);
  const [said, setSaid] = useToast();
  const [turn, setTurn] = useState(0);
  const [at, setAt] = useState({ tab, item });
  const night = useNight(setSaid, () => {
    setAt({ tab: "Appearance", item: "night.mode" });
    setTurn((n) => n + 1);
  });
  const settings = { ...own, night: night.settings.night, general: { ...own.general, ...look } };
  const header = { ...HEADER, buttons: headerButtons(undefined, true, 2, null, night.moon), press: (i: Parameters<HostHeader["press"]>[0]) => HEADER_ORDER[Number(i)] === HEADER_NIGHT && i !== "person" && night.press() };
  return (
    <>
    <HubOverlay
      key={turn}
      active
      settings={settings}
      onUpdateSettings={(next) => {
        setSettings(next);
        onLook(next.general);
      }}
      header={header}
      apps={SETTINGS_APPS.map((a) => (a.note ? { ...a, note: tr(a.note) } : a))}
      parts={[youtubePart(youtubeLibrary(false)), st, accountsPart(), phonesPart(), updatesPart(updates)]}
      initialTab={at.tab}
      initialItem={at.item}
      onSearch={noop}
      onOpenNest={onClose}
      onClose={onClose}
    />
    <Said text={said} />
    {night.layer(false)}
    </>
  );
}

/** The Mood panel over home's wallpaper, as Secretary opens it from the header's lights button. */
function Lights({ mode, theme, backdrop }: PageProps & { art: Art }) {
  // The panel re-mounts on every visit (fresh routine states), and Back reopens it here rather than leaving.
  const [visit, setVisit] = useState(0);
  return (
    <GlassRoot mode={mode} wallpaper={backdrop?.wallpaper} frost={backdrop?.frost} sheen={{ palette: null }} class={theme === "day" ? "nest sg-day" : "nest"}>
      <MoodPanel
        key={visit}
        devices={LIGHT_DEVICES}
        scenes={LIGHT_SCENES}
        header={PANEL_HEADER}
        onMood={(m) => {
          setLightFx(m.fx);
          setActiveMood(m.key);
          return new Promise((ok) => setTimeout(ok, 600));
        }}
        onSetup={noop}
        onClose={() => setVisit((v) => v + 1)}
      />
    </GlassRoot>
  );
}

function Catalog({ type, art }: { type: CatalogType; art: Art }) {
  const [gone, setGone] = useState<string[]>([]);
  const rows = useMemo(() => catalogRows(art).map((r) => (r.id === "continue" ? { ...r, items: r.items.filter((t) => !gone.includes(t.id)) } : r)).filter((r) => r.items.length), [art, gone]);
  const [focus, setFocus] = useState<GridFocus>({ row: 0, col: 0 });
  const [rowStyles, setRowStyles] = useState({});
  return (
    <CatalogHome
      type={type}
      rows={rows}
      focus={focus}
      active
      status={null}
      heading={tr(type === "movie" ? "Cinema" : type === "series" ? "Shows" : "Anime")}
      person={{ name: "Robin", color: "#5b52e6" }}
      header={HEADER}
      onFocus={setFocus}
      onOpen={noop}
      onOpenFolder={noop}
      look={DEFAULT_SETTINGS.collections}
      rowStyles={rowStyles}
      onRowStyle={(id, style) => setRowStyles((s) => ({ ...s, [id]: style }))}
      menuOf={() => titleMenu({ series: type !== "movie", hasProgress: true, watched: false, saved: false, saga: false, tile: true, going: true })}
      onMenu={(line, title) => (line === "leave" || line === "watched") && setGone((l) => [...l, title.id])}
      onDwell={noop}
      onOpenHub={noop}
      onBack={noop}
    />
  );
}

const LONG =
  "A placeholder synopsis drawn by the design workbench. A harbour town waits out the longest winter anyone remembers, and two " +
  "neighbours who have not spoken in years are the only ones who can keep the lighthouse running. It is long enough to show how " +
  "four lines of a film's description sit in the panel, and what happens when it runs on past them.";

/** Each episode's own synopsis; the fourth has none, so the panel falls back to the show's. */
const EPISODE_ABOUT = (season: number, n: number) =>
  n === 4
    ? undefined
    : `Placeholder synopsis of season ${season}, chapter ${n}: what happens in this episode, written long enough to fill the three lines the panel gives it, so the focus can be seen following the episode.`;

/** Secretary's header as the host lends it (catalog-kit host.ts): Up from the top of the page expands it. */
const HEADER: HostHeader = {
  time: "20:41",
  person: { name: "Alex", color: "#5a7dff" },
  buttons: headerButtons(undefined, true, 2),
  press: () => {},
};
/** The same header over a panel (launcher panel-header.tsx). */
const PANEL_HEADER = { ...HEADER, person: { name: "Alex", color: "#5a7dff" }, press: () => {} };

const streams: StreamClient = { get: async () => [], watch: (_i, _h, _t, cb) => (cb([], true), () => {}), warm: async () => {} };
const LISTED = [...HEAVY, ...SOURCES];
const withSources: StreamClient = { get: async () => LISTED, watch: (_i, _h, _t, cb) => (cb(LISTED, true), () => {}), warm: async () => {} };

/** Detail on fixture data. `fetch` is stubbed while it is mounted: "Detail slim" gets its synopsis from the network, "offline" never does. */
function DetailScreen({ variant, art }: { variant: string; art: Art }) {
  const series = variant.startsWith("Show page");
  // Spoiler protection as Settings › Playback sets it: Off on the plain show page.
  const spoilers = variant === "Show page · blur" ? "blur" : variant === "Show page · hide" ? "hide" : "off";
  const sources = variant === "Film page · sources";
  const slim = variant !== "Film page" && !sources && !series;
  const offline = variant === "Film page · offline";
  // A show with two seasons, the first two episodes watched: the page opens on S1E3, up next, and ticks the two. Each
  // episode has its own synopsis (but the fourth), and the last two of season 2 are still to come.
  const videos = series
    ? [1, 2].flatMap((season) =>
        Array.from({ length: 8 }, (_, k) => ({
          id: `${"tt0113277"}:${season}:${k + 1}`,
          season,
          episode: k + 1,
          name: `Chapter ${k + 1}`,
          thumbnail: art.stills[(season * 8 + k) % art.stills.length],
          overview: EPISODE_ABOUT(season, k + 1),
          released: season === 2 && k >= 6 ? "2099-01-0" + (k - 4) + "T00:00:00Z" : `2024-0${season}-${10 + k}T00:00:00Z`,
        })),
      )
    : undefined;
  const title: Title = {
    id: "tt0113277",
    name: "The Quiet Harbour at the End of the Longest Winter",
    year: "1995",
    rating: "8.3",
    poster: art.posters[0],
    background: art.backgrounds[0],
    // The film has a logo (shown as its mark); the show has none, so its name shows in the display face.
    ...(series ? {} : { logo: art.logos[0] }),
    ...(slim ? {} : { description: LONG, genre: ["Crime", "Drama", "Thriller"], runtime: "170 min" }),
  };
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (sources) {
      failOne();
      slowLink();
    }
    if (series) localStorage.setItem("sectv.watched.episodes.v1", JSON.stringify({ tt0113277: ["1:1", "1:2"] }));
    const real = window.fetch;
    window.fetch = (async () =>
      offline
        ? Promise.reject(new Error("offline"))
        : { ok: true, json: async () => ({ meta: { id: title.id, imdb_id: title.id, name: title.name, description: LONG, genre: ["Crime", "Drama"], runtime: series ? "52 min" : "170 min", year: "1995", imdbRating: "8.3", ...(videos ? { videos } : { cast: ["Example Actor One", "Example Actor Two", "Example Actor Three", "Example Actor Four", "Example Actor Five", "Example Actor Six"], director: ["Example Director"], writer: ["Example Writer", "Second Writer"], released: "1995-12-15T00:00:00.000Z", country: "United States", awards: "Nominated for 2 awards" }) } }) }) as typeof fetch;
    setReady(true);
    return () => {
      window.fetch = real;
    };
  }, [variant]);
  if (!ready) return null;
  return (
    <Detail
      type={series ? "series" : "movie"}
      title={title}
      streams={sources ? withSources : streams}
      party={{ start: noop, join: noop }}
      resume={series ? undefined : { title, posSec: 4200, durSec: 10200, updated: 1 }}
      header={HEADER}
      spoilerProtection={spoilers}
      active
      onPlay={noop}
      onOpenTimeline={noop}
      onWatchedChange={noop}
      onBack={noop}
    />
  );
}
