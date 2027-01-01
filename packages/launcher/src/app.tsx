import { exitApp, getTvInputBridge, isAndroid, maybeAndroid, onAndroid, tr, trn, useButtonHold, useKeys, useLanguage, useOkHold } from "@secretary/tv-kit";
import { artColour, artPalette, type Backdrop, backdropFor, Glass, GlassRoot, glowImage, HoldPill, homeMood, type IconName, type Palette, setWaveLevel, TINTS, useFocusRing } from "@secretary/tv-kit/src/glass/index.ts";
import { avatarCatalog, avatarImage, listProfiles, type Profile, pullCollections } from "@secretary/nuvio";
import { readJson, writeJson } from "@secretary/tv-kit";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { Profiles, SignIn } from "./account.tsx";
import {
  appDetails,
  type AppEntry,
  appsOnCard,
  backdropUrl,
  type CatalogKind,
  launchApp,
  listApps,
  onBeforeLaunch,
  openApp,
  openYoutube,
  setReturns,
  orderReminders,
  ownId,
  posterUrl,
  type Reminder,
  type SearchResult,
  type SlimTitle,
  type UnifiedResumeEntry,
  visibleApps,
} from "./apps.ts";
import {
  type AssistantTurn,
  THEME_PREFS,
  type ThemePref,
  themeFor,
  flipTheme,
  ripplePrompt,
  themePrompt,
  VoiceError,
  WAVE_STATUS,
  briefing,
  waveState,
  type Weather,
} from "./assistant.ts";
import { allHalfway, CONTINUE_KEY, type ContinueTab, follow, type Halfway, tabbed } from "./continue-card.ts";
import { localBrain, localReminders, NestError } from "./brain.ts";
import { accounts, askWho, cloud, partyApi, signInSkipped, skipSignIn } from "./cloud.ts";
import { GEMINI_KEY, GROQ_KEY, HIDE, PHONE_URL, PINS, WEATHER_ENV, YOUTUBE_APP_ID, YOUTUBE_PLAYER_URL } from "./config.ts";
import { alertsShown, listenWay, remindersShown, speaksReply } from "./features.ts";
import { applyOrder, keepOrder, loadOrder, moveKey, saveOrder } from "@secretary/catalog-kit/src/lib/home/order.ts";
import { type CardStyle, collapsedShape, loadCardStyles, openStyleMenu, saveCardStyles, styleable, type StyleMenu, stepStyleMenu, styleFor } from "./card-style.ts";
import { COVER_EVERY_MS, COVER_TURN_KEY, coverPicks, oneEach } from "./card-covers.ts";
import { CatalogHost, type CatalogEntry } from "./catalog-host.tsx";
// Types only: the catalog itself loads as its own chunk (catalog-host.tsx).
import type { EmbeddedHost } from "@secretary/catalog-kit";
import type { HostCatalogContext } from "@secretary/catalog-kit/src/host.ts";
import { statusForInteraction, tailorAssistant, type AssistantPageContext } from "./assistant-context.ts";
import { clampConversation, type ConversationFocus, type ConversationShape, dockItemCount, stepConversation, stepDock } from "./conversation-nav.ts";
import { AssistantDock, ConversationOverlay, MAX_INLINE_RESULTS } from "./conversation.tsx";
import { DISCOVER, type DiscoverData, loadDiscover, refreshDiscover } from "./discover.ts";
import { alternate, titleRows } from "./media-picks.ts";
import {
  type CollectionCard,
  collectionLine,
  collectionStyle,
  FOLDER_TITLES,
  folderRowKey,
  folderRows,
  foldersRowKey,
  foldersShape,
  type FolderTitle,
  folderTitlesKey,
  isCollectionKey,
  loadCards,
  loadFolderTitles,
  saveCards,
  saveFolderTitles,
  toCards,
} from "./collections.ts";
import { type Feed as YoutubeFeed, loadFeed, refreshFeed, watchPayload, type Video } from "./youtube.ts";
import { onYoutubeAccount, youtubeAuth, youtubeSources } from "./youtube-account.tsx";
import type { Place as YoutubePlace } from "./youtube/app.tsx";
import { YoutubeHost } from "./youtube/host.tsx";
import { cardRows, halfwayVideoItem, youtubeCard } from "./youtube/card-rows.ts";
import { youtubeNow } from "./youtube/keep.ts";
import type { Seen } from "./youtube/library.ts";
import { videoMenu } from "./youtube/menu.ts";
import { youtubePart } from "./youtube/settings.tsx";
import { applyLook, loadSettings, onSettings, saveHome } from "@secretary/catalog-kit/src/lib/settings.ts";
import { dismiss, loadDismissed, saveDismissed } from "./dismissed.ts";
import { loadRowLooks, ROW_SHAPE_LABEL, type RowShape, rowShape, saveRowLooks, stepShape } from "./row-look.ts";
import { canRemove, labelOf, removed } from "@secretary/catalog-kit/src/lib/home/cards.ts";
import { KidsGate } from "./kids-gate.tsx";
import { isHome, onHomeButton, tellKids } from "./home-button.ts";
import { keepKidsLock, kidsLocked, kidsMode, profileMode } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { type Choice, hiddenCards, kidsCard } from "@secretary/catalog-kit/src/lib/home/choice.ts";
import { loadChoice, loadManaged, markUnsent, saveChoice, syncHome } from "./home-prefs.ts";
import { expandedRows, expands, type MediaItem, type MoreRow, ownAt, type OwnLine, type RowColumn, rowLayout, type TileOwn, type TileTarget, targetAt } from "./cards.tsx";
import { episodeLabel, timeLeft } from "./card-rows.ts";
import { appIcon } from "./app-icons.ts";
import { cachedTitleArt, type TitleArt, titleArt } from "@secretary/catalog-kit/src/lib/fanart.ts";
import { recommend, type RecState } from "./recommend.ts";
import { type CardMenu, HEADER_ITEMS, HEADER_KIDS, HEADER_ORDER, headerButtons, Home, shownStyle, type TileMenu } from "./home.tsx";
import {
  atEnd,
  clamp,
  enter,
  type Focus,
  HEADER_BELL,
  HEADER_LIGHTS,
  HEADER_NIGHT,
  HEADER_PARTY,
  HEADER_PICTURE,
  HEADER_PROFILE,
  HEADER_SEARCH,
  HEADER_SETTINGS,
  HEADER_SOUND,
  type Layout,
  ABOVE,
  END_ALL,
  END_RECOMMEND,
  END_TOP,
  leave,
  rowAt,
  step,
} from "./nest-nav.ts";
import {
  ensureTvSoundForMedia,
  home,
  homeConfigured,
  homeGrant,
  independentLights,
  noteStatus,
  mediaReleased,
  playFarewell,
  playOpenRipple,
  playRippleTest,
  pictureNow,
  playSplashRipple,

  restoreAiSoundAfterMedia,

  setPictureMode,

  syncMood,
  rippleBeforeLaunch,
  NO_LIGHTS,
  runLights,
  toggleSound,
  togglePictureMode,
} from "./home-control.ts";
import { saveHomeGrant } from "@secretary/catalog-kit/src/lib/home.ts";
import { nuvioLibrary, nuvioRemote, shareCloud } from "@secretary/catalog-kit/src/lib/profile-sync.ts";
import { continueWatching, findNext } from "@secretary/catalog-kit/src/lib/going.ts";
import { inLibrary, type LibraryEntry, loadLibrary, setLibraryRemote, syncLibrary, toggleLibrary } from "@secretary/catalog-kit/src/lib/library.ts";
import { currentOwner, onOwner, sameOwner, storeFor } from "@secretary/catalog-kit/src/lib/owner.ts";
import { animeImdbIds, foldAnime, knownAnime, noteAnime, onlyKind } from "@secretary/catalog-kit/src/lib/animeguard.ts";
import { forgetProgress, isTitleWatched, setResumeRemote, syncAllResume, tickedIds, toggleTitleWatched, watchedEpisodes } from "@secretary/catalog-kit/src/lib/resume.ts";
import { fetchMeta } from "@secretary/catalog-kit/src/lib/cinemeta.ts";
import { defaultEpisode, episodesOf, nextEpisode, seasonsOf } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { episodeTag, isSpoiler } from "@secretary/catalog-kit/src/lib/titlepage.ts";
import { stepTitleMenu, titleMenu } from "@secretary/catalog-kit/src/lib/titlemenu.ts";
import { effective, type LightFx, lightFx, onLightFx, setLightFx } from "./light-fx.ts";
import { lightCount, lightsOnLabel } from "./light-count.ts";
import { MoodPanel } from "./mood.tsx";
import { activeMood, allMoods, mainMoods, type Mood, setActiveMood } from "./moods.ts";
import { readTvPicture } from "@secretary/catalog-kit/src/lib/tvpicture.ts";
import { accountsPart, simkl, startTrackers } from "./accounts-settings.tsx";
import { connectMdblist } from "./mdblist-account.tsx";
import { settled, smartThingsPart } from "./smartthings-settings.tsx";
import { notePlaying } from "./updates.ts";
import { updatesPart } from "./updates-settings.tsx";
import type { PanelHeader } from "./panel-header.tsx";
import { WatchTogether } from "./party.tsx";
import { ProfilePage } from "./profile.tsx";
import { nightLayer } from "@secretary/catalog-kit/src/lib/night.ts";
import { nightNow, nightSaid, pressMode, setRoomLight } from "@secretary/catalog-kit/src/lib/nightswitch.ts";
import { listOthers, loadOthersOff, mergeGoing, openOther, otherEpisode, othersShown, othersWithout, type OtherTitle, saveOthersOff } from "./other-apps.ts";
import { ownerMark } from "@secretary/phone/src/relay/protocol.ts";
import { mayOpen, type PhoneHost, phoneChanged, startPhone } from "./phone.ts";
import { phonesPart } from "./phone-settings.tsx";
import { saverItems, sendSaver } from "./saver.ts";
import { listInputs, openInput } from "./tv-inputs.ts";
import { allApps, APP_ORDER_KEY, APPS_ACROSS, CARD_ACROSS, loadAppOrder, moveApp, orderApps, type ShelfItem, shelfItems, type TvInput } from "./shelf.ts";
import { startFriends } from "./friends.ts";
import { contentApp, partyErrorText, roomTitle } from "@secretary/party/src/client.ts";
import { SearchScreen } from "./search.tsx";
import { applyLanguage } from "./language.ts";
import { canHear, hear, type Hearing, whyNot } from "./speech.ts";
import { getAudioRouteState, play, record, refreshAudioDevices, stopPlayback, watchAudioDevices, type AudioRouteState, type Recording } from "./voice.ts";
import { cachedWeather, refreshWeather } from "./weather.ts";
import { HOME_EN, homeAction, homeAlerts, pictureTv, roomLux, type StDevice, type StRoom, type StScene } from "@secretary/smartthings";
import { AssistantUnavailable, discoverCatalog, dueLabel, findCatalogs, type FocusedTitleContext, type MoodKey, parseRoutine, parseTask, transcribeGroq, speak as speakGemini, transcribe as transcribeGemini, vocabulary } from "@secretary/assistant";

const EXIT_WINDOW_MS = 2000;
const REMINDER_TOAST_MS = 6000;
const THEME_KEY = "nest.theme";
/** On Android the device's own speech service listens through the remote (speech.ts): no key, and nothing is recorded here. */
const HEARS = maybeAndroid && canHear();
/** An Android device without a speech service is typed to. */
const CAN_LISTEN = HEARS || !isAndroid();
const VOICE_KEYS = { listen: HEARS || (CAN_LISTEN && Boolean(GEMINI_KEY || GROQ_KEY)), speak: CAN_LISTEN && Boolean(GEMINI_KEY) };
const REMOTE_MIC: AudioRouteState = { hasMic: true, roomMic: false, bluetooth: false };
/** Open-Meteo updates every 15 min; the header has no need to be fresher than half an hour. */
const WEATHER_POLL_MS = 30 * 60_000;
/** Answers and home alerts in the Recent row, newest first. */
const MAX_RECENT = 4;
/** SmartThings device status while Nest is up: one call per rate-limit window (10 per ~15 s, shared with commands). */
const HOME_POLL_MS = 15_000;
/** Nest has to have been off screen this long (another app, the TV's own menus) for the slow ripple to play on its return. */
const RIPPLE_AWAY_MS = 20_000;
/** How long the wave keeps "speaking" after an answer arrives. */
const SPEAK_MS = 3000;
/** The glow when an artwork's colour cannot be read: the app's own tint. */
const KIND_TINT: Record<CatalogKind, string> = { movie: TINTS.orange, series: TINTS.gold, anime: TINTS.clay };
const THEME_LABEL: Record<ThemePref, string> = { auto: "Theme: automatic (Daylight 7–19h)", day: "Theme: Daylight", night: "Theme: Night" };

function loadThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEME_PREFS.includes(v as ThemePref) ? (v as ThemePref) : "auto";
  } catch {
    return "auto";
  }
}

const NO_APPS: ShelfItem[] = [];
/** The TV's settings have their own place (the profile menu, the end of All apps), not the shelf. */
const OWN_PLACES: readonly string[] = [PINS[PINS.length - 1]];
const SETTINGS_ID = PINS[PINS.length - 1];
/** Trending titles for the empty Cinema, Shows and Anime cards, fetched from the TV once a day. */
// .2: picks now carry their description (the caption under an opened card).
const TRENDING_KEY = "nest.trending.2";
const TRENDING_TTL_MS = 24 * 60 * 60_000;
type Trending = Record<CatalogKind, SearchResult[]>;

/** The results whose poster really loads: a blank slot among the suggestions only confuses. */
function loadablePosters(items: SearchResult[]): Promise<SearchResult[]> {
  return Promise.all(
    items.map(
      (r) =>
        new Promise<boolean>((resolve) => {
          const img = new Image();
          const t = setTimeout(() => resolve(false), 6000);
          img.onload = () => {
            clearTimeout(t);
            resolve(true);
          };
          img.onerror = () => {
            clearTimeout(t);
            resolve(false);
          };
          img.src = posterUrl(r.title);
        }),
    ),
  ).then((ok) => items.filter((_, i) => ok[i]));
}

/** The media cards, in row order: what fills each and how it is named (cards.tsx, card-style.ts). */
// The card's label is its one-word name ("Shows"), whatever it holds. `list` names the day's list the picks are ranked
// on, for their caption ("No. 3 in today's popular films"). All in English: the row is built through `tr`.
const MEDIA = [
  { key: "cinema", kind: "movie", name: "Cinema", unit: "films", pickBadge: "Top film", list: "today's popular films" },
  { key: "shows", kind: "series", name: "Shows", unit: "shows", pickBadge: "Top series", list: "today's popular shows" },
  { key: "anime", kind: "anime", name: "Anime", unit: "titles", pickBadge: undefined, list: "today's trending anime" },
] as const;
/** Titles per media card whose artwork is looked up (catalog-kit titleArt): what the folded card and Continue watching show. */
const ART_PER_CARD = 6;
/** The row "Recommend me" fills; it is the last row, just above the end bar. */
const PICKED_ROW = "Picked for you";
/** Titles an opened media card holds at most. */
const MEDIA_MAX = 8;
const NO_TRENDING: Trending = { movie: [], series: [], anime: [] };
/** Between two goes at the YouTube feeds that are due. */
const FEEDS_EVERY_MS = 60_000;
const NO_VIDEOS = { history: [], news: [], videos: [], later: [] };
/** For a state's setter: what is there stays when `next` says the same. */
const unlessSame = <T,>(next: T) => (was: T): T => (JSON.stringify(was) === JSON.stringify(next) ? was : next);

/** A card in the Recent column: an answer from the assistant, or something the home reported. */
type RecentCard =
  | { kind: "answer"; key: string; at: number; action: string; prompt: string; reply: string }
  | { kind: "alert"; key: string; at: number; text: string; name?: string };

/** localStorage, or memory when the TV refuses it: the TV's reminders then last until Nest restarts. */
const memory = new Map<string, string>();
const storage = {
  getItem(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return memory.get(k) ?? null;
    }
  },
  setItem(k: string, v: string) {
    memory.set(k, v);
    try {
      localStorage.setItem(k, v);
    } catch {
      // kept in memory
    }
  },
  removeItem(k: string) {
    memory.delete(k);
    try {
      localStorage.removeItem(k);
    } catch {
      // it was only in memory
    }
  },
};
/** What belongs to the profile that is watching: its cards and their looks, its lists, what it dismissed. */
const ownStore = storeFor(currentOwner, storage);
/** The same for one profile, for an answer that may come back after a switch. */
const ownedBy = (owner: string | null) => storeFor(() => owner, storage);
const localRem = localReminders(storage);

/** Header buttons that act over the screen they were pressed on, which stays as it is. */
const IN_PLACE: readonly number[] = [HEADER_PICTURE, HEADER_SOUND, HEADER_NIGHT];
/** Night mode's layer when there is nothing to darken. */
const DAYLIGHT = nightLayer(100, "off");
const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

/** "user:profile" of the signed-in Nuvio profile, or null. */
const collectionOwner = currentOwner;

/**
 * One search request for the search screen, to the catalogs straight from the TV: aborted with `signal` (a newer
 * keystroke), given up after a few seconds, and an error when no catalog answers.
 */
const findTitles = (q: string, signal: AbortSignal): Promise<SearchResult[]> =>
  kidsMode() ? import("@secretary/catalog-kit").then((m) => m.searchLists(q)) : findCatalogs(q, { signal });

const NOT_FOR_KIDS = "Not on a child's profile";

/** What was typed in the search when it was last left: the next visit opens on it. */
let lastSearch = "";

/** What the cards of the row can do (app.tsx `act`). */
interface RowActions {
  flash(msg: string): void;
  browse(entry: CatalogEntry): void;
  openHit(r: SearchResult): void;
  resume(e: UnifiedResumeEntry): void;
  runShelf(it: ShelfItem | undefined): void;
  openRecent(card: RecentCard): unknown;
  focusReminders(at?: number): void;
  toggleReminderAt(r: Reminder): void;
  newReminder(): unknown;
  restoreCard(key: string): void;
  askRecommend(key: string, kind: CatalogKind, shown: ReadonlySet<string>): void;
  applyMood(m: Mood): Promise<void>;
  /** Secretary's own YouTube, on a video or on its home. */
  watchYoutube(video?: Video): void;
  /** The menu of a video of the YouTube card. */
  videoLines(v: Video): OwnLine[];
  /** A title of another app, off Continue watching. */
  leaveOther(o: OtherTitle): string;
}

export function App() {
  const lang = useLanguage();
  const [backdrop, setBackdrop] = useState<Backdrop | null>(null);
  /** The light effects (Lights panel) and the focused poster's mood, which tints the background. */
  const [fx, setFx] = useState<LightFx>(lightFx);
  const [mood, setMood] = useState<Palette | null>(null);
  const [apps, setApps] = useState<AppEntry[]>([]);
  // What is marked, saved and finished goes to the profile from the first press, whether the catalog ever opened or not.
  useMemo(() => {
    shareCloud(cloud);
    setResumeRemote(nuvioRemote("movie"));
    setLibraryRemote(nuvioLibrary());
  }, []);
  /** Continue watching, as this TV last knew it, then as the profile has it (catalog-kit going.ts). */
  const [continueItems, setContinueItems] = useState<UnifiedResumeEntry[]>(() => continueWatching());
  // The home cards' artwork (catalog-kit titleArt: Fanart.tv thumbs and logos), by `kind:id`; the cache's art until then.
  const [arts, setArts] = useState<Record<string, TitleArt>>({});
  // The profile's My List, with MDBList's watchlist (catalog-kit library.ts); the last pull shows at once.
  const [myList, setMyList] = useState<LibraryEntry[]>(loadLibrary);
  // Genre rows after My List (discover.ts); the last pull shows at once.
  const [discover, setDiscover] = useState<DiscoverData>(() => loadDiscover(storage).data);
  // The YouTube card's feed (youtube.ts): the viewer's home feed or subscriptions once signed in (youtube-account.tsx),
  // else what is popular; the last pull shows at once. Its first row is the folded card.
  const [youtubeFeed, setYoutubeFeed] = useState<YoutubeFeed>(() => loadFeed(ownStore, youtubeAuth().signedIn() ?? "").feed);
  // Before it, the profile's own (youtube/keep.ts), which need no Google account: what was left halfway, the new videos of
  // the channels it follows, and Watch later.
  const [youtubeOwn, setYoutubeOwn] = useState<{ history: Seen[]; news: Video[]; videos: Video[]; later: Video[] }>(NO_VIDEOS);
  const youtubeRows = useMemo(() => cardRows({ ...youtubeOwn, feed: youtubeFeed.rows }), [youtubeOwn, youtubeFeed, lang]);
  /** What the opened Continue watching card shows (continue-card.ts). */
  const [continueTab, setContinueTab] = useState<ContinueTab>("all");
  /** What Secretary's YouTube opened on, and whether a video has the screen. */
  const [youtubeOpen, setYoutubeOpen] = useState<YoutubePlace | undefined>();
  const [youtubeOn, setYoutubeOn] = useState(false);
  // The profile's Nuvio collections, one home card each (collections.ts); the last pull shows at once.
  const [collectionCards, setCollectionCards] = useState<CollectionCard[]>(() => loadCards(ownStore, collectionOwner()));
  // Each folder's first titles, for its row in the opened collection card; the last load shows at once.
  const [folderTitles, setFolderTitles] = useState<Record<string, FolderTitle[]>>(() => loadFolderTitles(storage, collectionOwner()));
  // Secretary's own settings (Settings › Home screen and Apps): the features switched off and the apps hidden.
  const [prefs, setPrefs] = useState(() => loadSettings().home);
  /** The TV's night mode, for its layer and the header's moon. */
  const [nightSet, setNightSet] = useState(() => loadSettings().night);
  // The one accent and the type (glass tokens.ts) come from the settings, from the first frame and on every change.
  useMemo(() => applyLook(loadSettings().general), []);
  // The watch trackers the viewer connected (Settings › Accounts: Simkl), told what plays from the first frame.
  useMemo(() => startTrackers(), []);
  useEffect(() => startFriends((text) => flash(text, 6000)), []);
  useEffect(
    () =>
      onSettings((s) => {
        setPrefs(s.home);
        setNightSet(s.night);
        applyLook(s.general);
      }),
    [],
  );
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const [kept, setKept] = useState<Reminder[]>(() => localRem.list());
  const reminders = useMemo(() => remindersShown(prefs, orderReminders(kept)), [kept, prefs.reminders]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"home" | "search" | "signin" | "profiles" | "party" | "profile" | "lights" | "catalog" | "youtube">(() =>
    cloud.session.signedIn() ? "home" : accounts.all().length ? "profiles" : signInSkipped() ? "home" : "signin",
  );
  /** The account just signed in: "Who's watching?" opens on it. */
  const [signedInto, setSignedInto] = useState<string | undefined>();
  /** Picked on a phone, and has a PIN: it is typed here. */
  const [askPin, setAskPin] = useState<{ account: string; index: number } | null>(null);
  // The catalog browsed inside Secretary (catalog-host.tsx): what it opened on.
  const [catalog, setCatalog] = useState<CatalogEntry | null>(null);
  /** The catalog screen the search was opened from, to go back to with Back; null: the home. */
  const [searchFrom, setSearchFrom] = useState<CatalogEntry | null>(null);
  const [me, setMe] = useState<{ name: string; color?: string; img?: string } | null>(null);
  const [focus, setFocus] = useState<Focus>({ area: "row", col: 0, i: 0 });
  /** The latest focus, for callbacks that outlive a render. */
  const focusRef = useRef(focus);
  focusRef.current = focus;
  // Which titles the folded media cards show (card-covers.ts): one turn on from the last launch, then on every return
  // from the catalog and every few minutes while no media card is focused or open.
  const [coverTurn, setCoverTurn] = useState(() => {
    const next = (Number(readJson<number>(COVER_TURN_KEY)) || 0) + 1;
    writeJson(COVER_TURN_KEY, next);
    return next;
  });
  /** Whether a media card has focus now (set while the row renders): its covers wait. */
  const mediaFocused = useRef(false);
  useEffect(() => {
    const t = setInterval(() => {
      if (!mediaFocused.current && document.visibilityState !== "hidden") setCoverTurn((n) => n + 1);
    }, COVER_EVERY_MS);
    return () => clearInterval(t);
  }, []);
  /** The folders whose titles were asked for this visit. */
  const foldersAsked = useRef(new Set<string>());
  /** The addons of a profile that just started watching, on their way: its folders are read through them. */
  const listsIn = useRef<Promise<void>>(Promise.resolve());
  const [menuOpen, setMenuOpen] = useState(false);
  /** The mood strip under the lights button (mood-strip.tsx), while it is open. */
  const [stripOpen, setStripOpen] = useState(false);
  // Each media card's look (a long OK on it), and the menu while it is open: the card previews the menu's choice.
  const [cardStyles, setCardStyles] = useState<Record<string, CardStyle>>(() => loadCardStyles(ownStore));
  const [styleMenu, setStyleMenu] = useState<StyleMenu | null>(null);
  /** The cards the viewer took off the home row (a long OK, "Remove from home") or put back with the last card. */
  const [choice, setChoice] = useState<Choice>(() => loadChoice(ownStore));
  /** Those that are off, by that choice or the family manager's (catalog-kit lib/home/choice.ts). */
  const [managed, setManaged] = useState<Choice>(() => loadManaged(ownStore));
  /** A child's profile, or one whose settings are not known yet (catalog-kit lib/profilemode.ts). */
  const [mode, setMode] = useState(profileMode);
  const kids = mode !== "open";
  const [homeFailed, setHomeFailed] = useState(false);
  const hidden = useMemo(() => hiddenCards(choice, managed), [choice, managed]);
  /** Moves on when a title is marked from its menu, so the row shows its tick. */
  const [marks, setMarks] = useState(0);
  /** Suggestions taken off the picks (title menu, "Remove from suggestions"): the next trending title takes their place. */
  const [dismissed, setDismissed] = useState<string[]>(() => loadDismissed(ownStore));
  /** How each row of an opened media card draws its tiles (title menu, "Row look"), by `<card>/<row>`. */
  const [rowLooks, setRowLooks] = useState<Record<string, RowShape>>(() => loadRowLooks(ownStore));
  /** "Recommend me" on each media card's end bar, by card key: where the assistant's answer is, and how often it was asked. */
  const [recs, setRecs] = useState<Record<string, { state: RecState; n: number }>>({});
  // The reason beside them is in the language they were asked for in.
  useEffect(() => setRecs((r) => (Object.keys(r).length ? {} : r)), [lang]);
  /** The card whose picks just arrived, so focus can move onto them once the row is drawn. */
  const [recFocus, setRecFocus] = useState<string | null>(null);
  /** The menu on a title tile of an opened media card (a long OK), with what it acts on. */
  const [tileMenu, setTileMenu] = useState<{ menu: TileMenu; row?: string; target?: TileTarget; own?: readonly OwnLine[] } | null>(null);
  /** When OK went down on something a long press does more with; the hold pill shows from it (null: not holding). */
  const [holdSince, setHoldSince] = useState<number | null>(null);
  /** The remove menu on a card without a style menu: that card's key. */
  const [removeMenu, setRemoveMenu] = useState<CardMenu | null>(null);
  // The card order the viewer set (catalog-kit lib/home/order.ts), and the card being moved with the order it had, so Back can undo.
  const [order, setOrder] = useState<string[]>(() => loadOrder(ownStore));
  const [moving, setMoving] = useState<{ key: string; orig: string[] } | null>(null);
  const movingNow = useRef(false);
  movingNow.current = moving !== null;
  // The app shelf (shelf.ts): the viewer's order, the TV's inputs, the menu on an app, and the app being moved.
  const [appOrder, setAppOrder] = useState<string[]>(() => loadAppOrder(ownStore));
  const [inputs, setInputs] = useState<TvInput[]>([]);
  useEffect(() => setReturns(prefs.returnHome), [prefs.returnHome]);
  /** What was left halfway in the device's other apps (other-apps.ts). */
  const [allOthers, setOthers] = useState<OtherTitle[]>([]);
  /** Those the viewer took off Continue watching. */
  const [othersOff, setOthersOff] = useState(() => loadOthersOff(ownStore));
  const others = useMemo(() => othersShown(allOthers, othersOff), [allOthers, othersOff]);
  const leaveOthers = (name: string) => {
    if (!isAndroid()) return;
    const next = othersWithout(othersOff, name);
    setOthersOff(next);
    saveOthersOff(ownStore, next);
  };
  const [appMenu, setAppMenu] = useState<{ menu: TileMenu; app: ShelfItem } | null>(null);
  const [movingApp, setMovingApp] = useState<{ id: string; orig: string[] } | null>(null);
  const lastShelf = useRef(0);
  if (focus.area === "shelf") lastShelf.current = focus.i;
  const [trending, setTrending] = useState<Trending>(() => {
    try {
      const c = JSON.parse(storage.getItem(TRENDING_KEY) ?? "null") as { at: number; v: Trending } | null;
      return c?.v ?? NO_TRENDING;
    } catch {
      return NO_TRENDING;
    }
  });
  /** What the search screen opens with (the assistant's and the CDP scripts' searches). */
  const [query, setQuery] = useState("");
  /** The search was opened with the microphone key. */
  const [searchVoice, setSearchVoice] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  /** The sound system's state just asked for, shown until SmartThings reports it (a few seconds at most). */
  const [soundSet, setSoundSet] = useState<boolean | null>(null);
  const soundTimer = useRef<ReturnType<typeof setTimeout>>();
  /**
   * The picture mode as the TV itself reads it (catalog-kit lib/tvpicture.ts), read again on load, when Secretary comes back to the
   * screen, every half minute and after each change; undefined on a TV without the settings API. SmartThings' own
   * status for it is stale on this TV.
   */
  const [tvPicture, setTvPicture] = useState<string | undefined>(readTvPicture);
  /** The mood last set (moods.ts activeMood): the header's lights button shows its icon. */
  const [moodKey, setMoodKey] = useState<string | null>(activeMood);
  const [time, setTime] = useState(clock);
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [hearing, setHearing] = useState(false);
  /** The remote's microphone is not open yet. */
  const [micOpening, setMicOpening] = useState(false);
  /** What is understood so far, while it is being said. */
  const [said, setSaid] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const [speakingAudio, setSpeakingAudio] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | undefined>();
  const [audioRoute, setAudioRoute] = useState<AudioRouteState>(getAudioRouteState);
  const audioRouteRef = useRef(audioRoute);
  audioRouteRef.current = audioRoute;
  const [catalogCtx, setCatalogCtx] = useState<HostCatalogContext | null>(null);
  const catalogCtxRef = useRef(catalogCtx);
  catalogCtxRef.current = catalogCtx;
  /** The title page on screen and since when: "ça" is that title, rather than one the assistant showed before it. */
  const titlePage = useRef<{ id: string; at: number } | null>(null);
  const pageOf = catalogCtx?.screen === "detail" ? catalogCtx.title?.id : undefined;
  if (titlePage.current?.id !== pageOf) titlePage.current = pageOf ? { id: pageOf, at: Date.now() } : null;
  /** Assistant dock or full-screen conversation opened over a non-Home screen (Catalog, Detail, Mood). */
  const [extAssistant, setExtAssistant] = useState<null | "dock" | "chat">(null);
  const extAssistantRef = useRef(extAssistant);
  extAssistantRef.current = extAssistant;
  const [extDockIdx, setExtDockIdx] = useState(0);
  const [convFocus, setConvFocus] = useState<ConversationFocus>({ zone: "controls", i: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const lastHomeCol = useRef(0);
  if (focus.area === "row") lastHomeCol.current = focus.col ?? 0;
  const onWave = (v: number | null) => {
    setWaveLevel(v);
    const loud = v !== null && v > 0.08;
    setHearing((was) => (was === loud ? was : loud));
  };
  /** What the assistant just recommended: it replaces that kind's card items, and the card opens onto them. */
  const [found, setFound] = useState<{ kind: CatalogKind; query: string; prompt: string; reply: string; items: SearchResult[] } | null>(null);
  /** The card to put focus on once the row has been rebuilt (a card's index is only known then). */
  const [goto, setGoto] = useState<{ key: string; inside: boolean } | null>(null);
  const [weather, setWeather] = useState<Weather | null>(() => cachedWeather(storage));
  /** What the home reported lately (the phone came home, the vacuum finished), for the Recent row. */
  const [alerts, setAlerts] = useState<{ text: string; name?: string; at: number }[]>([]);
  const [themePref, setThemePref] = useState<ThemePref>(loadThemePref);
  const speakReplies = prefs.spokenReplies;
  /** The clip being recorded from the room microphone, or what is being said into an Android remote. */
  const recording = useRef<Recording | Hearing | null>(null);
  /** The microphone is being opened: a second press waits for it. */
  const opening = useRef(false);
  /** Auto-listen pauses when no microphone is connected, cleared automatically on `devicechange` or manual retry. */
  const keyboardOnly = useRef(false);
  const [glow, setGlow] = useState<string | undefined>();
  const speakTimer = useRef<ReturnType<typeof setTimeout>>();
  const [devices, setDevices] = useState<StDevice[]>([]);
  const [scenes, setScenes] = useState<StScene[]>([]);
  // The rooms of the homes the lights are in, for Settings › Automation: read once per set of homes.
  const [stRooms, setStRooms] = useState<StRoom[]>([]);
  const homesKey = [...new Set(devices.map((d) => d.locationId).filter((l): l is string => Boolean(l)))].sort().join(",");
  useEffect(() => {
    if (!homesKey || !homeConfigured()) return;
    let live = true;
    home.roomsIn(homesKey.split(",")).then(
      (r) => live && setStRooms(r),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [homesKey]);
  // Switches made in Settings › Automation count at once until a poll confirms them.
  useEffect(() => settled(devices), [devices]);
  const lux = useMemo(() => roomLux(devices), [devices]);
  setRoomLight(lux);
  const night = nightNow(nightSet);
  /** The header's moon; none on a child's home, which follows the TV's night mode but does not set it. */
  const moon = kids ? null : { mode: nightSet.mode, on: night.on };
  const theme = useMemo(() => themeFor(themePref, new Date().getHours(), lux), [themePref, time, lux]);
  const lastBack = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  /** What the TV's own assistant reads when it answers: the latest devices, scenes, forecast and focused title. */
  const lastFocusedTarget = useRef<{ type: CatalogKind; title: SlimTitle } | null>(null);
  const live = useRef({ devices, scenes, weather, continueItems, myList });
  /** The viewer's mood by key (set below, beside applyMood), for Ask's mood prompts and routines. */
  const moodBy = useRef<(key: MoodKey) => Promise<unknown>>(() => Promise.resolve());
  live.current = { devices, scenes, weather, continueItems, myList };
  const currentTitleTarget = (): { type: CatalogKind; title: SlimTitle } | null => {
    if (viewRef.current === "catalog" && catalogCtxRef.current?.title) {
      const ct = catalogCtxRef.current.title;
      return { type: ct.kind, title: ct };
    }
    return lastFocusedTarget.current;
  };
  const readFocusedTitle = async (): Promise<FocusedTitleContext | null> => {
    const pick =
      currentTitleTarget() ??
      (live.current.continueItems[0] ? { type: live.current.continueItems[0].type, title: live.current.continueItems[0].title } : null);
    if (!pick) return null;
    const meta = await Promise.race([
      fetchMeta(pick.type, pick.title.id).catch(() => null),
      new Promise<null>((r) => setTimeout(() => r(null), 4000)),
    ]);
    const spoilerMode = loadSettings().playback.spoilerProtection;
    const watched = watchedEpisodes(pick.title.id);
    const titleWatched = isTitleWatched(pick.title.id);
    const resume = live.current.continueItems.find((e) => e.title.id === pick.title.id);
    const videos = meta?.videos ?? [];
    const ordered = seasonsOf(videos).flatMap((s) => episodesOf(videos, s));

    let lastWatched: FocusedTitleContext["lastWatched"];
    if (resume?.episode) {
      const match = videos.find((v) => v.season === resume.episode!.season && v.episode === resume.episode!.episode);
      lastWatched = {
        label: episodeTag(resume.episode),
        name: match?.name ?? resume.episode.name,
        overview: match?.overview,
      };
    } else if (ordered.length && watched.size) {
      const seen = [...ordered].reverse().find((v) => watched.has(`${v.season}:${v.episode}`));
      if (seen) lastWatched = { label: episodeTag(seen), name: seen.name, overview: seen.overview };
    }

    let nextEp: FocusedTitleContext["nextEpisode"];
    if (pick.type !== "movie" && videos.length) {
      const candidate = resume?.episode
        ? (nextEpisode(videos, resume.episode.id) ?? defaultEpisode(videos, resume.episode.id, Date.now(), watched))
        : defaultEpisode(videos, undefined, Date.now(), watched);
      if (candidate) {
        nextEp = {
          label: episodeTag(candidate),
          name: candidate.name,
          overview: candidate.overview,
          unwatched: isSpoiler(candidate, { mode: "blur", watched, resumeId: resume?.episode?.id, titleWatched }),
        };
      }
    }

    return {
      id: pick.title.id,
      kind: pick.type,
      name: meta?.name ?? pick.title.name,
      year: meta?.year || pick.title.year || undefined,
      rating: meta?.rating || pick.title.rating || undefined,
      runtime: meta?.runtime,
      genres: meta?.genre,
      director: meta?.director,
      cast: meta?.cast,
      poster: meta?.poster ?? pick.title.poster,
      background: meta?.background ?? pick.title.background,
      description: meta?.description ?? pick.title.description,
      spoilerMode,
      lastWatched,
      nextEpisode: nextEp,
    };
  };
  const brain = useMemo(
    () =>
      localBrain({
        reminders: localRem,
        lights: (cmd) => runLights(cmd, live.current.devices, live.current.scenes),
        // Ask's "cinema mode", "movie night" and "goodnight" set the viewer's own moods, as the strip does.
        mood: (key) => moodBy.current(key),
        focusedTitle: readFocusedTitle,
        titleOpenedAt: () => titlePage.current?.at,
        continueWatching: () => live.current.continueItems.map((e) => ({ type: e.type, title: e.title })),
        myList: () =>
          [...live.current.myList]
            .sort((a, b) => b.addedAt - a.addedAt)
            .map((l) => ({ type: l.type, title: l.title })),
        setMyList: (wantSaved) => {
          const pick = currentTitleTarget();
          if (!pick) return null;
          const currently = inLibrary(pick.type, pick.title.id);
          if (currently !== wantSaved) {
            toggleLibrary(pick.type, pick.title);
            setMyList(loadLibrary());
          }
          return { name: pick.title.name, saved: wantSaved, item: { type: pick.type, title: pick.title } };
        },
        weather: async () => live.current.weather,
        geminiKey: GEMINI_KEY,
      }),
    [],
  );
  const [talk, setTalk] = useState(() => brain.state());

  const flash = (msg: string, ms = EXIT_WINDOW_MS) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), ms);
  };

  // Detect Bluetooth / room audio devices connected after Secretary started, and keep media/movies on TV speakers.
  // Not on Android: the sound is the device's own there, and the film should follow the viewer's earphones.
  const prevBluetooth = useRef(false);
  useEffect(() => {
    if (isAndroid()) return;
    const off = watchAudioDevices((next) => {
      setAudioRoute(next);
      if (next.hasMic) keyboardOnly.current = false;
      if (next.bluetooth && !prevBluetooth.current) {
        flash(`🔵 ${tr("Bluetooth speaker ready for Secretary")}`);
        if (viewRef.current === "catalog" && catalogCtxRef.current?.screen === "player") {
          void ensureTvSoundForMedia(live.current.devices, live.current.scenes, true);
        }
      }
      prevBluetooth.current = next.bluetooth;
    });
    const onWake = () => {
      if (document.visibilityState !== "hidden") void refreshAudioDevices();
    };
    document.addEventListener("visibilitychange", onWake);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onWake);
    };
  }, []);

  // When leaving the catalog or changing top-level screens, close any floating non-Home assistant bar.
  useEffect(() => {
    if (view !== "catalog") setCatalogCtx(null);
    if (view === "search" || view === "signin" || view === "profiles" || view === "party" || view === "profile" || view === "youtube") {
      recording.current?.cancel();
      stopPlayback();
      setExtAssistant(null);
    }
  }, [view]);

  // While AVPlay plays a film or episode: hide the assistant, stop any AI speech, and route TV media audio to TV speakers.
  const isPlayingMedia = (view === "catalog" && catalogCtx?.screen === "player") || (view === "youtube" && youtubeOn);
  const wasPlayingMedia = useRef(false);
  /** For what outlives a render. */
  const playingNow = useRef(isPlayingMedia);
  playingNow.current = isPlayingMedia;
  useEffect(() => {
    notePlaying(isPlayingMedia);
    if (isPlayingMedia) {
      recording.current?.cancel();
      stopPlayback();
      setExtAssistant(null);
      if (!isAndroid()) void ensureTvSoundForMedia(live.current.devices, live.current.scenes, audioRouteRef.current.bluetooth);
    } else if (wasPlayingMedia.current && !isAndroid()) {
      void restoreAiSoundAfterMedia(live.current.scenes);
      void refreshAudioDevices();
    }
    wasPlayingMedia.current = isPlayingMedia;
  }, [isPlayingMedia]);

  /** The one search (search.tsx), from the header, the Search key and CH-, here and inside the catalog; with no query, on the last one typed. */
  const openSearch = (q = "", voice = false) => {
    setQuery(voice || q.trim() ? q : lastSearch);
    setSearchVoice(voice);
    setSearchFrom(null);
    setView("search");
  };

  /** Types a new reminder with the TV keyboard and keeps it on this TV. */
  const newReminder = () => {
    const opened = getTvInputBridge().open("", {
      label: "New reminder",
      onCommit: (val) => {
        const text = val.trim();
        if (!text) return;
        const task = parseTask(text);
        setKept(localRem.add(task.text, task.due, Date.now(), task.dueAt));
        flash(tr("Reminder added"));
      },
    });
    if (!opened) flash(tr("No TV keyboard here"));
  };

  const pickTheme = (pref: ThemePref) => {
    setThemePref(pref);
    try {
      localStorage.setItem(THEME_KEY, pref);
    } catch {
      // the choice lasts until the app restarts
    }
    flash(THEME_LABEL[pref]);
  };

  /** A new answer: the wave speaks for a moment, and titles it found show inline in conversation or on the home card. */
  const onNewTurn = (turn: AssistantTurn) => {
    setAnswered(true);
    clearTimeout(speakTimer.current);
    speakTimer.current = setTimeout(() => setAnswered(false), SPEAK_MS);
    const inChatNow = (viewRef.current === "home" && focusRef.current.area === "chat") || extAssistantRef.current === "chat";
    showTurn(turn, viewRef.current === "home" && !inChatNow);
    if (inChatNow) {
      setConvFocus({ zone: "chips", i: 0 });
    } else if (viewRef.current !== "home") {
      if (turn.action === "resume" && turn.results?.[0]) {
        const hit = turn.results[0];
        const inProgress = live.current.continueItems.find((e) => e.title.id === hit.title.id);
        if (inProgress) resume(inProgress);
        else openHit(hit);
      } else if (turn.results?.length || turn.action === "title_info" || turn.action === "briefing" || turn.action === "weather") {
        setExtAssistant("chat");
        setConvFocus({ zone: "chips", i: 0 });
      } else {
        flash(turn.reply);
      }
    }
    if (turn.action === "reminder_added") setKept(localRem.list());
  };

  /** What an answer is about: films it recommends open the Cinema card (or Shows, Anime), the weather opens its card, and so on. */
  function showTurn(turn: AssistantTurn, here: boolean) {
    if (turn.action === "watch" && turn.results?.length) {
      const kind = turn.results[0].type;
      const m = MEDIA.find((k) => k.kind === kind);
      const items = turn.results.filter((r) => r.type === kind);
      setFound({ kind, query: turn.query ?? turn.prompt, prompt: turn.prompt, reply: turn.reply, items });
      void loadablePosters(items).then((good) => {
        if (good.length && good.length < items.length) setFound((f) => (f && f.prompt === turn.prompt && f.reply === turn.reply ? { ...f, items: good } : f));
      });
      if (m && here) setGoto({ key: m.key, inside: true });
    } else if (here && turn.action === "resume" && turn.results?.[0]) {
      const hit = turn.results[0];
      const inProgress = live.current.continueItems.find((e) => e.title.id === hit.title.id);
      if (inProgress) resume(inProgress);
      else openHit(hit);
    } else if (here && (turn.action === "title_info" || turn.action === "mylist_updated") && turn.results?.[0]) {
      const m = MEDIA.find((k) => k.kind === turn.results![0].type);
      if (m && focusRef.current.area !== "row") setGoto({ key: m.key, inside: false });
    } else if (here && turn.action === "weather") setGoto({ key: "weather", inside: true });
    else if (here && turn.action === "domotics_updated") setGoto({ key: "home", inside: false });
    else if (here && turn.action === "reminder_added") setGoto({ key: "reminders", inside: true });
  }

  /** An answer from the TV's assistant. */
  const showLocal = (turn: AssistantTurn) => {
    setTalk(brain.state());
    onNewTurn(turn);
  };

  /** Asks the assistant on the TV; `spoken` prompts get their answer read aloud too, unless replies are muted. */
  const send = async (prompt: string, spoken = false) => {
    const pref = themePrompt(prompt);
    if (pref) return pickTheme(pref);
    // "ripple test": the lights' ripple on request, from a fresh status, to try it (docs/smartthings.md).
    const rippleStyle = ripplePrompt(prompt);
    if (rippleStyle) {
      flash(`✨ ${rippleStyle === "launch" ? tr("Launch ripple") : tr("Open ripple")}`);
      return void playRippleTest(rippleStyle).catch(() => flash(tr("SmartThings didn't take that; try again")));
    }
    // A light, "the lights", a scene or the vacuum by name: straight to SmartThings, unless it is a multi-step routine.
    const act = !parseRoutine(prompt) && (devices.length || scenes.length) ? homeAction(prompt, devices, scenes, independentLights(), vocabulary("home", HOME_EN, prompt)) : null;
    if (act) {
      flash(act.reply);
      showLocal(brain.note(prompt, act.reply, "domotics_updated"));
      // A picture mode is set on the TV itself where it can be (tvpicture.ts), else by the scene or command.
      if (act.picture) {
        const want = act.picture;
        return void setPictureMode(want, devices, scenes).then(
          (mode) => {
            setTvPicture(readTvPicture() ?? mode);
            pollHomeSoon();
          },
          () => flash(tr("SmartThings didn't take that; try again")),
        );
      }
      const done =
        act.kind === "scene"
          ? home.runScene(act.scene.id)
          : Promise.all(act.targets.map((t) => home.command(t.device.id, t.commands)));
      return void done.then(pollHomeSoon, () => flash(tr("SmartThings didn't take that; try again")));
    }
    stopPlayback();
    setPendingPrompt(prompt);
    setAsking(true);
    const wantSpeech = speaksReply(prefs, spoken, VOICE_KEYS.speak);
    let speech: Uint8Array | null | undefined;
    try {
      const turn = await brain.ask(prompt);
      setAsking(false);
      setPendingPrompt(undefined);
      showLocal(turn);
      if (wantSpeech) speech = await speakGemini(turn.reply, GEMINI_KEY);
    } finally {
      setAsking(false);
      setPendingPrompt(undefined);
    }
    if (speech) {
      // The wave keeps speaking for as long as the reply plays, not just SPEAK_MS.
      clearTimeout(speakTimer.current);
      setAnswered(true);
      setSpeakingAudio(true);
      await play(speech, onWave);
      setSpeakingAudio(false);
      setAnswered(false);
    }
  };

  /**
   * The mic key: a clip from the room/Bluetooth microphone (docs/launcher.md, "Room microphone"), the key again to stop
   * early. Without a transcription key, or when no microphone is connected, manual presses fall back to the TV keyboard.
   */
  const listen = async (auto = false) => {
    const way = listenWay(prefsRef.current, { auto, kids: kidsMode(), hears: HEARS, hasKey: VOICE_KEYS.listen });
    if (!way) return;
    if (way === "search") return openSearch("", true);
    if (way === "keyboard") return openAsk();
    if (recording.current) return recording.current.stop();
    if (HEARS && way === "remote") return hearRemote();
    if (opening.current) return;
    if (auto && keyboardOnly.current) return;
    let rec: Recording;
    opening.current = true;
    try {
      rec = await record(onWave);
      keyboardOnly.current = false;
    } catch {
      opening.current = false;
      keyboardOnly.current = true;
      return auto ? undefined : openAsk();
    }
    opening.current = false;
    // Focus left the assistant while the microphone was opening: nothing to listen for.
    const stillListening =
      (viewRef.current === "home" && (focusRef.current.area === "ask" || focusRef.current.area === "chat")) ||
      extAssistantRef.current !== null;
    if (auto && !stillListening) return rec.cancel();
    recording.current = rec;
    setListening(true);
    const clip = await rec.done;
    recording.current = null;
    setListening(false);
    setHearing(false);
    if (!clip) return rec.cancelled ? undefined : flash(tr("Couldn't hear anything on {name}", { name: rec.name.match(/\(([^)]+)\)$/)?.[1] ?? tr("the microphone") }));
    setTranscribing(true);
    setAsking(true);
    let words = "";
    try {
      words = await transcribeOnTv(clip);
    } catch (e) {
      const reason = e instanceof VoiceError ? e.reason : "failed";
      if (reason === "no-assistant") {
        flash(tr("No assistant connected: check the API key"));
      } else {
        flash(reason === "no-speech" ? tr("Couldn't hear anything") : tr("Couldn't reach the assistant"));
      }
    } finally {
      setTranscribing(false);
      setAsking(false);
    }
    if (words) await send(words, true);
  };

  /** The same through an Android remote: the words show as they are said, and there is no clip to understand afterwards. */
  const hearRemote = async () => {
    stopPlayback();
    const h = hear({ onReady: () => setMicOpening(false), onLevel: onWave, onWords: setSaid });
    recording.current = h;
    setMicOpening(true);
    setListening(true);
    let words: string | null = null;
    try {
      words = await h.done;
      if (!words && !h.cancelled) flash(tr("Couldn't hear anything"));
    } catch (e) {
      flash(whyNot(e));
    }
    if (recording.current === h) {
      recording.current = null;
      setListening(false);
      setMicOpening(false);
      setHearing(false);
      setSaid("");
    }
    if (words) await send(words, true);
  };

  /** The words in a clip, straight from the TV: Groq's Whisper first when there is a key, Gemini after it. */
  const transcribeOnTv = async (clip: Uint8Array<ArrayBuffer>) => {
    let words: string | null = null;
    let refused = false;
    if (GROQ_KEY) {
      try {
        words = await transcribeGroq(clip, GROQ_KEY);
      } catch (e) {
        if (!(e instanceof AssistantUnavailable)) throw new VoiceError("failed");
        refused = true;
      }
    }
    if (words === null && GEMINI_KEY) {
      try {
        words = await transcribeGemini(clip, "audio/wav", GEMINI_KEY, fetch, true);
        refused = false;
      } catch (e) {
        throw new VoiceError(e instanceof AssistantUnavailable ? "no-assistant" : "failed");
      }
    }
    if (words === null) throw new VoiceError(refused ? "no-assistant" : "failed");
    if (!words) throw new VoiceError("no-speech");
    return words;
  };

  const toggleSpeech = () => {
    if (!VOICE_KEYS.speak) return flash(tr("Spoken replies need NEST_GEMINI_API_KEY in this build"));
    const next = !speakReplies;
    // A setting now (Settings › Home screen); saving also keeps the old nest.speak key in step.
    saveHome({ spokenReplies: next });
    flash(next ? `🔊 ${tr("Spoken replies on")}` : `🔇 ${tr("Spoken replies off")}`);
  };

  /** The TV keyboard, whose microphone key dictates; OK sends the prompt. */
  const openAsk = () => {
    setListening(true);
    const opened = getTvInputBridge().open("", {
      label: "Ask Secretary",
      onCommit: (val) => {
        setListening(false);
        if (val.trim()) void send(val.trim());
      },
      onCancel: () => setListening(false),
    });
    if (!opened) {
      setListening(false);
      flash(tr("No TV keyboard here"));
    } else if (VOICE_KEYS.listen) {
      flash(`🎤 ${tr("Listening")}`);
    }
  };

  /** Red and the Picture button: flips the TV between its two favourite picture modes through SmartThings. */
  const togglePicture = () => {
    togglePictureMode(devices, scenes).then(
      (mode) => {
        setTvPicture(readTvPicture() ?? mode);
        flash(tr("Picture mode: {mode}", { mode }));
        pollHomeSoon();
      },
      (e) => flash(e instanceof NestError ? e.message : tr("Couldn't reach the TV's picture mode")),
    );
  };

  /** The Sound button: the sound system on or off; the icon flips at once and SmartThings confirms a moment later. */
  const toggleSoundButton = () => {
    const sound = devices.find((d) => d.kind === "audio");
    toggleSound(devices, soundSet ?? sound?.on).then(
      (on) => {
        setSoundSet(on);
        clearTimeout(soundTimer.current);
        soundTimer.current = setTimeout(() => setSoundSet(null), 8000);
        flash(on ? `🔊 ${tr("Sound system on")}` : `🔇 ${tr("Sound system off")}`);
        pollHomeSoon();
      },
      (e) => flash(e instanceof NestError ? e.message : tr("Couldn't reach the sound system")),
    );
  };

  const refreshApps = () =>
    listApps().then(
      (raw) => {
        const next = visibleApps(raw, { pins: PINS, hide: HIDE, self: ownId(), trusted: isAndroid() });
        setApps((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
        (globalThis as { __sectv?: Record<string, unknown> }).__sectv = {
          ...(globalThis as { __sectv?: Record<string, unknown> }).__sectv,
          rawApps: raw,
          launch: launchApp,
        };
      },
      (e) => setError(String((e as Error)?.message ?? e)),
    );

  const refreshInputs = () => listInputs().then((next) => setInputs((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next)));
  const refreshOthers = () =>
    listOthers().then(
      (next) => setOthers((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next)),
      () => {},
    );
  // Allowed just now, in Settings.
  useEffect(() => onAndroid("watching", () => void refreshOthers()), []);

  /** Continue Watching from the Nuvio profile on this TV (every app's progress, and other devices'). */
  const wasKids = useRef(mode === "kids");
  /** The cards, their order and their looks, as the TV keeps them for this profile. */
  const readHome = () => {
    setChoice(loadChoice(ownStore));
    setManaged(loadManaged(ownStore));
    // The manager may have another language for this profile.
    void applyLanguage();
    const now = profileMode();
    setMode(now);
    keepKidsLock();
    // What was open for everyone is not for a child.
    if (now === "kids" && !wasKids.current) {
      setExtAssistant(null);
      setCatalog(null);
      setView((v) => (v === "profiles" || v === "signin" ? v : "home"));
      setFocus({ area: "header", i: HEADER_PROFILE });
    }
    wasKids.current = now === "kids";
    setOrder(loadOrder(ownStore));
    setAppOrder(loadAppOrder(ownStore));
    setCardStyles(loadCardStyles(ownStore));
    setRowLooks(loadRowLooks(ownStore));
  };
  const sendHome = useRef<ReturnType<typeof setTimeout>>();
  /** One at a time: two would each send what the other is bringing. */
  const homeSync = useRef<Promise<void>>(Promise.resolve());
  const refreshHome = () => {
    const owner = currentOwner();
    if (!owner) return;
    setHomeFailed(false);
    const [client, profile] = [cloud, cloud.session.profile()];
    homeSync.current = homeSync.current
      .then(() => syncHome(client, profile, ownedBy(owner)))
      // A card being moved keeps its place in the hand.
      .then(() => void (currentOwner() === owner && !movingNow.current && readHome()), () => void (currentOwner() === owner && setHomeFailed(true)));
  };
  /** The viewer changed the home: kept with the profile once they stop. */
  const homeChanged = () => {
    markUnsent(ownStore);
    clearTimeout(sendHome.current);
    sendHome.current = setTimeout(refreshHome, 1500);
  };

  const readYoutube = () => {
    const { lib, uploads } = youtubeNow();
    setYoutubeOwn(profileMode() === "open" ? { history: lib.history(), news: uploads.kept(lib.loud(), 40), videos: uploads.kept(lib.channels(), Infinity), later: lib.later() } : NO_VIDEOS);
  };
  // Back from a video: how far it got is on the card.
  useEffect(() => {
    if (view !== "youtube") readYoutube();
  }, [view]);
  /** The channels the profile follows, from and to Nuvio, then their new videos. Nothing for a child. */
  const refreshYoutube = async () => {
    if (profileMode() !== "open") return setYoutubeOwn(NO_VIDEOS);
    const { owner, lib, uploads } = youtubeNow();
    if (cloud.session.signedIn()) await lib.sync(cloud, cloud.session.profile()).catch(() => undefined);
    if (currentOwner() === owner) await readFeeds();
  };
  const moreFeeds = useRef<ReturnType<typeof setTimeout>>();
  const youtubeCardOpen = useRef(false);
  /** Someone who follows hundreds of channels has their feeds read in several goes, and none while something plays. */
  const readFeeds = async () => {
    clearTimeout(moreFeeds.current);
    const { owner, lib, uploads } = youtubeNow();
    const { left } = playingNow.current ? { left: 1 } : await uploads.refresh(lib.channels());
    if (currentOwner() !== owner) return;
    // Not under the remote: the card reads them once it is closed.
    if (!youtubeCardOpen.current) readYoutube();
    if (left) moreFeeds.current = setTimeout(() => void readFeeds(), FEEDS_EVERY_MS);
  };
  useEffect(() => () => clearTimeout(moreFeeds.current), []);
  // A channel followed or a video kept for later: with the profile once the viewer stops.
  useEffect(() => {
    let send: ReturnType<typeof setTimeout>;
    let off = () => {};
    const listen = () => {
      off();
      off = youtubeNow().lib.onChange((what) => {
        if (what !== "tv") return;
        readYoutube();
        clearTimeout(send);
        send = setTimeout(() => void refreshYoutube(), 1500);
      });
      readYoutube();
    };
    listen();
    const offOwner = onOwner(listen);
    return () => {
      off();
      offOwner();
      clearTimeout(send);
    };
  }, []);

  const refreshCloud = async () => {
    if (!cloud.session.signedIn()) {
      setCollectionCards([]);
      setMyList([]);
      return setContinueItems([]);
    }
    // The collections and My List come on their own: a failed pull keeps what is shown.
    const owner = collectionOwner();
    refreshHome();
    // After it: only then is it known whether the profile is a child's.
    void homeSync.current.then(refreshYoutube);
    if (owner) {
      void pullCollections(cloud, cloud.session.profile()).then(
        (got) => {
          if (!got) return;
          const cards = toCards(got.collections);
          saveCards(ownedBy(owner), owner, cards);
          if (collectionOwner() === owner) setCollectionCards(cards);
        },
        () => {},
      );
    }
    await refreshLists();
    // Only now is it known whether the profile is a child's, which has no MDBList. What it brings shows as it comes.
    await homeSync.current;
    if (await connectMdblist().catch(() => false)) {
      startTrackers();
      await refreshLists();
    }
  };

  const seenNow = useRef("");
  /** Continue watching, the watched marks and My List, from here and from the profile. Offline, what is here stays. */
  const refreshLists = async () => {
    const still = sameOwner();
    // The row is drawn again only for what is new: a return home where nothing changed costs no frame.
    const show = () => {
      if (!still()) return;
      setContinueItems(unlessSame(continueWatching()));
      setMyList(unlessSame(loadLibrary()));
      const seen = [...tickedIds()].join();
      if (seen !== seenNow.current) setMarks((n) => n + 1);
      seenNow.current = seen;
    };
    // What was just watched or marked here is known already.
    show();
    await Promise.all([syncAllResume(), syncLibrary()]).then(show, () => {});
    if (still() && (await findNext().catch(() => false))) show();
  };

  /** The profile on this TV, for the avatar; a fresh account shows as "Main". */
  const refreshMe = async () => {
    if (!cloud.session.signedIn()) return setMe(null);
    const still = sameOwner();
    try {
      const [list, images] = await Promise.all([listProfiles(cloud), avatarCatalog(cloud)]);
      if (!still()) return;
      const p = list.find((x) => x.index === cloud.session.profile()) ?? list[0];
      setMe({ name: p.name, color: p.color, img: avatarImage(p, images) });
    } catch {
      if (still()) setMe((m) => m ?? { name: "Nuvio" });
    }
  };

  // Another profile watches: the home is its own from this frame on, from what the TV keeps of it, then from Nuvio.
  // Nothing of the last one stays, also with no network.
  const bringLists = () => {
    listsIn.current = import("@secretary/catalog-kit").then((m) => m.syncLists(cloud)).catch(() => {});
  };
  useEffect(
    () => {
      // Watching since before lists were kept for each profile: this one's are not here yet.
      if (currentOwner() && !ownStore.getItem("sectv.nuvio.addonSync")) bringLists();
      return onOwner(() => {
        const owner = currentOwner();
        // A child's session ended: nobody watches, which is no reason to open the home to everyone.
        if (!owner && kidsLocked() && accounts.all().length) setView("profiles");
        lastSearch = "";
        shareCloud(cloud);
        setContinueItems(owner ? continueWatching() : []);
        setMe(null);
        setMyList(owner ? loadLibrary() : []);
        setCollectionCards(loadCards(ownStore, owner));
        setFolderTitles(loadFolderTitles(storage, owner));
        foldersAsked.current.clear();
        readHome();
        setDismissed(loadDismissed(ownStore));
        setOthersOff(loadOthersOff(ownStore));
        setYoutubeFeed(loadFeed(ownStore, youtubeAuth().signedIn() ?? "").feed);
        setRecs({});
        setFound(null);
        setQuery("");
        if (owner) bringLists();
      });
    },
    [],
  );

  const picked = (account: string, p: Profile) => {
    setSignedInto(undefined);
    setAskPin(null);
    // Set first: the card looks, lists and settings follow it (onOwner above).
    accounts.select(account, p.index);
    setMe({ name: p.name, color: p.color });
    void refreshCloud();
    setView("home");
    setFocus({ area: "header", i: HEADER_PROFILE });
    void refreshMe();
    flash(tr("Watching as {name}", { name: p.name }));
  };

  useEffect(() => {
    void refreshMe();
    void refreshApps();
    void refreshInputs();
    void refreshOthers();
    void refreshCloud();
    // The remote changes the picture mode without Secretary knowing: the TV is read again when Secretary comes back to
    // the screen or gets the window back (the TV's own menu took it), and with the clock.
    const readPicture = () => setTvPicture(readTvPicture());
    const onWake = () => {
      if (document.visibilityState === "hidden") return;
      setTime(clock());
      void refreshCloud();
      // An app installed or taken off meanwhile.
      void refreshApps();
      void refreshInputs();
      void refreshOthers();
      readPicture();
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", readPicture);
    // Nothing to draw behind another app: on a Samsung TV the page runs on there (home-return.ts).
    const t = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      setTime(clock());
      readPicture();
    }, 30_000);
    return () => {
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", readPicture);
      clearInterval(t);
    };
  }, []);

  // The wallpaper and its frost are drawn once per theme; a poster's colour is a crossfaded layer over them (MoodTint), never a redraw.
  useEffect(() => onLightFx(setFx), []);
  const moodOn = effective(fx).mood;
  const shownMood = moodOn ? mood : null;
  // At night the focus rings and fills (the picked card's ring too) take the poster's colour; in daylight, or with Poster colour off, the theme accent.
  useFocusRing(theme === "day" ? null : shownMood, ".nest-col-ring.is-on");
  useEffect(() => {
    let live = true;
    const t = setTimeout(
      () => {
        void backdropFor(TINTS.orange, theme, null, "none").then(
          (b) => live && setBackdrop(b),
          (e) => console.warn("[nest] backdrop failed", e),
        );
      },
      backdrop ? 250 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [theme]);

  // Due reminders kept on the TV: one timer to the next upcoming `dueAt`, deferred while AVPlay owns the video plane.
  useEffect(() => {
    if (!prefs.reminders) return;
    const checkDue = () => {
      if (!prefsRef.current.reminders || document.visibilityState === "hidden") return;
      if (document.documentElement.classList.contains("avplay")) return;
      const fired = localRem.fireDue();
      if (!fired.length) return;
      setKept(localRem.list());
      const line = `⏰ ${tr("Reminder: {what}", { what: fired.map((r) => r.text).join(" · ") })}`;
      flash(line, REMINDER_TOAST_MS);
      const at = Date.now();
      setAlerts((prev) => [...fired.map((r) => ({ text: `⏰ ${r.text}`, at })), ...prev].slice(0, MAX_RECENT));
    };
    checkDue();
    const nextAt = localRem.nextDueAt();
    const timer = nextAt !== null ? setTimeout(checkDue, Math.max(0, Math.min(nextAt - Date.now(), 60 * 60_000))) : undefined;
    const onWake = () => {
      if (document.visibilityState !== "hidden") checkDue();
    };
    document.addEventListener("visibilitychange", onWake);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [kept, prefs.reminders, view]);

  // Weather straight from the TV (the SmartThings home, else the build's place).
  useEffect(() => {
    const get = async () => {
      const w = await refreshWeather({
        store: storage,
        locations: homeConfigured() ? () => home.locations() : undefined,
        env: WEATHER_ENV,
      }).catch(() => null);
      if (w) setWeather(w);
    };
    void get();
    const t = setInterval(get, WEATHER_POLL_MS);
    return () => clearInterval(t);
  }, []);

  // Genre rows, once a day from the catalogs.
  useEffect(() => {
    void refreshDiscover(storage, (kind, genre) => discoverCatalog(kind, genre)).then((d) => Object.keys(d).length && setDiscover(d));
  }, []);

  // The YouTube feed, once an hour (a pull is good for that long), and at once after a sign-in or sign-out.
  useEffect(() => {
    const get = () => {
      const owner = currentOwner();
      void refreshFeed(ownedBy(owner), youtubeSources()).then(({ feed }) => currentOwner() === owner && feed.rows.length && setYoutubeFeed(feed), () => undefined);
      void refreshYoutube();
    };
    get();
    const t = setInterval(get, 60 * 60_000);
    const off = onYoutubeAccount(get);
    return () => {
      clearInterval(t);
      off();
    };
  }, []);

  // SmartThings straight from the TV (docs/smartthings.md): the devices' status every 15 s while Nest is on screen,
  // with a toast for what changed (the phone came home, the vacuum finished), and the scenes once.
  const lastDevices = useRef<StDevice[] | null>(null);
  const homeTimer = useRef<ReturnType<typeof setTimeout>>();
  const homeSignInNoted = useRef(false);
  const scenesLoaded = useRef(false);
  const pollHome = () => {
    if (!homeConfigured() || document.visibilityState === "hidden") return;
    home.devices().then(
      (next) => {
        if (lastDevices.current) {
          const news = alertsShown(prefsRef.current, homeAlerts(lastDevices.current, next));
          for (const a of news) flash(tr(a.text, { name: a.name }));
          if (news.length) setAlerts((prev) => [...news.map((a) => ({ text: a.text, name: a.name, at: Date.now() })), ...prev].slice(0, MAX_RECENT));
        }
        // The first status read of this run (Nest just opened): the ripple down the side lights.
        if (lastDevices.current === null) {
          // With the splash on, the lights swell warm with the bird; otherwise the open ripple, as before.
          (effective(lightFx()).splash ? playSplashRipple(next) : playOpenRipple(next)).catch((e) => console.warn("[nest] open ripple", e));
        }
        noteStatus(next);
        lastDevices.current = next;
        setDevices((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
        // Scenes once per run, after the first poll that works (the sign-in may come after Nest started).
        if (!scenesLoaded.current) {
          scenesLoaded.current = true;
          home.scenes().then(setScenes, (e) => {
            scenesLoaded.current = false;
            console.warn("[nest] SmartThings scenes", e);
          });
        }
      },
      (e: unknown) => {
        console.warn("[nest] SmartThings devices", e);
        // The refresh token lapsed (29 days unused) or was revoked: say so once, not every 15 s.
        if ((e as { status?: number }).status === 401 || (e as { status?: number }).status === 400) {
          if (!homeSignInNoted.current) flash(tr("SmartThings needs signing in again (smartthings.mjs authorize)"));
          homeSignInNoted.current = true;
        }
      },
    );
  };
  /** After a command: SmartThings takes a moment to report the new state. */
  const pollHomeSoon = () => {
    clearTimeout(homeTimer.current);
    homeTimer.current = setTimeout(pollHome, 1500);
  };
  useEffect(() => {
    if ((view !== "home" && view !== "lights") || !homeConfigured()) return;
    pollHome();
    const t = setInterval(pollHome, HOME_POLL_MS);
    return () => clearInterval(t);
  }, [view]);

  // The lights' ripples (docs/smartthings.md): a quick one before another app opens, and the slow one when Nest comes
  // back to the screen after a while away (the first one, at start, is in pollHome).
  useEffect(() => {
    onBeforeLaunch(rippleBeforeLaunch);
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.visibilityState === "hidden") return void (hiddenAt = Date.now());
      mediaReleased();
      if (hiddenAt && Date.now() - hiddenAt > RIPPLE_AWAY_MS) playOpenRipple().catch((e) => console.warn("[nest] open ripple", e));
      hiddenAt = 0;
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      onBeforeLaunch(null);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Recent: the assistant's latest answers and the home's latest news, newest first, then Continue Watching.
  // The same prompt asked again shows once, as its newest answer.
  const recentTurns = talk.turns
    .filter((t) => t.action !== "error")
    .reverse()
    .filter((t, k, all) => all.findIndex((u) => u.prompt.toLowerCase() === t.prompt.toLowerCase()) === k)
    .slice(0, MAX_RECENT);
  const latest: RecentCard[] = [
    ...recentTurns.map((t) => ({
      kind: "answer" as const,
      key: `t${t.id}`,
      at: t.at,
      action: t.action,
      prompt: t.prompt,
      reply: t.reply,
    })),
    ...alerts.map((a) => ({ kind: "alert" as const, key: `a${a.at}:${a.text}${a.name ?? ""}`, at: a.at, text: a.text, name: a.name })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_RECENT);
  // A new card moves the whole row (67-83 ms frames on the TV), so the row catches up once Nest is idle again and the
  // answer rises in the Ask panel on its own (docs/performance.md, "Voice").
  const [recent, setRecent] = useState<RecentCard[]>(latest);
  const latestKey = latest.map((c) => c.key).join();
  const idle = !listening && !asking && !answered;
  useEffect(() => {
    if (idle) setRecent(latest);
  }, [latestKey, idle]);

  // Trending titles for the cards with nothing in progress: once a day, from the TV.
  useEffect(() => {
    try {
      const c = JSON.parse(storage.getItem(TRENDING_KEY) ?? "null") as { at: number } | null;
      if (c && Date.now() - c.at < TRENDING_TTL_MS) return;
    } catch {
      // fetch again
    }
    void Promise.all((["movie", "series", "anime"] as const).map((k) => discoverCatalog(k, undefined).catch(() => []))).then(
      ([movie, series, anime]) => {
        if (!movie.length && !series.length && !anime.length) return;
        const v = { movie, series, anime };
        setTrending(v);
        storage.setItem(TRENDING_KEY, JSON.stringify({ at: Date.now(), v }));
      },
    );
  }, []);

  // The row: one card per app, each laid out for what it holds (docs/launcher.md, "Home screen").
  const failed = (name: string) => () => flash(tr("Couldn't open {name}", { name }));
  // Resuming opens the title's page inside Secretary and plays it there.
  const playTitle = (type: CatalogKind, title: SlimTitle, autoPlay = true) => browse({ type, open: { type, title, autoPlay } });
  // Settings › Playback › Resume from Continue watching: play at once, or open the title's page first.
  const resume = (e: UnifiedResumeEntry) => playTitle(e.type, e.title, loadSettings().playback.resumeAtOnce);
  const openHit = (r: SearchResult) => browse({ type: r.type, open: { type: r.type, title: r.title } });
  /** "Recommend me" on a media card's end bar: taste-aware picks of its kind become a row on the card (recommend.ts). */
  const askRecommend = (key: string, kind: CatalogKind, shown: ReadonlySet<string>) => {
    const n = recs[key]?.n ?? 0;
    const byId = new Map<string, string[]>();
    for (const d of DISCOVER) {
      for (const r of discover[d.key] ?? []) {
        const list = byId.get(r.title.id);
        if (list) {
          if (!list.includes(d.genre)) list.push(d.genre);
        } else {
          byId.set(r.title.id, [d.genre]);
        }
      }
    }
    const taste = {
      watching: continueItems.map((e) => ({
        id: e.title.id,
        name: e.title.name,
        kind: e.type,
        genres: byId.get(e.title.id),
        description: e.title.description,
      })),
      saved: [...myList]
        .sort((a, b) => b.addedAt - a.addedAt)
        .map((l) => ({
          id: l.title.id,
          name: l.title.name,
          kind: l.type,
          genres: byId.get(l.title.id),
          description: l.title.description,
        })),
    };
    const excluded = new Set([...shown, ...dismissed, ...tickedIds()]);
    setRecs((r) => ({ ...r, [key]: { state: { status: "loading" }, n } }));
    void recommend(kind, n, excluded, (intent) => discoverCatalog(intent.kind, intent.genre), taste).then((state) => {
      setRecs((r) => ({ ...r, [key]: { state, n: n + 1 } }));
      if (state.status === "ready") setRecFocus(key);
    });
  };
  /** Shows the catalog inside Secretary, on its home or on what `entry` names. */
  const browse = (entry: CatalogEntry) => {
    if (entry.hub && kidsMode()) return flash(tr(NOT_FOR_KIDS));
    setExtAssistant(null);
    setCatalog(entry);
    setView("catalog");
  };
  // The catalog runs the cinema scenes from the grant it finds in `sectv.home` (catalog-kit lib/home.ts): Secretary writes
  // it as the catalog opens and keeps it fresh while it is open (a personal token lasts an hour, and the restore scene
  // runs when the film ends).
  useEffect(() => {
    if (view !== "catalog") return;
    const put = () => void homeGrant().then((g) => g && saveHomeGrant(g), () => {});
    put();
    const t = setInterval(put, 20 * 60_000);
    return () => clearInterval(t);
  }, [view]);
  /** Back from the search: to the catalog screen it was opened from (as first opened, never playing), else home. */
  const closeSearch = () => {
    const from = searchFrom;
    setSearchFrom(null);
    if (from) browse({ ...from, open: from.open && { ...from.open, autoPlay: false, room: undefined } });
    else setView("home");
  };
  /** The catalog's search keys and buttons (and a title page's header) open Secretary's one search in its place. */
  const searchFromCatalog = (q = "", voice = false) => {
    const from = catalog;
    setCatalog(null);
    openSearch(q, voice);
    setSearchFrom(from);
  };
  /** The catalog screen Settings was opened from (the header's settings button), to come back to with Back. */
  const settingsFrom = useRef<CatalogEntry | null>(null);
  const leaveCatalog = () => {
    setExtAssistant(null);
    const back = settingsFrom.current;
    settingsFrom.current = null;
    if (back && catalog?.hub) return browse({ ...back, open: back.open && { ...back.open, autoPlay: false, room: undefined } });
    setCatalog(null);
    setView("home");
    // Watching in the catalog moved progress, My List and collections: Nest's cards read them again.
    void refreshCloud();
  };

  // The phones paired with this TV (phone.ts): what they may ask of these screens.
  const phoneHost: PhoneHost = {
    who: () => (currentOwner() && me ? { name: me.name, color: me.color, img: me.img, kids, mark: ownerMark(currentOwner()) } : null),
    search(text) {
      if (view === "profiles" || view === "signin" || waiting) return "nobody";
      if (view === "youtube") setView("home");
      if (view === "catalog") searchFromCatalog(text);
      else openSearch(text);
      return null;
    },
    async open(t, play, episode) {
      if (view === "profiles" || view === "signin" || waiting) return "nobody";
      if (!(await mayOpen(t))) return "child";
      setSearchFrom(null);
      settingsFrom.current = null;
      const title = { id: t.id, name: t.name, year: t.year ?? "", rating: "", ...(t.poster && { poster: t.poster }), ...(t.background && { background: t.background }) };
      phoneNow.current.browse({ type: t.type, open: { type: t.type, title, autoPlay: play, episode }, turn: ++phoneTurn.current });
      return null;
    },
    people: () =>
      accounts.all().filter((a) => a.client.session.signedIn()).flatMap((a) =>
        a.profiles.map((p) => ({
          id: ownerMark(`${a.id}:${p.index}`), name: p.name, color: p.color, locked: !!p.locked, on: currentOwner() === `${a.id}:${p.index}`,
          ...(p.avatarUrl ? { img: p.avatarUrl } : p.avatarId && { avatar: p.avatarId }),
        }))),
    async pick(id) {
      const a = accounts.all().find((x) => x.client.session.signedIn() && x.profiles.some((p) => ownerMark(`${x.id}:${p.index}`) === id));
      if (!a) return "gone";
      // Read again first: a PIN may have been set on it since.
      const list = await listProfiles(a.client).catch(() => a.profiles);
      accounts.keepProfiles(a.id, list);
      const p = list.find((x) => ownerMark(`${a.id}:${x.index}`) === id);
      if (!p) return "gone";
      if (currentOwner() === `${a.id}:${p.index}` && view !== "profiles") return null;
      phoneNow.current.host.home();
      setCatalog(null);
      if (!p.locked) return picked(a.id, p), null;
      setAskPin({ account: a.id, index: p.index });
      setView("profiles");
      return "pin";
    },
    home: () => goHomeNow.current(),
    videos: async (text) => {
      const m = await import("./phone-youtube.ts");
      return text ? m.youtubeFind(text) : m.youtubeRows(youtubeFeed.rows);
    },
    async video(id, act) {
      if (view === "profiles" || view === "signin" || waiting) return "nobody";
      const v = await (await import("./phone-youtube.ts")).videoNamed(id);
      if (!v) return "gone";
      if (act === "play") {
        if (view !== "youtube") phoneNow.current.host.home();
        phoneNow.current.watch(v);
      } else {
        youtubeNow().lib.setLater(v, act === "later");
        readYoutube();
      }
      return null;
    },
    signedIn(account) {
      setAskPin(null);
      setSignedInto(account);
      setCatalog(null);
      setView("profiles");
    },
    changed() {
      // A list made or filled on the phone: its addon may be new here, and what a card's folders held is asked for again.
      bringLists();
      foldersAsked.current.clear();
      void refreshCloud();
    },
    say: (text) => flash(text, 4000),
  };
  const phoneTurn = useRef(0);
  const phoneNow = useRef<{ host: PhoneHost; browse: typeof browse; watch: (v: Video) => void }>(null!);
  phoneNow.current = { host: phoneHost, browse, watch: (v) => watchYoutube(v) };
  useEffect(
    () =>
      startPhone({
        who: () => phoneNow.current.host.who(),
        search: (text) => phoneNow.current.host.search(text),
        open: (t, play, episode) => phoneNow.current.host.open(t, play, episode),
        people: () => phoneNow.current.host.people(),
        pick: (id) => phoneNow.current.host.pick(id),
        home: () => phoneNow.current.host.home(),
        videos: (text) => phoneNow.current.host.videos(text),
        video: (id, act) => phoneNow.current.host.video(id, act),
        signedIn: (account) => phoneNow.current.host.signedIn(account),
        changed: () => phoneNow.current.host.changed(),
        say: (text) => phoneNow.current.host.say(text),
      }),
    [],
  );
  useEffect(phoneChanged, [me?.name, me?.img, mode, view]);

  // The Home button (home-button.ts): from a film, a title page or a menu here, or from another app, the first card.
  const goHome = () => {
    recording.current?.cancel();
    stopPlayback();
    getTvInputBridge().close();
    setStyleMenu(null);
    setRemoveMenu(null);
    setTileMenu(null);
    if (moving) setOrder(moving.orig);
    setMoving(null);
    setAppMenu(null);
    if (movingApp) setAppOrder(movingApp.orig);
    setMovingApp(null);
    lastShelf.current = 0;
    setMenuOpen(false);
    setStripOpen(false);
    setExtAssistant(null);
    // Nobody watches yet: that screen is the way in.
    if (view === "profiles" || view === "signin") return;
    settingsFrom.current = null;
    setSearchFrom(null);
    if (catalog) {
      setCatalog(null);
      // A film closed by it is only now sending its place: read back after that.
      setTimeout(() => void refreshCloud(), 1500);
    }
    setView("home");
    setFocus({ area: "row", col: 0, i: 0 });
  };
  const goHomeNow = useRef(goHome);
  goHomeNow.current = goHome;
  useEffect(() => onHomeButton(() => goHomeNow.current()), []);
  useEffect(() => tellKids(kids), [kids]);

  const openExternalAssistant = (how: "voice" | "dock" | "chat") => {
    if (kids) return;
    if (how === "voice") {
      setExtAssistant("chat");
      setConvFocus({ zone: "controls", i: 0 });
      void listen(false);
    } else if (how === "chat") {
      setExtAssistant("chat");
      setConvFocus({ zone: "controls", i: 0 });
    } else {
      setExtDockIdx(0);
      setExtAssistant("dock");
    }
  };


  const pictureMode = pictureNow(devices, tvPicture);

  const soundOn = soundSet ?? devices.find((d) => d.kind === "audio")?.on;
  const openReminders = reminders.filter((r) => !r.completed).length;
  const headerPerson = { name: me?.name ?? "Secretary", color: me?.color, img: me?.img };
  const embeddedHost: EmbeddedHost = {
    // One Nuvio client for the page: the catalog uses Nest's, so there is one session in memory and one refresh.
    cloud,
    // The catalog home draws Secretary's header too, with the same person top left.
    person: headerPerson,
    onExit: leaveCatalog,
    onSearch: searchFromCatalog,
    assistantOpen: extAssistant !== null,
    onAssistant: kids ? undefined : openExternalAssistant,
    onContext: setCatalogCtx,
    // What Secretary adds to Settings: YouTube to Playback; the effects, routines and lights the Mood panel's moods are
    // built from to Automation; the watch trackers and the phones to Accounts; new versions of Secretary to System.
    settingsParts: [
      ...(kids ? [] : [youtubePart(youtubeNow().lib)]),
      ...(homeConfigured()
        ? [smartThingsPart({ devices, scenes, rooms: stRooms, command: (id, c) => home.command(id, c), onChange: () => pollHomeSoon() })]
        : []),
      accountsPart(),
      ...(PHONE_URL ? [phonesPart()] : []),
      updatesPart(),
    ],
    smartThings: homeConfigured(),
    voice: VOICE_KEYS,
    // Settings › Home screen lists what the Apps card could show; the TV's own settings have their place in the profile menu.
    apps: appsOnCard(apps, [], OWN_PLACES).map((a) => ({
      id: a.id,
      name: a.name.replace(/^Secretary\s+/, ""),
      note: a.id === YOUTUBE_APP_ID ? tr("Has its own card on the home screen too") : undefined,
    })),
    // Secretary's one header, which the catalog's title pages draw collapsed to the clock (catalog-kit host.ts).
    header: {
      time,
      person: headerPerson,
      buttons: headerButtons(pictureMode, soundOn, openReminders, moodKey, moon),
      press: (at) => {
        const i = at === "person" ? HEADER_PROFILE : HEADER_ORDER[at];
        // Search keeps the title page to come back to with Back.
        if (i === HEADER_SEARCH) return searchFromCatalog();
        // Settings opens in the catalog anew; Back from it comes back to this screen (leaveCatalog).
        if (i === HEADER_SETTINGS && catalog && !catalog.hub && !kids) {
          const from = catalog;
          leaveCatalog();
          pressHeader(i);
          settingsFrom.current = from;
          return;
        }
        // Picture, sound and night mode act in place; the rest are Secretary's own screens, so the catalog gives the screen back.
        if (!IN_PLACE.includes(i) && !(kids && i === HEADER_SETTINGS)) leaveCatalog();
        pressHeader(i);
      },
    },
  };
  // The anime rule (catalog-kit lib/animeguard.ts): a title the catalog knows is anime shows only on the Anime card.
  // The ids come from the anime catalogs, and from the Anime card's own picks and genre rows.
  const [animeRev, setAnimeRev] = useState(0);
  useEffect(() => void animeImdbIds().then(() => setAnimeRev((r) => r + 1), () => {}), []);
  const animeIds = useMemo(() => {
    noteAnime([...trending.anime, ...DISCOVER.filter((d) => d.kind === "anime").flatMap((d) => discover[d.key] ?? [])].map((r) => r.title.id));
    return new Set(knownAnime());
  }, [animeRev, trending, discover]);
  const launchYoutube = (payload?: string) =>
    void rippleBeforeLaunch()
      .catch(() => undefined)
      .then(() => openYoutube(payload))
      .catch(failed("YouTube"));
  const showYoutube = (at?: YoutubePlace) => {
    if (kids) return;
    setYoutubeOpen(at);
    setView("youtube");
  };
  // Without the hosted player page a video plays in the YouTube app.
  const watchYoutube = (video?: Video) => (video && !kids && !YOUTUBE_PLAYER_URL ? launchYoutube(watchPayload(video.id)) : showYoutube(video && { on: "watch", video }));
  const videoLines = (v: Video): OwnLine[] =>
    videoMenu(v, youtubeNow().lib, { channel: (c) => showYoutube({ on: "channel", ...c }), app: (id) => void launchYoutube(watchPayload(id)) }).map((l) => ({
      ...l,
      run() {
        const said = l.run();
        readYoutube();
        return said;
      },
    }));
  const leaveOther = (o: OtherTitle): string => {
    leaveOthers(o.title);
    return tr("{name} removed from Continue watching", { name: o.title });
  };
  // The row is built again only when what it shows changes, never for a key press: moving the remote built and drew every
  // card anew, 88 ms a press on a Chromecast (docs/performance.md). What a card does goes through `act`, the latest
  // render's functions, so a card built a while ago never acts on old state.
  const act = useRef<RowActions>(null!);
  const lights = useMemo(() => lightCount(devices), [devices]);
  // The day for the calendar, and the hour for the greeting.
  const hourNow = new Date().toDateString() + new Date().getHours();
  const today = useMemo(() => new Date(), [hourNow]);
  const buildRow = () => {
    const progressOf = (e: UnifiedResumeEntry) => (e.durSec > 0 ? e.posSec / e.durSec : undefined);
    /** A title's card artwork: what the lookup brought, else the cache's (or the catalog's own) art, for the first frame. */
    const artOf = (kind: CatalogKind, t: SlimTitle): TitleArt => arts[`${kind}:${t.id}`] ?? cachedTitleArt(kind, t, "card");
    /** The titles whose artwork is looked up: those the folded cards and Continue watching show. */
    const artWanted: { kind: CatalogKind; title: SlimTitle }[] = [];
    // One entry per title: a show synced from a phone under one id and played here under another is one tile.
    // Without an Anime card, anime in progress or saved is among the shows and films; suggestions still leave it out.
    const shelf = kids || hidden.includes("anime") ? foldAnime : onlyKind;
    const byKind = (k: CatalogKind) => oneEach(shelf(k, continueItems, animeIds), (e) => e.title);
    /** The titles the folded cards already show, so the next card shows others. */
    const onCovers = new Set<string>();
    const columns: RowColumn[] = [];
    /** The artwork behind each column's items, for the glow. */
    const art: ({ src: string; type: CatalogKind } | undefined)[][] = [];
    const push = (col: RowColumn, pics: ({ src: string; type: CatalogKind } | undefined)[] = []) => {
      if (kids ? !kidsCard(col.key) : hidden.includes(col.key)) return;
      columns.push(col);
      art.push(pics);
    };
    // The assistant's own card leads the row: OK opens the full chat. The weather and the calendar follow it.
    const brief = briefing(today, me?.name, reminders.filter((r) => !r.completed));
    push({
      kind: "assistant",
      key: "assistant",
      label: tr("Assistant"),
      greeting: brief.greeting,
      lines: brief.lines,
      run: () => {
        setConvFocus({ zone: "controls", i: 0 });
        setFocus({ area: "chat", i: 0 });
      },
    });
    // On the folded card and Continue watching: the lookup's landscape thumb and logo (Fanart.tv, else the catalog's).
    const styled = (it: MediaItem, kind: CatalogKind, t: SlimTitle): MediaItem => {
      const a = artOf(kind, t);
      // A Fanart.tv thumb has the title's logo painted in: the tile shows it whole, or the textless art under the
      // logo when its shape would crop it (cards.tsx stillArt).
      return { ...it, still: a.thumb, plain: a.plain, stillHasLogo: a.thumbHasLogo, logo: a.logo };
    };
    /** A title left halfway, as its tile shows it: the profile's own, another app's or a video. */
    const halfwayItem = ({ own: e, other: o, video }: Halfway): MediaItem =>
      video
        ? halfwayVideoItem(video)
        : o
          ? {
              poster: o.picture ?? "",
              still: o.picture,
              title: o.title,
              sub: [otherEpisode(o), o.app].filter(Boolean).join(" · "),
              episode: otherEpisode(o) ?? o.app,
              left: o.durMs > 0 && o.posMs > 0 ? timeLeft(o.posMs / 1000, o.durMs / 1000) : undefined,
              resume: true,
              progress: o.durMs > 0 ? o.posMs / o.durMs : undefined,
              about: tr("In {app}", { app: o.app }),
            }
          : styled(
              {
                poster: posterUrl(e.title),
                still: backdropUrl(e),
                title: e.title.name,
                // The row is named Continue watching already: a film's line is its year.
                sub: episodeLabel(e.episode) ?? (e.title.year || undefined),
                episode: episodeLabel(e.episode),
                left: timeLeft(e.posSec, e.durSec),
                resume: true,
                progress: progressOf(e),
                rating: e.title.rating || undefined,
                about: e.title.description,
              },
              e.type,
              e.title,
            );
    const openIn = (o: OtherTitle) => void openOther(o).catch(() => act.current.flash(tr("Couldn't open {name}", { name: o.app })));
    /** What OK and a long OK do on a row of them; its look is kept under `row`. */
    const halfwayActs = (list: readonly Halfway[], row: string) => ({
      run: (i: number) => {
        const h = list[i];
        if (h?.own) act.current.resume(h.own);
        else if (h?.video) act.current.watchYoutube(h.video.video);
        else if (h) openIn(h.other);
      },
      target: (i: number): TileTarget | null => {
        const own = list[i]?.own;
        return own ? { type: own.type, title: own.title, resume: true, row } : null;
      },
      own: (i: number): TileOwn | null => {
        const h = list[i];
        if (!h || h.own) return null;
        const { video: v, other: o } = h;
        return {
          name: v ? v.video.title : o.title,
          row,
          lines: () =>
            v
              ? act.current.videoLines(v.video)
              : [
                  { id: "open", label: `▶ ${tr("Open in {app}", { app: o.app })}`, run: () => openIn(o) },
                  { id: "leave", label: `⊘ ${tr("Remove from Continue watching")}`, run: () => act.current.leaveOther(o) },
                ],
        };
      },
    });
    // Everything left halfway on one card, right after the assistant; none on a child's home, nor while there is nothing.
    // The YouTube card taken off takes its videos off this one too. With this card there, the folded ones show other titles.
    const allOwn = MEDIA.flatMap((m) => oneEach(onlyKind(m.kind, continueItems, animeIds), (e) => e.title));
    const everything =
      kids || hidden.includes(CONTINUE_KEY)
        ? []
        : allHalfway(allOwn, prefs.otherApps ? others : [], hidden.includes("youtube") ? [] : youtubeOwn.history);
    const { tabs, at, list: halfway } = tabbed(everything, continueTab);
    if (halfway.length) {
      const items = halfway.map(halfwayItem);
      const name = tr("Continue watching");
      const row = `${CONTINUE_KEY}/continue`;
      for (const { own } of halfway) if (own) artWanted.push({ kind: own.type, title: own.title });
      push(
        {
          kind: "media",
          key: CONTINUE_KEY,
          name,
          label: name,
          // The card's name says it: its one row has none of its own.
          heading: "",
          items,
          // Folded, all of it, whatever tab is open.
          small: at ? everything.slice(0, MEDIA_MAX).map(halfwayItem) : undefined,
          tabs: tabs.length
            ? { names: tabs.map((t) => ({ all: tr("All [titles]"), movies: tr("Movies"), shows: tr("Shows"), youtube: "YouTube" })[t]), at, pick: (i) => tabs[i] && setContinueTab(tabs[i]) }
            : undefined,
          // Two stills until the viewer picks a style; one title alone fills the card, where they would leave half of it empty.
          style: shownStyle(styleMenu, CONTINUE_KEY, cardStyles[CONTINUE_KEY] ?? { layout: everything.length > 1 ? "stills" : "poster" }),
          shape: rowLooks[row],
          wide: true,
          episodes: true,
          ...halfwayActs(halfway, row),
        },
        halfway.map((h, i) => ({ src: items[i].poster, type: h.own?.type ?? h.other?.kind ?? "movie" })),
      );
    }
    push({
      kind: "weather",
      key: "weather",
      label: tr("Weather"),
      weather,
      // OK opens the forecast across the screen (cards.tsx); inside it there is nothing more to do.
      run: () => undefined,
    });
    push({ kind: "calendar", key: "calendar", label: tr("Calendar"), date: today, run: () => act.current.focusReminders(0) });
    if (recent.length) {
      const shown = recent.slice(0, 3);
      push({
        kind: "list",
        key: "recent",
        label: tr("Recent"),
        items: shown.map((c) =>
          c.kind === "alert"
            ? { title: c.name === undefined ? c.text : tr(c.text, { name: c.name }), sub: tr("Home [house]") }
            : { title: `“${c.prompt}”`, sub: c.reply },
        ),
        run: (i) => act.current.openRecent(shown[i]),
      });
    }
    // Cinema, Shows and Anime: what is in progress first, then My List and tonight's picks (media-picks.ts), without what
    // was watched. The card shows as many as its style holds; OK opens it into its rows (card-rows.ts, cards.tsx).
    const ticked = tickedIds();
    const saved: SearchResult[] = [...myList].sort((a, b) => b.addedAt - a.addedAt).map((l) => ({ type: l.type, title: l.title }));
    for (const m of MEDIA) {
      // What the assistant just recommended takes the card's place until it is left.
      const mine = !kids && found?.kind === m.kind ? found : null;
      const going = mine ? [] : byKind(m.kind).slice(0, MEDIA_MAX);
      // With them, what was left halfway in the device's other apps; not on a child's profile, whoever watched it.
      const mixed = mergeGoing(going, mine || kids || !prefs.otherApps ? [] : others.filter((o) => o.kind === m.kind), MEDIA_MAX);
      const rec = recs[m.key];
      const day = onlyKind(m.kind, trending[m.kind], animeIds);
      const rows = titleRows({
        going: mixed.map((g) => (g.own ? g.own.title : { id: g.other.key, name: g.other.title })),
        saved: shelf(m.kind, saved, animeIds),
        day,
        asked: mine?.items,
        genres: DISCOVER.filter((d) => d.kind === m.kind).map((d) => ({ label: d.label, hits: onlyKind(m.kind, discover[d.key] ?? [], animeIds) })),
        more: rec?.state.status === "ready" ? { label: PICKED_ROW, hits: onlyKind(m.kind, rec.state.items, animeIds) } : undefined,
        seen: ticked,
        dismissed,
        kids,
        max: MEDIA_MAX,
      });
      if (!mixed.length && !rows.length) continue;
      const tile = (r: SearchResult): MediaItem => ({
        poster: posterUrl(r.title),
        still: backdropUrl(r),
        title: r.title.name,
        sub: r.title.year || undefined,
        rating: r.title.rating || undefined,
        about: r.title.description,
        watched: ticked.has(r.title.id) || undefined,
      });
      const goingItems = mixed.map(halfwayItem);
      const drawn: MoreRow[] = rows.map((row, r) => {
        const first = r === 0 && !mixed.length;
        return {
          label: tr(row.label),
          items: row.hits.map((h, k) => {
            const it = first && k < ART_PER_CARD ? styled(tile(h), h.type, h.title) : tile(h);
            if (row.from !== "day") return it;
            // The day's list ranks its titles.
            const place = day.findIndex((t) => t.title.id === h.title.id);
            return { ...it, badge: first && k === 0 && m.pickBadge ? tr(m.pickBadge) : undefined, rank: place >= 0 ? tr("No. {n} in {list}", { n: place + 1, list: tr(m.list) }) : undefined };
          }),
          shape: rowLooks[`${m.key}/${row.look}`],
          run: (i) => row.hits[i] && act.current.openHit(row.hits[i]),
          target: (i) => (row.hits[i] ? { type: row.hits[i].type, title: row.hits[i].title, resume: false, suggestion: row.from === "day", row: `${m.key}/${row.look}` } : null),
        };
      });
      const [lead, more]: [MoreRow | null, MoreRow[]] = mixed.length ? [null, drawn] : [drawn[0], drawn.slice(1)];
      const items = lead ? lead.items : goingItems;
      const style = shownStyle(styleMenu, m.key, styleFor(cardStyles, m.key));
      // Folded, the card shows a few of what is in progress and of My List, moving on each turn, and tonight's picks
      // where those leave room (card-covers.ts). Drawn, and their artwork looked up, only once they are chosen.
      type Cover = { t: { id: string; name: string }; it: () => MediaItem; hit?: SearchResult };
      const coverOf = (h: SearchResult): Cover => ({ t: h.title, it: () => styled(tile(h), h.type, h.title), hit: h });
      const hitsOf = (from: string) => rows.find((r) => r.from === from)?.hits.map(coverOf) ?? [];
      const goingCovers = mixed.map((g, k): Cover => ({ t: g.own ? g.own.title : { id: g.other.key, name: g.other.title }, it: () => goingItems[k] })).filter((_, k) => goingItems[k].poster);
      // What is in progress leaves the covers to the Continue watching card, and comes back where nothing else fills them.
      const chosen = coverPicks(mine ? hitsOf("asked") : alternate(everything.length ? [] : goingCovers, hitsOf("list")), collapsedShape(style).count, coverTurn, onCovers, (c) => c.t, [...hitsOf("day").slice(0, ART_PER_CARD), ...goingCovers]);
      for (const t of [...going, ...chosen.flatMap((c) => c.hit ?? []), ...(lead ? rows[0].hits.slice(0, ART_PER_CARD) : [])]) artWanted.push({ kind: t.type, title: t.title });
      // Everything the card already shows, so the assistant's picks bring something new.
      const shownIds = new Set([...going.map((e) => e.title.id), ...rows.flatMap((r) => r.hits.map((h) => h.title.id))]);
      push(
        {
          kind: "media",
          key: m.key,
          name: tr(m.name),
          unit: m.unit,
          label: tr(m.name),
          items,
          small: chosen.map((c) => c.it()),
          style,
          heading: lead ? lead.label : tr("Continue watching"),
          // Continue watching draws landscape stills unless the viewer picked another look for it.
          shape: lead ? lead.shape : rowLooks[`${m.key}/continue`],
          wide: !lead,
          // Shows and Anime list episodes in Continue watching: the bigger tiles.
          episodes: m.kind !== "movie",
          more,
          note: mine ? { prompt: mine.prompt, reply: mine.reply } : undefined,
          ...(lead ? { run: lead.run, target: lead.target } : halfwayActs(mixed, `${m.key}/continue`)),
          recommend: kids ? undefined : () => act.current.askRecommend(m.key, m.kind, shownIds),
          recs: rec?.state,
          seeAll: () => act.current.browse({ type: m.kind }),
        },
        // The opened card's art runs across all its rows, like focus.i does.
        [...items, ...more.flatMap((r) => r.items)].map((it) => ({ src: it.poster, type: m.kind })),
      );
    }
    push(youtubeCard(youtubeRows, { watch: (v) => act.current.watchYoutube(v), lines: (v) => act.current.videoLines(v) }, everything.length > 0));
    // Each Nuvio collection is a card like Cinema's (collections.ts): folded, its folders' covers in the style picked for
    // it; opened, the folders as the first row (OK opens that folder's page) and each folder's titles as a row under it.
    // The end bar's "Open collection" opens the folder page at the first folder.
    for (const c of collectionCards) {
      const folderItems: MediaItem[] = c.folders.map((f) => ({ poster: f.cover ?? "", still: f.cover, emoji: f.emoji, title: f.title, named: true }));
      const rowsHere = folderRows(c, folderTitles);
      const titleItem = (t: FolderTitle): MediaItem => ({
        poster: posterUrl(t),
        still: t.background,
        title: t.name,
        sub: t.year || undefined,
        rating: t.rating || undefined,
        about: t.description,
        watched: ticked.has(t.id) || undefined,
      });
      const slim = (t: FolderTitle): SlimTitle => ({ id: t.id, name: t.name, year: t.year ?? "", rating: t.rating ?? "", poster: t.poster, background: t.background, description: t.description });
      const more: MoreRow[] = rowsHere.map(({ folder, titles }) => ({
        label: folder.title,
        items: titles.map(titleItem),
        shape: rowLooks[folderRowKey(c, folder.id)],
        run: (i: number) => titles[i] && act.current.openHit({ type: titles[i].kind, title: slim(titles[i]) }),
        target: (i: number): TileTarget | null => (titles[i] ? { type: titles[i].kind, title: slim(titles[i]), resume: false, row: folderRowKey(c, folder.id) } : null),
      }));
      const openFolder = (k: number) => c.folders[k] && act.current.browse({ type: c.folders[k].kind, folder: { collectionId: c.id, folderId: c.folders[k].id } });
      push(
        {
          kind: "media",
          key: c.key,
          name: c.title,
          label: c.title,
          items: folderItems,
          style: shownStyle(styleMenu, c.key, cardStyles[c.key] ?? collectionStyle(c.folders)),
          heading: tr("Folders"),
          shape: rowLooks[foldersRowKey(c)] ?? foldersShape(c.folders),
          more,
          run: openFolder,
          seeAll: () => openFolder(0),
          allLabel: tr("Open collection"),
          endLine: collectionLine(c),
        },
        [...c.folders.map((f) => (f.cover ? { src: f.cover, type: f.kind } : undefined)), ...rowsHere.flatMap((r) => r.titles.map((t) => ({ src: posterUrl(t), type: t.kind })))],
      );
    }
    // Nothing to switch without SmartThings: no card.
    if (homeConfigured()) push({
      kind: "home",
      key: "home",
      label: tr("Home [lights]"),
      title: lights.total ? lightsOnLabel(lights) : tr("Lights"),
      sub: lux !== null ? tr("{n} lux in the room", { n: Math.round(lux) }) : trn(lights.total, "{n} light", "{n} lights"),
      // The Mood panel's four moods (moods.ts).
      actions: mainMoods(scenes).map((m) => ({ icon: m.icon, label: m.label })),
      run: (i) => {
        const m = mainMoods(scenes)[i];
        act.current.applyMood(m).then(
          () => act.current.flash(tr("{mood} is on", { mood: m.label })),
          (e) => act.current.flash(e instanceof NestError ? e.message : tr("Couldn't reach the lights")),
        );
      },
    });
    const shownReminders = reminders.slice(0, 3);
    if (prefs.reminders) push({
      kind: "list",
      key: "reminders",
      label: tr("Reminders"),
      // The time is under the text: beside it, "tomorrow at 8" left no room to read what it is for.
      items: shownReminders.map((r) => ({ title: r.text, ...(r.completed ? { meta: "✓" } : r.due ? { sub: `⏰ ${dueLabel(r)}` } : {}), color: r.completed ? "#6d6c68" : "#3ccf6e", done: r.completed })),
      add: `+ ${tr("Add reminder")}`,
      run: (i) => (i < shownReminders.length ? act.current.toggleReminderAt(shownReminders[i]) : act.current.newReminder()),
    });
    if (appsCard) push({ kind: "apps", key: "apps", label: tr("Apps"), items: appItems, run: (i) => act.current.runShelf(appItems[i]) });
    // The last card puts back what was taken off the home row; with nothing taken off there is none.
    const gone = removed(hidden, [...collectionCards.map((c) => ({ key: c.key, label: c.title }))]);
    if (gone.length) push({
      kind: "list",
      key: "add",
      label: tr("Add to home"),
      items: gone.map((e) => ({ title: cardName(e.key), sub: tr("Put it back") })),
      run: (i) => gone[i] && act.current.restoreCard(gone[i].key),
    });
    // The viewer's order (catalog-kit lib/home/order.ts): the Assistant stays first and "Add to home" last; the art follows its column.
    {
      const was = columns.map((c, i) => ({ key: c.key, c, a: art[i] }));
      applyOrder(was, order).forEach((w, n) => {
        columns[n] = w.c;
        art[n] = w.a;
      });
    }
    return { columns, art, artWanted, videosLeft: everything.some((h) => h.video) };
  };
  // The TV's apps, a card of the row or a shelf under it (Settings › Home screen); none on a child's home, or with them
  // taken off (the "apps" card key, as the manager's).
  const shelfOn = !kids && !hidden.includes("apps");
  const ownApps = useMemo(() => appsOnCard(apps, [], OWN_PLACES), [apps]);
  const appItems = useMemo(() => (shelfOn ? shelfItems(ownApps, appOrder, prefs.hiddenApps, inputs, appIcon) : NO_APPS), [shelfOn, ownApps, appOrder, prefs.hiddenApps, inputs, lang]);
  const appsCard = prefs.appsAs === "card" && appItems.length > 0;
  const shelf = appsCard ? NO_APPS : appItems;
  const everyApp = useMemo(
    () => (focus.area === "apps" ? allApps(ownApps, appOrder, prefs.hiddenApps, [{ ...apps.find((a) => a.id === SETTINGS_ID), id: SETTINGS_ID, name: tr("TV settings") }], appIcon) : null),
    [focus.area === "apps", ownApps, appOrder, prefs.hiddenApps, apps, lang],
  );
  const { columns, art, artWanted, videosLeft } = useMemo(buildRow, [
    // What the viewer changes in the catalog and in Settings (watched ticks, moods, artwork) is read again on return.
    view, marks, today, kids, hidden, me?.name, reminders, weather, recent, found, continueItems, others, continueTab, animeIds, myList, trending, dismissed, arts,
    appItems, appsCard, rowLooks, styleMenu, cardStyles, coverTurn, recs, discover, youtubeRows, youtubeOwn, collectionCards, folderTitles, devices, scenes, prefs, order, lang,
  ]);
  // Back from the catalog is a new visit to the home: the covers move on.
  const inCatalog = catalog !== null;
  const wasInCatalog = useRef(inCatalog);
  useEffect(() => {
    if (wasInCatalog.current && !inCatalog) setCoverTurn((n) => n + 1);
    wasInCatalog.current = inCatalog;
  }, [inCatalog]);
  // The artwork lookups for the titles on the cards (catalog-kit titleArt: at most 3 at once, cached), applied in one go.
  const artKey = artWanted.map((t) => `${t.kind}:${t.title.id}`).join();
  useEffect(() => {
    const todo = artWanted.filter((t) => !arts[`${t.kind}:${t.title.id}`]);
    if (!todo.length) return;
    let live = true;
    void Promise.all(todo.map((t) => titleArt(t.kind, t.title, "card").then((a) => [`${t.kind}:${t.title.id}`, a] as const))).then((found) => {
      if (live) setArts((was) => ({ ...was, ...Object.fromEntries(found) }));
    });
    return () => {
      live = false;
    };
  }, [artKey]);
  const colAt = focus.area === "row" ? (focus.col ?? 0) : -1;
  // Cards that come or go, and titles that change places, leave the remote on what it was on (continue-card.ts).
  const cardsWere = useRef<readonly RowColumn[]>([]);
  useLayoutEffect(() => {
    const was = cardsWere.current;
    cardsWere.current = columns;
    const at: Focus = focus.area === "row" ? focus : { area: "row", col: lastHomeCol.current, i: 0 };
    const to = follow(was, columns, at);
    lastHomeCol.current = to.col ?? 0;
    if (to !== at && at === focus) setFocus(to);
  }, [columns]);
  const homeColIdx = Math.min(lastHomeCol.current, Math.max(0, columns.length - 1));
  mediaFocused.current = columns[colAt]?.kind === "media";


  // A collection card picked or opened: its folders' titles load (once a visit) for the rows under its folders, through
  // catalog-kit lib/folder-titles.ts, in the catalog chunk, imported only now so the addon client stays out of the
  // first bundle.
  const pickedCollection = colAt >= 0 && isCollectionKey(columns[colAt]?.key ?? "") ? columns[colAt].key : null;
  useEffect(() => {
    const c = collectionCards.find((k) => k.key === pickedCollection);
    const owner = collectionOwner();
    if (!c || !owner) return;
    const todo = c.folders.filter((f) => f.sources?.length && !foldersAsked.current.has(folderTitlesKey(c.id, f.id)));
    if (!todo.length) return;
    for (const f of todo) foldersAsked.current.add(folderTitlesKey(c.id, f.id));
    void import("@secretary/catalog-kit").then(async ({ folderTitles: load }) => {
      await listsIn.current;
      const got = await Promise.all(
        todo.map(async (f) => {
          const list = await load(f.sources ?? [], FOLDER_TITLES).catch(() => []);
          const titles: FolderTitle[] = list.map((t) => ({
            id: t.id,
            name: t.name,
            ...(t.poster ? { poster: t.poster } : {}),
            ...(t.background ? { background: t.background } : {}),
            ...(t.year ? { year: t.year } : {}),
            ...(t.rating ? { rating: t.rating } : {}),
            ...(t.description ? { description: t.description.slice(0, 280) } : {}),
            kind: t.catalogType ?? f.kind,
          }));
          return [folderTitlesKey(c.id, f.id), titles] as const;
        }),
      );
      if (collectionOwner() !== owner) return;
      setFolderTitles((was) => {
        // Moved to the end, so the cache keeps the folders seen last (collections.ts saveFolderTitles).
        const next = { ...was };
        // A folder that failed to load keeps its last titles.
        for (const [k, t] of got.filter(([, t]) => t.length)) {
          delete next[k];
          next[k] = t;
        }
        saveFolderTitles(storage, owner, next);
        return next;
      });
    }, () => {});
  }, [pickedCollection, collectionCards]);
  let homeFocusedTile: TileTarget | null = null;
  if (columns[homeColIdx]?.kind === "media") {
    homeFocusedTile = targetAt(columns[homeColIdx], focus.area === "row" && focus.inside ? Math.max(0, focus.i) : 0);
    if (colAt >= 0 && homeFocusedTile) lastFocusedTarget.current = { type: homeFocusedTile.type, title: homeFocusedTile.title };
  }
  // On a card itself (not yet inside it) the background takes the colour of its first poster, so moving between cards tints too.
  const rowArt = colAt >= 0 ? (focus.inside && focus.i >= 0 ? art[colAt]?.[focus.i] : art[colAt]?.[0]) : undefined;
  const focusedArt: { src: string; type: CatalogKind } | null = rowArt ? rowArt : null;
  // A card without a poster (Assistant, Weather, Calendar...) has its own warm colour, stable for its key.
  const cardKey = colAt >= 0 ? columns[colAt]?.key : undefined;
  useEffect(() => {
    if (!focusedArt && !cardKey) {
      // Focus left the cards: the side lights go back, but not for a passing visit to the header.
      const t = setTimeout(() => syncMood(null), 3000);
      return () => clearTimeout(t);
    }
    let live = true;
    const t = setTimeout(() => {
      const fxNow = effective(fx);
      const apply = (p: Palette | null) => {
        if (!live) return;
        // A grey poster, or art that cannot be read, falls back to the card's own colour.
        const shown = p ?? (cardKey ? homeMood(cardKey) : null);
        if (fxNow.mood) setMood(shown);
        if (fxNow.sync) syncMood(shown ? shown.accent : null);
        if (!focusedArt && shown) void glowImage(shown.accent.join(",")).then((src) => live && setGlow(src));
      };
      if (!focusedArt) return apply(null);
      // The art is read straight from its host; where the host refuses, the kind's own tint.
      void artColour(focusedArt.src)
        .then((rgb) => glowImage(rgb ?? KIND_TINT[focusedArt.type]))
        .then((src) => live && setGlow(src));
      if (fxNow.mood || fxNow.sync) void artPalette(focusedArt.src).then(apply);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [focusedArt?.src, cardKey, fx]);
  // The side lights go back the moment the sync (or every effect) is switched off.
  useEffect(() => {
    if (!effective(fx).sync) syncMood(null);
  }, [fx]);

  // Debug helpers for the CDP scripts.
  useEffect(() => {
    const g = globalThis as { __sectv?: Record<string, unknown> };
    g.__sectv = {
      ...g.__sectv,
      continueItems,
      reminders,
      assistant: talk,
      audio: audioRoute,
      // spoken: the reply is read aloud as after a voice prompt (Gemini speech, envelope, playback).
      ask: (q: string, spoken = false) => send(q, spoken),
      // Drives the wave like a voice would, for cdp.mjs walks with nobody speaking (null hands it back).
      wave: setWaveLevel,
      // A reply's WAV through the real playback (envelope, speakerphone, wave), when the speech model is out of quota.
      play: (wav: Uint8Array) => play(wav, onWave),
      theme: (pref: ThemePref) => pickTheme(pref),
      openSearch: (q = "") => openSearch(q),
    };
  }, [continueItems, reminders, talk, audioRoute]);

  // Build the active page context so the bottom Assistant Dock and Conversation suggestions adapt to the page/title.
  const pageContext: AssistantPageContext = useMemo(() => {
    const common = { hasContinue: continueItems.length > 0, lightsOn: lights.on, lightsTotal: lights.total, openReminders, userName: me?.name };
    if (view === "lights") return { ...common, screen: "lights" };
    if (view === "catalog" && catalogCtx) {
      const s = catalogCtx.screen;
      const t = catalogCtx.title;
      return {
        ...common,
        screen: s === "detail" || s === "folder" || s === "timeline" ? s : "catalog-home",
        kind: catalogCtx.kind,
        focused: t ? { kind: t.kind, title: t, resume: t.resume, episodeLabel: t.episodeLabel } : null,
        folderTitle: catalogCtx.folderTitle,
        sagaTitle: catalogCtx.sagaTitle,
      };
    }
    return {
      ...common,
      screen: "home",
      card: columns[homeColIdx]?.key,
      focused: homeFocusedTile ? { kind: homeFocusedTile.type, title: homeFocusedTile.title, resume: homeFocusedTile.resume } : null,
    };
  }, [view, catalogCtx, columns[homeColIdx]?.key, homeFocusedTile?.title.id, homeFocusedTile?.resume, continueItems.length, lights.on, lights.total, openReminders, me?.name]);

  const lastAnswer = talk.turns[talk.turns.length - 1];
  const tailored = useMemo(() => tailorAssistant(pageContext, lastAnswer), [pageContext, lastAnswer, lang]);

  // The strip's moods: the four and the routines shown, as the viewer set them (read while it is open).
  const stripMoods = useMemo(() => (stripOpen ? allMoods(scenes) : []), [stripOpen, scenes, lang]);
  const menuItems = [
    me ? tr("Switch profile") : accounts.all().length ? tr("Who's watching?") : tr("Sign in to Nuvio"),
    tr("TV settings"),
    tr(THEME_LABEL[themePref]),
    ...(VOICE_KEYS.speak ? [speakReplies ? `🔊 ${tr("Spoken replies: on")}` : `🔇 ${tr("Spoken replies: off")}`] : []),
  ];
  // A media card is open while the remote is inside it: its row of titles takes the width.
  const openCol = focus.area === "row" && focus.inside && expands(columns[focus.col ?? 0]) ? (focus.col ?? 0) : -1;
  // Closed, the Continue watching card goes back to all of it.
  const continueOpen = columns[openCol]?.key === CONTINUE_KEY;
  useEffect(() => {
    if (!continueOpen) setContinueTab("all");
  }, [continueOpen]);
  const dockCount = kids ? 0 : dockItemCount(tailored.dockChips.length);
  const navKey = `${openCol}:${dockCount}:${rowLayout(columns, openCol).nav.map((c) => `${c.count}/${c.across}/${c.above}`).join()}`;
  const layout: Layout = useMemo(
    () => ({
      ask: dockCount,
      cols: rowLayout(columns, openCol).nav,
      menu: menuOpen ? menuItems.length : 0,
      shelf: shelf.length,
      apps: everyApp?.length ?? 0,
      appsAcross: APPS_ACROSS,
      moods: stripOpen ? stripMoods.length + 1 : 0,
      header: kids ? HEADER_KIDS : HEADER_ITEMS,
    }),
    [kids, navKey, menuOpen, stripOpen, stripMoods.length, shelf.length, everyApp?.length],
  );

  const inHomeDock = view === "home" && focus.area === "ask";
  const inHomeChat = view === "home" && focus.area === "chat";
  const dockFocused = inHomeDock || extAssistant === "dock";
  const chatOpen = inHomeChat || extAssistant === "chat";
  const activeDockIndex = inHomeDock ? focus.i : extDockIdx;

  // Focusing the assistant (Speak on the dock, or opening Conversation) starts listening when `listenOnFocus` is on.
  const autoListenActive = (dockFocused && activeDockIndex === 0) || (chatOpen && convFocus.zone === "controls" && convFocus.i === 0);
  useEffect(() => {
    if (!autoListenActive) return;
    const t = setTimeout(() => {
      if (listenWay(prefs, { auto: true, kids: false, hears: HEARS, hasKey: VOICE_KEYS.listen }) && !recording.current && !keyboardOnly.current) void listen(true);
    }, 180);
    return () => {
      clearTimeout(t);
      if (recording.current && !recording.current.heard) recording.current.cancel();
    };
  }, [dockFocused, chatOpen, prefs.listenOnFocus]);

  // Keep conversation focus valid as turns and chips update.
  const turnsWithResults = useMemo(() => talk.turns.filter((t) => (t.results?.length ?? 0) > 0), [talk]);
  const convShape: ConversationShape = useMemo(
    () => ({
      resultRows: turnsWithResults.map((t) => Math.min(MAX_INLINE_RESULTS, t.results!.length)),
      chips: tailored.chatChips.length,
      // Without voice one button is left, and listen() opens the keyboard for it.
      controls: !CAN_LISTEN ? 1 : VOICE_KEYS.speak ? 3 : 2,
    }),
    [turnsWithResults, tailored.chatChips.length],
  );
  useEffect(() => {
    if (!chatOpen) return;
    const clamped = clampConversation(convFocus, convShape);
    if (clamped.zone !== convFocus.zone || clamped.i !== convFocus.i || clamped.row !== convFocus.row) {
      setConvFocus(clamped);
    }
  }, [chatOpen, convShape]);

  // An answer that is about a card puts focus on it, once the row holds what the answer found.
  const rowSettled = recent.map((c) => c.key).join() === latestKey;
  useEffect(() => {
    if (!goto || !idle || !rowSettled) return;
    const c = columns.findIndex((k) => k.key === goto.key);
    setGoto(null);
    if (c >= 0) setFocus(goto.inside ? { area: "row", col: c, i: 0, inside: true } : { area: "row", col: c, i: 0 });
  }, [goto, idle, rowSettled]);

  // The assistant's picks arrived on a card whose end bar still has the remote: focus moves to the first of them.
  useEffect(() => {
    if (!recFocus) return;
    setRecFocus(null);
    const c = columns.findIndex((k) => k.key === recFocus);
    const col = columns[c];
    if (col?.kind !== "media" || focus.area !== "row" || focus.col !== c || !focus.inside || !atEnd(focus.i)) return;
    const rows = expandedRows(col);
    setFocus({ ...focus, i: rows.slice(0, -1).reduce((s, n) => s + n, 0) });
  }, [recFocus]);

  // The recommendation goes back to the card's usual titles once it was opened and left, or after a minute.
  const foundKey = found ? MEDIA.find((m) => m.kind === found.kind)?.key : undefined;
  const foundSeen = useRef(false);
  useEffect(() => {
    if (!found) return void (foundSeen.current = false);
    const at = focus.area === "row" && focus.inside ? columns[focus.col ?? 0]?.key : undefined;
    if (at === foundKey) foundSeen.current = true;
    else if (foundSeen.current) setFound(null);
  }, [found, focus]);
  useEffect(() => {
    if (!found) return;
    const t = setTimeout(() => setFound(null), 60_000);
    return () => clearTimeout(t);
  }, [found]);

  // Keep focus valid when a card's items change.
  useEffect(() => {
    if (focus.area === "row" && !layout.cols.some((c) => c.count > 0) && !error) return;
    const next = clamp(focus, layout);
    if (next.area !== focus.area || next.i !== focus.i || next.col !== focus.col || next.inside !== focus.inside) setFocus(next);
  }, [layout]);

  /** OK on a Recent card: back to what that answer was about. */
  const openRecent = (card: RecentCard) => {
    if (card.kind === "alert") return homeConfigured() ? void setView("lights") : undefined;
    const turn = talk.turns.find((t) => `t${t.id}` === card.key);
    if (!turn) return;
    if (turn.action === "watch" || turn.action === "weather" || turn.action === "resume") return showTurn(turn, true);
    if ((turn.action === "title_info" || turn.action === "mylist_updated") && turn.results?.[0]) return openHit(turn.results[0]);
    if (turn.action === "domotics_updated") return homeConfigured() ? void setView("lights") : flash(tr(NO_LIGHTS));
    if (turn.action === "reminder_added") return focusReminders(reminders.findIndex((r) => !r.completed && turn.reply.includes(r.text)));
    void send(turn.prompt);
  };

  /** The Reminders card, at reminder `at` (or its first). */
  function focusReminders(at = 0) {
    const col = columns.findIndex((c) => c.key === "reminders");
    if (col >= 0) setFocus({ area: "row", col, i: Math.max(0, Math.min(at, 2)), inside: true });
  }

  /** What a card of the home is called, there or taken off. */
  function cardName(key: string) {
    return collectionCards.find((c) => c.key === key)?.title ?? tr(labelOf(key));
  }

  function chooseCard(key: string, on: boolean) {
    const next = { ...choice, [key]: on };
    setChoice(next);
    saveChoice(ownStore, next);
    homeChanged();
  }

  /** Takes a card off the home row (a long OK, "Remove from home"); the last card brings it back. */
  function removeCard(key: string) {
    if (!canRemove(key)) return;
    chooseCard(key, false);
    flash(tr("{name} removed · the last card adds it back", { name: cardName(key) }));
    setFocus({ area: "row", col: Math.min(focus.col ?? 0, Math.max(0, columns.length - 2)), i: 0 });
  }

  function restoreCard(key: string) {
    chooseCard(key, true);
    flash(tr("{name} is back on the home screen", { name: cardName(key) }));
    setGoto({ key, inside: false });
  }

  const toggleReminderAt = (r: Reminder) => setKept(localRem.toggle(r.id));

  moodBy.current = (key) => {
    const m = mainMoods(scenes).find((x) => x.key === key);
    return m ? applyMood(m) : Promise.reject(new NestError(tr("No {mood} mood", { mood: key })));
  };
  /**
   * A mood (moods.ts, with the viewer's changes): its effects, then together its lights (a show, a level or a routine,
   * unless it leaves them), the TV's picture mode and the sound system, each only when the mood sets it.
   */
  function applyMood(m: Mood): Promise<void> {
    setLightFx(m.fx);
    setActiveMood(m.key);
    setMoodKey(m.key);
    const jobs: Promise<unknown>[] = [];
    if ("routine" in m.lights) jobs.push(home.runScene(m.lights.routine));
    else if ("scene" in m.lights) jobs.push(runLights(m.lights, devices, scenes));
    if (m.picture) jobs.push(setPictureMode(m.picture, devices, scenes).then((mode) => setTvPicture(readTvPicture() ?? mode)));
    const sound = devices.find((d) => d.kind === "audio");
    if (m.sound !== undefined && sound && sound.on !== m.sound) {
      jobs.push(
        toggleSound(devices, !m.sound).then((on) => {
          setSoundSet(on);
          clearTimeout(soundTimer.current);
          soundTimer.current = setTimeout(() => setSoundSet(null), 8000);
        }),
      );
    }
    return Promise.all(jobs).then(() => pollHomeSoon());
  }

  /** OK on the lights button: the mood strip, focus on the active mood (or the first). */
  const openStrip = () => {
    const moods = allMoods(scenes);
    setStripOpen(true);
    setFocus({ area: "moods", i: Math.max(0, moods.findIndex((m) => m.key === moodKey)) });
  };
  const closeStrip = () => {
    setStripOpen(false);
    setFocus({ area: "header", i: HEADER_LIGHTS });
  };
  /** OK in the strip: that mood at once, or the full Mood panel from "more". */
  const runStrip = (i: number) => {
    const m = stripMoods[i];
    setStripOpen(false);
    if (!m) return void setView("lights");
    setFocus({ area: "header", i: HEADER_LIGHTS });
    flash(`${m.label}…`);
    applyMood(m).then(
      () => flash(tr("{mood} is on", { mood: m.label })),
      (e) => flash(e instanceof NestError ? e.message : tr("Couldn't reach the lights")),
    );
  };

  const closeMenu = () => {
    setMenuOpen(false);
    setFocus({ area: "header", i: HEADER_PROFILE });
  };

  const runMenu = (i: number) => {
    if (i === 0) {
      closeMenu();
      return void setView(accounts.all().length ? "profiles" : "signin");
    }
    if (i === 1) {
      closeMenu();
      return void openApp(SETTINGS_ID).catch(failed(tr("the TV's settings")));
    }
    if (i === 2) return pickTheme(flipTheme(themePref, new Date().getHours(), lux));
    toggleSpeech();
  };

  /** The moon held, from any screen that draws the header: night mode's lines in Settings. Back returns to a title page it was on. */
  const openNightSettings = () => {
    const from = view === "catalog" && catalog && !catalog.hub ? catalog : null;
    if (from) {
      leaveCatalog();
      settingsFrom.current = from;
    }
    setSearchFrom(null);
    // A turn of its own: in Settings already, it opens them again on those lines.
    browse({ type: "movie", hub: { tab: "settings", category: "Appearance", item: "night.mode" }, turn: Date.now() });
  };
  /** The moon's OK, which `pressHeader` starts on whichever screen has the header. */
  const moonHold = useButtonHold(() => {
    pressMode(1);
    flash(nightSaid());
  }, openNightSettings, setHoldSince);

  /** OK on a header button (nest-nav's numbers), from home or from a catalog title page. */
  const pressHeader = (i: number) => {
    // From a child's home the only way on is another profile.
    if (kids && i === HEADER_PROFILE) return void setView("profiles");
    if (kids && (i === HEADER_PARTY || i === HEADER_BELL)) return flash(tr(NOT_FOR_KIDS));
    // The avatar opens the Profile page (profile.tsx); the old menu's items are its left column.
    if (i === HEADER_PROFILE) return void setView("profile");
    if (i === HEADER_PARTY) return void setView("party");
    if (i === HEADER_SEARCH) return openSearch();
    if (i === HEADER_LIGHTS) return homeConfigured() ? openStrip() : flash(tr(NO_LIGHTS));
    if (i === HEADER_PICTURE) return togglePicture();
    if (i === HEADER_SOUND) return toggleSoundButton();
    // Short, the next mode; held, its settings: the keyup or the time tells (moonHold).
    if (i === HEADER_NIGHT) return moonHold.down();
    // The catalog's settings (playback, sources, appearance, collections), the Hub's Settings tab.
    if (i === HEADER_SETTINGS) return browse({ type: "movie", hub: { tab: "settings" } });
    if (i === HEADER_BELL) {
      if (!prefs.reminders) return flash(tr("Reminders are off · Settings › Home screen"));
      const due = reminders.findIndex((r) => !r.completed);
      if (due < 0) return flash(tr("No open reminders"));
      return focusReminders(due);
    }
  };

  const runDockItem = (idx: number) => {
    const chips = tailored.dockChips;
    if (idx === 0) return void listen();
    if (idx >= 1 && idx <= chips.length) {
      const chip = chips[idx - 1];
      recording.current?.cancel();
      setConvFocus({ zone: "chips", i: 0 });
      if (view === "home") setFocus({ area: "chat", i: 0 });
      else setExtAssistant("chat");
      if (chip) void send(chip, false);
      return;
    }
    recording.current?.cancel();
    setConvFocus({ zone: "controls", i: 0 });
    if (view === "home") setFocus({ area: "chat", i: 0 });
    else setExtAssistant("chat");
  };

  const closeConversation = () => {
    recording.current?.cancel();
    stopPlayback();
    if (view === "home") {
      setFocus({ area: "row", col: homeColIdx, i: 0 });
    } else {
      setExtAssistant(null);
    }
  };

  const activateConversation = () => {
    const cur = clampConversation(convFocus, convShape);
    if (cur.zone === "controls") {
      if (cur.i === 0) return void listen();
      if (cur.i === 1) {
        recording.current?.cancel();
        return openAsk();
      }
      if (cur.i === 2) return toggleSpeech();
      return;
    }
    if (cur.zone === "chips") {
      const chip = tailored.chatChips[cur.i];
      if (!chip) return;
      recording.current?.cancel();
      void send(chip, false);
      return;
    }
    // Inline media recommendation selected from the conversation thread!
    const turn = turnsWithResults[cur.row ?? turnsWithResults.length - 1];
    const hit = turn?.results?.[cur.i];
    if (!hit) return;
    closeConversation();
    if (turn.action === "resume") {
      const inProgress = live.current.continueItems.find((e) => e.title.id === hit.title.id);
      if (inProgress) return resume(inProgress);
    }
    openHit(hit);
  };

  // The microphone key where nothing else answers it: the assistant is on the home screen.
  useKeys(HEARS && (view === "profile" || view === "party"), (key) => {
    if (key !== "SearchVoice") return false;
    setView("home");
    void listen();
  });

  // Remote keys for the full-screen Conversation view (works identically over Home, Catalog, Detail and Mood).
  useKeys(chatOpen, (key) => {
    if (key === "SearchVoice") return void listen();
    if (key === "Blue") return toggleSpeech();
    if (key === "Back") return closeConversation();
    if (key === "Enter") return activateConversation();
    if (key === "Left" || key === "Right" || key === "Up" || key === "Down") {
      const next = stepConversation(convFocus, key, convShape);
      if (next.zone !== "controls" && recording.current && !recording.current.heard) {
        recording.current.cancel();
      }
      setConvFocus(next);
      return;
    }
    return true;
  });

  // Remote keys for the bottom Assistant Dock when focused over a non-Home screen (Catalog, Detail, Mood).
  useKeys(extAssistant === "dock" && !chatOpen, (key) => {
    if (key === "SearchVoice") return void listen();
    if (key === "Blue") return toggleSpeech();
    if (key === "Back" || key === "Up") {
      recording.current?.cancel();
      setExtAssistant(null);
      return;
    }
    if (key === "Enter") return runDockItem(extDockIdx);
    if (key === "Left" || key === "Right") {
      const next = stepDock(extDockIdx, key, tailored.dockChips.length);
      if (typeof next === "number") {
        if (next > 0 && recording.current && !recording.current.heard) recording.current.cancel();
        setExtDockIdx(next);
      }
      return;
    }
    return true;
  });

  /** Where app `i` of the home is for the remote: in the Apps card, or on the shelf. */
  const appFocus = (i: number): Focus => {
    const col = columns.findIndex((c) => c.kind === "apps");
    return col >= 0 ? { area: "row", col, i, inside: true } : { area: "shelf", i };
  };
  const inApps = focus.area === "shelf" || (focus.area === "row" && !!focus.inside && columns[focus.col ?? 0]?.kind === "apps");
  /** The app, input or All apps the remote is on, on the home or in All apps. */
  const appAt = inApps ? appItems[focus.i] : focus.area === "apps" ? everyApp?.[focus.i] : undefined;
  const runShelf = (it: ShelfItem | undefined) => {
    if (!it) return;
    if (it.kind === "all") return setFocus({ area: "apps", i: 0 });
    void (it.kind === "input" ? openInput(it.id) : openApp(it.id)).catch(failed(it.label));
  };
  const keepAppOrder = (next: string[]) => {
    setAppOrder(next);
    ownStore.setItem(APP_ORDER_KEY, JSON.stringify(next));
    homeChanged();
  };
  const appIds = () => orderApps(ownApps, appOrder).map((a) => a.id);
  /** One line of the menu on an app. */
  const runAppLine = (id: string, app: ShelfItem) => {
    if (id === "move") return setMovingApp({ id: app.id, orig: appOrder });
    if (id === "details") return void appDetails(app.id).catch(failed(app.label));
    if (id === "shelf-off") {
      setFocus({ area: "row", col: homeColIdx, i: 0 });
      return removeCard("apps");
    }
    if (id === "card" || id === "below") {
      saveHome({ appsAs: id === "card" ? "card" : "shelf" });
      setFocus({ area: "row", col: id === "card" ? homeColIdx : Math.max(0, homeColIdx - 1), i: 0 });
      return flash(id === "card" ? tr("The apps are one card of the row · Settings › Home screen") : tr("The apps are below the cards · Settings › Home screen"));
    }
    const others = prefs.hiddenApps.filter((x) => x !== app.id);
    if (id === "hide") {
      saveHome({ hiddenApps: [...others, app.id] });
      return flash(tr("{app} is hidden here · All apps still has it", { app: app.label }));
    }
    // First on the home.
    saveHome({ hiddenApps: others });
    keepAppOrder([app.id, ...appIds().filter((x) => x !== app.id), ...appOrder.filter((x) => !ownApps.some((a) => a.id === x))]);
    flash(tr("{app} is first of the apps", { app: app.label }));
  };
  const appPicked = view === "home" && !chatOpen && !appMenu && !movingApp && appAt?.kind === "app";
  const appHold = useOkHold(appPicked, () => runShelf(appAt), () => {
    if (!appAt) return;
    const lines = [
      ...(inApps ? [{ id: "move", label: tr("Move") }] : [{ id: "first", label: tr("First of the apps") }]),
      ...(appAt.hidden ? [] : [{ id: "hide", label: tr("Hide from the home") }]),
      ...(isAndroid() ? [{ id: "details", label: tr("App details") }] : []),
      ...(inApps ? [appsCard ? { id: "below", label: tr("Show the apps below the cards") } : { id: "card", label: tr("Show the apps as one card") }] : []),
      ...(focus.area === "shelf" ? [{ id: "shelf-off", label: tr("Remove the shelf") }] : []),
    ];
    setAppMenu({ menu: { name: appAt.label, lines, at: 0 }, app: appAt });
  }, undefined, setHoldSince);

  const activate = () => {
    const { area, i } = focus;
    if (area === "shelf" || area === "apps") return runShelf(appAt);
    if (area === "menu") return runMenu(i);
    if (area === "moods") return runStrip(i);
    if (area === "header") return pressHeader(i);
    if (area === "ask") return runDockItem(i);
    if (area === "chat") return activateConversation();
    if (area === "row") {
      // A card as a whole: OK goes inside it (a media card opens, useOkHold below). Inside, an item does its own thing.
      // On the Assistant card, OK opens the full chat.
      if (!focus.inside) {
        if (columns[focus.col ?? 0]?.kind === "assistant") {
          setConvFocus({ zone: "controls", i: 0 });
          return setFocus({ area: "chat", i: 0 });
        }
        return setFocus(enter(focus, layout));
      }
      const col = columns[focus.col ?? 0];
      // The bar under an opened media card's last row: back to its first title, the assistant's picks, or the catalog.
      if (col?.kind === "media" && (i === END_TOP || i === ABOVE)) return setFocus({ ...focus, i: 0 });
      if (col?.kind === "media" && i === END_RECOMMEND) return col.recs?.status === "loading" ? undefined : col.recommend?.();
      if (col?.kind === "media" && i === END_ALL) return col.seeAll?.();
      // A row under the picks (My List, a genre): its own item.
      if (col?.kind === "media" && i >= col.items.length) {
        const { r, x } = rowAt(expandedRows(col), i);
        return (col.more ?? []).filter((m) => m.items.length)[r - 1]?.run(x);
      }
      col?.run(i);
    }
  };

  /**
   * Play on a card: what is in progress on it goes on at once, without opening the card; with nothing in progress it
   * opens, as with OK. On a title of an opened card, that title plays.
   */
  const playHere = () => {
    const col = columns[focus.col ?? 0];
    if (col?.kind !== "media") return;
    const at = focus.inside ? focus.i : 0;
    if (!focus.inside && !col.items[0]?.resume) return setFocus(enter(focus, layout));
    const t = targetAt(col, at);
    if (!t) return focus.inside ? activate() : col.run(0);
    if (!focus.inside) flash(tr("Resuming {title}", { title: t.title.name }));
    playTitle(t.type, t.title);
  };

  // On a media card as a whole, OK is split: a short press opens it, a long one opens its style menu (the remote sends
  // no repeats for a held OK). Everywhere else OK acts on the keydown as before.
  const pickedCard = view === "home" && !chatOpen && !styleMenu && !removeMenu && !moving && focus.area === "row" && !focus.inside;

  /** Starts moving a card: Left and Right slide it along the row, OK keeps it there, Back puts it back. */
  const startMove = (key: string) => {
    setMoving({ key, orig: order });
    setFocus({ area: "row", col: columns.findIndex((c) => c.key === key), i: 0 });
  };
  /** One step of a move: the order is applied on the next render, so focus is placed where the card will be. */
  const stepMove = (key: string, dir: -1 | 1) => {
    const keys = columns.map((c) => c.key);
    const next = moveKey(keys, key, dir);
    if (next.every((k, i) => k === keys[i])) return;
    setOrder(keepOrder(next, order));
    setFocus({ area: "row", col: next.indexOf(key), i: 0 });
  };
  const openPicked = () => {
    const c = columns[focus.col ?? 0];
    if (c?.kind === "assistant") {
      setConvFocus({ zone: "controls", i: 0 });
      return setFocus({ area: "chat", i: 0 });
    }
    setFocus(enter(focus, layout));
  };
  const hold = useOkHold(pickedCard, openPicked, () => {
    const c = columns[focus.col ?? 0];
    // A card taken off a child's home could not be put back.
    if (kids) return openPicked();
    if (c?.kind === "media" && styleable(c.style)) setStyleMenu(openStyleMenu(c.key, c.style));
    else if (c && canRemove(c.key)) setRemoveMenu({ key: c.key, line: 0 });
    else openPicked();
  }, undefined, setHoldSince);

  // On a title tile inside an opened media card the same split: a short OK does what it did (plays or opens), a long
  // one opens the title's menu (details, play, watched, My List), or that of a video or of another app's title. The Open
  // tile and the rows under it stay immediate.
  const tileCol = view === "home" && !chatOpen && focus.area === "row" && focus.inside ? columns[focus.col ?? 0] : undefined;
  const tilePicked = !styleMenu && !removeMenu && !moving && !tileMenu && tileCol?.kind === "media" && !!(targetAt(tileCol, focus.i) ?? ownAt(tileCol, focus.i));
  const tileHold = useOkHold(tilePicked, activate, () => {
    if (tileCol?.kind !== "media") return;
    const target = targetAt(tileCol, focus.i);
    const own = target ? null : ownAt(tileCol, focus.i);
    if (own) {
      const lines = own.lines();
      return setTileMenu({ menu: { name: own.name, lines: [...lines, ...(own.row ? [lookLine(lookOf(own.row))] : [])], at: 0 }, row: own.row, own: lines });
    }
    if (!target) return;
    const lines: TileMenu["lines"] = titleMenu({
      series: target.type !== "movie",
      hasProgress: target.resume,
      watched: isTitleWatched(target.title.id),
      saved: inLibrary(target.type, target.title.id),
      saga: false,
      tile: true,
      going: target.resume,
    });
    if (target.suggestion) lines.push({ id: "dismiss", label: `✕ ${tr("Remove from suggestions")}` });
    lines.push(lookLine(lookOf(target.row)));
    setTileMenu({ menu: { name: target.title.name, lines, at: 0 }, row: target.row, target });
  }, undefined, setHoldSince);
  /** The menu's "Row look" line: Left and Right (or OK) change how the whole row draws, at once. */
  const lookLine = (shape: RowShape) => ({ id: "look", label: `▦ ${tr("Row look")}`, value: `‹ ${tr(ROW_SHAPE_LABEL[shape])} ›` });
  /** A row's look: the one picked for it, else stills for Continue watching, else posters. */
  const lookOf = (row: string): RowShape => rowLooks[row] ?? (row.endsWith("/continue") ? "landscape" : rowShape(rowLooks, row));
  const stepLook = (m: NonNullable<typeof tileMenu>, row: string, dir: 1 | -1) => {
    const next = stepShape(lookOf(row), dir);
    const looks = { ...rowLooks, [row]: next };
    setRowLooks(looks);
    saveRowLooks(ownStore, looks);
    homeChanged();
    setTileMenu({ ...m, menu: { ...m.menu, lines: m.menu.lines.map((l) => (l.id === "look" ? lookLine(next) : l)) } });
  };
  /** One line of the tile menu. */
  const runTileLine = (id: string, t: TileTarget) => {
    const { name } = t.title;
    if (id === "leave") {
      void forgetProgress(t.title.id).then((ok) => ok || flash(tr("Couldn't remove it everywhere; it may come back")));
      setContinueItems((l) => l.filter((e) => e.title.id !== t.title.id));
      // Another app's own copy of it would take its place.
      leaveOthers(name);
      return flash(tr("{name} removed from Continue watching", { name }));
    }
    if (id === "dismiss") {
      const next = dismiss(dismissed, t.title.id);
      setDismissed(next);
      saveDismissed(ownStore, next);
      return flash(tr("{name} removed from suggestions", { name }));
    }
    if (id === "details") return openHit({ type: t.type, title: t.title });
    if (id === "play") return playTitle(t.type, t.title);
    if (id === "watched") {
      const on = toggleTitleWatched(t.title.id, t.type);
      // Watched, it leaves Continue watching and the rows; the profile hears of it by itself.
      if (on) {
        setContinueItems((l) => l.filter((e) => e.title.id !== t.title.id));
        leaveOthers(name);
      }
      setMarks((n) => n + 1);
      return flash(on ? tr("{name} marked watched", { name }) : tr("{name} marked not watched", { name }));
    }
    if (id === "mylist") {
      const on = toggleLibrary(t.type, t.title);
      setMyList(loadLibrary());
      return flash(on ? tr("{name} added to My List", { name }) : tr("{name} removed from My List", { name }));
    }
  };

  const waiting = view === "home" && mode === "unknown";
  useKeys(view === "home" && !chatOpen && !waiting, (key) => {
    // The menu on an app, as the tile menu under it.
    if (appMenu) {
      if (key === "Enter" && appHold.holding()) return;
      const r = stepTitleMenu(appMenu.menu.at, appMenu.menu.lines.length, key);
      if (r === "close") setAppMenu(null);
      else if (r === "run") {
        const line = appMenu.menu.lines[appMenu.menu.at];
        setAppMenu(null);
        if (line) runAppLine(line.id, appMenu.app);
      } else if (r !== appMenu.menu.at) setAppMenu({ ...appMenu, menu: { ...appMenu.menu, at: r } });
      return;
    }
    // Moving an app on the shelf or in its card: OK keeps the order, Back puts the old one back.
    if (movingApp) {
      if (key === "Enter" && appHold.holding()) return;
      const shown = appItems.filter((s) => s.kind === "app").map((s) => s.id);
      if (key === "Left" || key === "Right" || (appsCard && (key === "Up" || key === "Down"))) {
        const dir = key === "Left" || key === "Up" ? -1 : 1;
        // A line of the card is a few places along the order.
        const by = key === "Up" || key === "Down" ? CARD_ACROSS : 1;
        const at = shown.indexOf(movingApp.id);
        if (shown[at + dir * by] === undefined) return;
        let next = appOrder;
        for (let k = 0; k < by; k++) {
          next = moveApp(orderApps(ownApps, next).map((a) => a.id), shown, movingApp.id, dir, next);
          const here = shown.indexOf(movingApp.id);
          [shown[here], shown[here + dir]] = [shown[here + dir], shown[here]];
        }
        setAppOrder(next);
        setFocus(appFocus(at + dir * by));
      } else if (key === "Enter") {
        keepAppOrder(appOrder);
        setMovingApp(null);
      } else if (key === "Back") {
        setAppOrder(movingApp.orig);
        setFocus(appFocus(Math.max(0, orderApps(ownApps.filter((a) => !prefs.hiddenApps.includes(a.id)), movingApp.orig).findIndex((a) => a.id === movingApp.id))));
        setMovingApp(null);
      }
      return;
    }
    // The tile menu takes every key while it is open: Up and Down pick, OK does it, Back leaves it.
    if (tileMenu) {
      if (key === "Enter" && tileHold.holding()) return;
      if (tileMenu.row && tileMenu.menu.lines[tileMenu.menu.at]?.id === "look" && (key === "Left" || key === "Right" || key === "Enter")) return stepLook(tileMenu, tileMenu.row, key === "Left" ? -1 : 1);
      const r = stepTitleMenu(tileMenu.menu.at, tileMenu.menu.lines.length, key);
      if (r === "close") setTileMenu(null);
      else if (r === "run") {
        const { menu, target, own } = tileMenu;
        const line = menu.lines[menu.at];
        setTileMenu(null);
        if (line && target) runTileLine(line.id, target);
        const said = own?.[menu.at]?.run();
        if (said) flash(said);
      } else if (r !== tileMenu.menu.at) setTileMenu({ ...tileMenu, menu: { ...tileMenu.menu, at: r } });
      return;
    }
    // Moving a card: Left and Right slide it, OK keeps the order (saved), Back puts the old order back.
    if (moving) {
      if (key === "Enter" && hold.holding()) return;
      if (key === "Left" || key === "Right") stepMove(moving.key, key === "Left" ? -1 : 1);
      else if (key === "Enter") {
        saveOrder(ownStore, order);
        homeChanged();
        setMoving(null);
      } else if (key === "Back") {
        setOrder(moving.orig);
        setMoving(null);
        setFocus({ area: "row", col: Math.max(0, applyOrder(columns, moving.orig).findIndex((c) => c.key === moving.key)), i: 0 });
      }
      return;
    }
    // The move/remove menu (a long OK on any other card): Up and Down pick, OK does it, Back leaves it.
    if (removeMenu) {
      if (key === "Enter" && hold.holding()) return;
      if (key === "Enter") {
        const m = removeMenu;
        setRemoveMenu(null);
        if (m.line === 0) startMove(m.key);
        else removeCard(m.key);
      } else if (key === "Up" || key === "Down") setRemoveMenu({ ...removeMenu, line: key === "Up" ? 0 : 1 });
      else if (key === "Back") setRemoveMenu(null);
      return;
    }
    // The card style menu takes every key while it is open. OK keeps the style, Back puts the old one back.
    if (styleMenu) {
      if (key === "Enter" && hold.holding()) return;
      const r = stepStyleMenu(styleMenu, key);
      if (r === "keep") {
        const next = { ...cardStyles, [styleMenu.key]: styleMenu.style };
        setCardStyles(next);
        saveCardStyles(ownStore, next);
        homeChanged();
        setStyleMenu(null);
      } else if (r === "undo") setStyleMenu(null);
      else if (r === "move") {
        const k = styleMenu.key;
        const next = { ...cardStyles, [k]: styleMenu.style };
        setCardStyles(next);
        saveCardStyles(ownStore, next);
        homeChanged();
        setStyleMenu(null);
        startMove(k);
      } else if (r === "remove") {
        const k = styleMenu.key;
        setStyleMenu(null);
        removeCard(k);
      } else setStyleMenu(r);
      return;
    }
    // Channel Down (CH-) or Search opens the search.
    if (key === "ChannelDown" || key === "Search") return openSearch();
    // The microphone key talks to Secretary on the home screen; Red flips the picture mode, Green cycles the theme, Blue
    // mutes spoken replies.
    if (key === "SearchVoice") return void listen();
    if (key === "Red") return togglePicture();
    if (key === "Blue") return toggleSpeech();
    if (key === "Green") return pickTheme(flipTheme(themePref, new Date().getHours(), lux));
    if (key === "ChannelUp") {
      getTvInputBridge().close();
      setFocus({ area: "header", i: HEADER_SEARCH });
      return;
    }
    if (key === "Enter") return pickedCard || hold.holding() || tilePicked || tileHold.holding() || appPicked || appHold.holding() ? undefined : void activate();
    if (menuOpen && key === "Back") return closeMenu();
    if (stripOpen && (key === "Back" || key === "Up" || key === "Down")) return closeStrip();
    if (menuOpen && (key === "Left" || key === "Right")) return;
    if ((key === "PlayPause" || key === "Play") && focus.area === "row") return playHere();
    if (key === "Back" && focus.area === "row" && focus.inside) return setFocus(leave(focus));
    if (key === "Back" && focus.area === "apps") return setFocus(appFocus(appItems.length - 1));
    if (key === "Back" && (focus.area === "ask" || focus.area === "shelf")) {
      recording.current?.cancel();
      return setFocus({ area: "row", col: homeColIdx, i: 0 });
    }
    // Secretary is the device's home: Back goes to its first card, there is nowhere to leave to.
    if (key === "Back" && isHome()) return setFocus({ area: "row", col: 0, i: 0 });
    if (key === "Back") {
      const now = performance.now();
      if (now - lastBack.current < EXIT_WINDOW_MS) return void playFarewell().finally(() => exitApp());
      lastBack.current = now;
      flash(tr("Press Back again to leave Secretary"));
      return;
    }
    if (key === "Left" || key === "Right" || key === "Up" || key === "Down") {
      if (focus.area === "ask" && key === "Up") {
        recording.current?.cancel();
      }
      const on = columns[focus.col ?? 0];
      if (focus.inside && focus.i === ABOVE && on?.kind === "media" && on.tabs && (key === "Left" || key === "Right")) return on.tabs.pick(on.tabs.at + (key === "Left" ? -1 : 1));
      const to = step(focus, key, { ...layout, col: homeColIdx });
      // Back onto the shelf where the remote last was on it.
      const next = to.area === "shelf" && focus.area !== "shelf" ? { ...to, i: Math.min(lastShelf.current, shelf.length - 1) } : to;
      if (focus.area === "ask" && next.area === "ask" && next.i > 0 && recording.current && !recording.current.heard) {
        recording.current.cancel();
      }
      if (next !== focus) setFocus(next);
      return;
    }
    return false;
  });

  // Under the name, only what needs doing (an error, signing in); what the TV is connected to is a pair of icons,
  // and the words for it open with the profile menu.
  const status = error ?? (me ? "" : tr("Not signed in to Nuvio"));

  // The device's screensaver shows this profile's titles (saver.ts); a child's, only the children's collection.
  useEffect(
    () => sendSaver(saverItems(kids, continueItems, [...trending.movie, ...trending.series], collectionCards.filter((c) => kidsCard(c.key)).flatMap((c) => folderRows(c, folderTitles).flatMap((r) => r.titles)))),
    [kids, continueItems, trending, collectionCards, folderTitles],
  );
  const dark = isPlayingMedia && !nightSet.films ? DAYLIGHT : nightLayer(night.level, night.on ? nightSet.warm : "off");

  act.current = {
    flash,
    runShelf,
    browse,
    openHit,
    resume,
    openRecent,
    focusReminders,
    toggleReminderAt,
    newReminder,
    restoreCard,
    askRecommend,
    applyMood,
    watchYoutube,
    videoLines,
    leaveOther,
  };

  /**
   * Its card is open, or Continue watching with videos in it: one is likely next, and YouTube's player takes seconds to
   * make. It stays for as long as the card is open: made and dropped title by title, each would hold the page up.
   */
  const opened = view === "home" && !kids && columns[openCol]?.key;
  const onYoutubeCard = opened === "youtube";
  const youtubeAhead = (onYoutubeCard || (opened === CONTINUE_KEY && videosLeft)) && YOUTUBE_PLAYER_URL !== "";
  youtubeCardOpen.current = onYoutubeCard;
  useEffect(() => {
    if (!onYoutubeCard) readYoutube();
  }, [onYoutubeCard]);

  /** The one header over a panel (Lights, Watch together): picture, sound and night mode act in place, the rest leave for home. */
  const panelHeader: PanelHeader = {
    time,
    person: { ...headerPerson, sub: status || undefined },
    buttons: headerButtons(pictureMode, soundOn, openReminders, moodKey, moon),
    press: (i) => {
      if (!IN_PLACE.includes(i)) {
        setView("home");
        setFocus({ area: "header", i });
      }
      pressHeader(i);
    },
  };
  const links: IconName[] = me ? ["sync"] : [];
  const menuInfo = [me ? tr("Nuvio · synced as {name}", { name: me.name }) : tr("Nuvio · not signed in")];

  const wave = waveState({ listening, asking, answered });
  const liveStatus = statusForInteraction({
    listening,
    opening: micOpening,
    hearing,
    transcribing,
    asking,
    speaking: speakingAudio,
  }) || tr(WAVE_STATUS[wave]);
  const showAssistantBar = !kids && (
    view === "home" ||
    view === "lights" ||
    (view === "catalog" && catalogCtx?.screen !== "player" && catalogCtx?.screen !== "hub" && !catalog?.hub));

  const askView = {
    wave,
    status: liveStatus,
    prompt: listening ? undefined : lastAnswer?.prompt,
    reply: lastAnswer?.reply ?? "",
    turnId: lastAnswer?.id ?? 0,
    focused: inHomeDock,
    full: inHomeChat,
  };

  return (
    <GlassRoot
      mode="fake"
      wallpaper={backdrop?.wallpaper}
      frost={backdrop?.frost}
      mood={moodOn ? { palette: shownMood, day: theme === "day" } : undefined}
      sheen={effective(fx).shimmer && { palette: shownMood }}
      class={theme === "day" && view !== "catalog" && !youtubeOn ? "nest sg-day" : "nest"}
    >
      {view === "signin" ? (
        <SignIn
          onDone={(account) => {
            // Nobody is watching as it yet: a PIN is asked for before anything of a profile shows.
            setSignedInto(account);
            setView("profiles");
          }}
          onClose={() => {
            if (accounts.all().length) return setView("profiles");
            skipSignIn();
            setView("home");
          }}
        />
      ) : view === "profiles" ? (
        <Profiles
          key={askPin ? `${askPin.account}:${askPin.index}` : ""}
          start={signedInto}
          asked={askPin ?? undefined}
          must={askWho() || kidsLocked()}
          locked={kidsLocked()}
          onPicked={picked}
          onSignIn={() => setView("signin")}
          onSignedOut={() => {
            flash(tr("Signed out of Nuvio"));
            if (!accounts.all().length) setView("home");
          }}
          onClose={() => (setAskPin(null), setView("home"))}
        />
      ) : view === "catalog" && catalog ? (
        <CatalogHost entry={catalog} host={embeddedHost} />
      ) : view === "youtube" ? (
        null // under the screens, below
      ) : view === "profile" ? (
        <ProfilePage
          header={panelHeader}
          person={headerPerson}
          menu={menuItems}
          onMenu={(i) => {
            if (i === 0 || i === 1) setView("home");
            runMenu(i);
          }}
          accounts={[
            { label: "Nuvio", value: me ? tr("Watching as {name}", { name: me.name }) : tr("Not signed in"), run: () => runMenu(0) },
            { label: "Simkl", value: simkl()?.signedIn() ? tr("Connected") : tr("Not connected"), run: () => browse({ type: "movie", hub: { tab: "settings", category: "Accounts" } }) },
            { label: "SmartThings", value: homeConfigured() ? tr("Connected") : tr("Not set up"), run: () => browse({ type: "movie", hub: { tab: "settings", category: "Automation" } }) },
          ]}
          recent={continueItems.slice(0, 12).map((e) => ({ poster: posterUrl(e.title), title: e.title.name, open: () => playTitle(e.type, e.title, false) }))}
          onJoinRoom={(code) =>
            void partyApi.summary(code).then(
              (room) => {
                const { type: kind, titleId } = contentApp(room.contentId);
                browse({ type: kind, open: { type: kind, title: { id: titleId, name: roomTitle(room.title), year: "", rating: "" }, autoPlay: false, room: room.code } });
              },
              (e) => flash(tr(partyErrorText(e))),
            )
          }
          flash={flash}
          onClose={() => {
            setView("home");
            setFocus({ area: "header", i: HEADER_PROFILE });
          }}
        />
      ) : view === "party" ? (
        <WatchTogether
          header={panelHeader}
          onClose={() => setView("home")}
          onJoinHere={(o) => browse({ type: o.type, open: { type: o.type, title: { ...o.title, year: "", rating: "" }, autoPlay: false, room: o.room } })}
        />
      ) : view === "lights" ? (
        <MoodPanel
          devices={devices}
          scenes={scenes}
          header={panelHeader}
          active={extAssistant === null}
          onAssistant={openExternalAssistant}
          onMood={applyMood}
          onSetup={() => browse({ type: "movie", hub: { tab: "settings", category: "Automation" } })}
          onClose={() => setView("home")}
        />
      ) : view === "search" ? (
        <SearchScreen
          key={query}
          time={time}
          person={{ ...headerPerson, sub: status || undefined }}
          buttons={headerButtons(pictureMode, soundOn, openReminders, moodKey, moon)}
          find={findTitles}
          initialQuery={query}
          voice={searchVoice}
          onQuery={(q) => (lastSearch = q)}
          onOpen={(hit) => {
            setSearchFrom(null);
            browse({ type: hit.type, open: { type: hit.type, title: hit.title } });
          }}
          onHeader={(i) => {
            if (i === HEADER_NIGHT) return pressHeader(i);
            setSearchFrom(null);
            setView("home");
            setFocus({ area: "header", i });
            pressHeader(i);
          }}
          onClose={closeSearch}
        />
      ) : waiting ? (
        <KidsGate failed={homeFailed} onRetry={refreshHome} onSwitch={() => setView("profiles")} />
      ) : (
        <Home
          focus={focus}
          time={time}
          ask={askView}
          menu={menuOpen ? menuItems : null}
          menuInfo={menuInfo}
          links={links}
          glow={glow}
          columns={columns}
          open={openReminders}
          status={status}
          me={me}
          styleMenu={styleMenu}
          removeMenu={removeMenu}
          tileMenu={tileMenu?.menu ?? null}
          moving={moving?.key ?? null}
          pictureMode={pictureMode}
          soundOn={soundOn}
          mood={moodKey}
          night={moon}
          shelf={shelf}
          apps={everyApp}
          marks={!kids}
          appMenu={appMenu?.menu}
          movingApp={movingApp?.id}
          moodStrip={stripOpen ? { moods: stripMoods, active: moodKey } : null}
        />
      )}
      {/* One place for both, so that the player made while its card is open is there when YouTube opens. */}
      {(view === "youtube" || youtubeAhead) && (
        <YoutubeHost
          key={currentOwner() ?? ""}
          ahead={view !== "youtube"}
          lib={youtubeNow().lib}
          header={panelHeader}
          news={youtubeOwn.news}
          videos={youtubeOwn.videos}
          feed={youtubeFeed.rows}
          open={youtubeOpen}
          playerUrl={YOUTUBE_PLAYER_URL}
          onApp={(id) => launchYoutube(id && watchPayload(id))}
          onWatching={setYoutubeOn}
          onVoice={HEARS ? () => openExternalAssistant("voice") : undefined}
          talking={extAssistant !== null}
          flash={flash}
          onClose={() => setView("home")}
        />
      )}
      {showAssistantBar && (
        <AssistantDock
          wave={wave}
          status={said || liveStatus}
          reply={lastAnswer?.reply ?? ""}
          tailored={tailored}
          focused={dockFocused}
          focusIndex={activeDockIndex}
          compact={view !== "home" || openCol >= 0 || shelf.length > 0}
          // An open card has the room to itself, but for what the assistant is doing just then.
          hidden={chatOpen || (view === "home" && openCol >= 0 && wave === "idle")}
          listening={listening}
          canListen={CAN_LISTEN}
          audio={HEARS ? REMOTE_MIC : audioRoute}
        />
      )}
      <ConversationOverlay
        open={chatOpen}
        turns={talk.turns}
        wave={wave}
        status={liveStatus}
        listening={listening}
        asking={asking}
        said={said}
        pendingPrompt={pendingPrompt}
        tailored={tailored}
        focus={convFocus}
        audio={HEARS ? REMOTE_MIC : audioRoute}
        speakOn={speakReplies}
        canSpeak={VOICE_KEYS.speak}
        canListen={CAN_LISTEN}
      />
      <HoldPill since={holdSince} />
      {toast && (
        <Glass x={560} y={1000} w={800} h={60} class="nest-toast">
          <span>{toast}</span>
        </Glass>
      )}
      <i class={`nest-dim${dark.opacity ? "" : " is-off"}`} style={dark} />
    </GlassRoot>
  );
}
