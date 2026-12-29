// Fixture data for the real screens, typed against their own props so `pnpm typecheck` catches drift.
// Invented titles and places only (CLAUDE.md: no sources).
import type { HostApp } from "@secretary/catalog-kit/src/host.ts";
import { type DashboardSettings, DEFAULT_SETTINGS } from "@secretary/catalog-kit/src/lib/settings.ts";
import type { HomeRow, Title } from "@secretary/catalog-kit/src/lib/types.ts";
import type { SearchResult } from "@secretary/launcher/src/apps.ts";
import type { MenuPage } from "@secretary/catalog-kit/src/lib/playermenu.ts";
import type { SagaDef } from "@secretary/catalog-kit/src/lib/sagas.ts";
import type { NuvioFolder } from "@secretary/catalog-kit/src/ui/NuvioFolder.tsx";
import type { Weather } from "@secretary/launcher/src/assistant.ts";
import { type AssistantTurn, briefing } from "@secretary/launcher/src/assistant.ts";
import { type CardStyle, collapsedShape, styleFor } from "@secretary/launcher/src/card-style.ts";
import { coverPicks } from "@secretary/launcher/src/card-covers.ts";
import type { MediaItem, OwnLine, RowColumn } from "@secretary/launcher/src/cards.tsx";
import type { RecState } from "@secretary/launcher/src/recommend.ts";
import { appIcon } from "@secretary/launcher/src/app-icons.ts";
import { allApps, type ShelfItem, shelfItems, type TvInput } from "@secretary/launcher/src/shelf.ts";
import { episodeLabel } from "@secretary/launcher/src/card-rows.ts";
import { DISCOVER } from "@secretary/launcher/src/discover.ts";
import { mainMoods } from "@secretary/launcher/src/moods.ts";
import { collectionLine } from "@secretary/launcher/src/collections.ts";
import { type ContinueTab, type Halfway, tabbed } from "@secretary/launcher/src/continue-card.ts";
import { describeIntent, dueLabel, foundReply, sayWeatherForPrompt } from "@secretary/assistant";
import { tr } from "@secretary/tv-kit";
import { YOUTUBE_APP_ID } from "@secretary/launcher/src/config.ts";
import type { AskView } from "@secretary/launcher/src/home.tsx";
import { lightCount, lightsOnLabel } from "@secretary/launcher/src/light-count.ts";
import type { SmartThings } from "@secretary/smartthings";
import type { SmartThingsSetup } from "@secretary/launcher/src/smartthings-settings.tsx";
import type { StDevice, StRoom, StScene } from "@secretary/smartthings";
import { type Art, TITLES } from "./art.ts";

const noop = () => {};

export const WEATHER: Weather = {
  tempC: 14,
  label: "Partly cloudy",
  icon: "⛅",
  glyph: "partly",
  place: "Example Bay",
  hours: ["15", "16", "17", "18", "19", "20"].map((hour, i) => ({
    hour,
    tempC: 14 - Math.floor(i / 2),
    glyph: i < 2 ? "partly" : i < 4 ? "cloud" : "rain",
  })),
  days: ["2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"].map((date, i) => ({
    date,
    minC: 6 + i,
    maxC: 14 - i,
    glyph: (["partly", "rain", "cloud", "clear"] as const)[i],
  })),
};

export const ASK_IDLE: AskView = {
  wave: "idle",
  status: "",
  reply: "",
  turnId: 1,
  focused: false,
  full: false,
};

/** The hours of the workbench's day. */
const day = (hour: number) => new Date(2026, 10, 20, hour);
const FILMS = { kind: "movie", genre: "Comedy" } as const;

/** What was asked, and what the assistant says to it (launcher conversation.tsx), in the workbench's language. */
export function askConversationFixture(art: Art): readonly AssistantTurn[] {
  const tonight = tr("Is it cold tonight?");
  return [
    { id: 1, prompt: tonight, reply: sayWeatherForPrompt(WEATHER, tonight), action: "weather", source: "tv", at: 1 },
    {
      id: 2,
      prompt: tr("Show me a comedy film"),
      reply: foundReply(FILMS, true),
      action: "watch",
      query: describeIntent(FILMS),
      source: "tv",
      at: 2,
      results: Array.from({ length: 6 }, (_, i) => ({
        type: "movie" as const,
        title: {
          id: `dz:chat-${i}`,
          name: TITLES[i % TITLES.length],
          year: String(2016 + i),
          rating: (7.2 + (i % 4) * 0.4).toFixed(1),
          poster: art.posters[i % art.posters.length],
          description: "A placeholder coastal mystery drawn by the design workbench for Secretary's inline recommendations.",
        },
      })),
    },
  ];
}

export const ASK_ANSWER: AskView = {
  wave: "speaking",
  status: "",
  get prompt() {
    return tr("Show me a comedy film");
  },
  get reply() {
    return foundReply(FILMS, true);
  },
  turnId: 2,
  focused: false,
  full: false,
};

const title = (art: Art, i: number): Title => ({
  id: `dz:${i}`,
  name: TITLES[i % TITLES.length],
  year: String(1998 + ((i * 7) % 27)),
  rating: (6 + ((i * 3) % 30) / 10).toFixed(1),
  description: "A placeholder title drawn by the design workbench.",
  genre: ["Drama"],
  runtime: `${95 + i * 4} min`,
  poster: art.posters[i % art.posters.length],
  background: art.backgrounds[i % art.backgrounds.length],
});

/** A media card's titles: the first `going` in progress, the rest picks, ranked on the day's list (`list`). */
function media(art: Art, from: number, n: number, going: number, sub: (i: number) => string, list?: string): MediaItem[] {
  return Array.from({ length: n }, (_, k) => {
    const i = (from + k) % TITLES.length;
    return {
      poster: art.posters[i],
      still: art.stills[i],
      title: TITLES[i],
      sub: sub(k),
      rating: (6 + ((i * 3) % 30) / 10).toFixed(1),
      about: "A placeholder synopsis drawn by the design workbench, long enough to show how three lines of a title's description sit under its name on the opened card.",
      // Most titles have a Fanart.tv logo (titleArt); every third has none, so its name shows instead.
      ...(i % 3 !== 2 ? { logo: art.logos[i] } : {}),
      ...(k < going ? { resume: true, progress: 0.25 + 0.15 * k, left: tr("{n} min left", { n: 42 - k * 9 }) } : k === going ? { badge: tr("Top film") } : {}),
      ...(k >= going && list ? { rank: tr("No. {n} in {list}", { n: k - going + 1, list: tr(list) }) } : {}),
    };
  });
}

/** The first `n` titles as episodes in progress, as app.tsx names them (card-rows.ts episodeLabel): one with no real name. */
function withEpisodes(items: MediaItem[], n: number): MediaItem[] {
  const names = ["The Long Night", "Episode 5", "A Door in the Fog"];
  return items.map((it, k) => {
    if (k >= n) return it;
    const episode = episodeLabel({ season: k + 1, episode: k + 3, name: names[k % names.length] });
    return { ...it, sub: episode, episode };
  });
}

/** The end bar's "Recommend me" in each state, as the cards show it: Cinema asked nothing, Shows is asking, Anime has picks. */
const RECS: Record<string, RecState | undefined> = {
  cinema: undefined,
  shows: { status: "loading" },
  anime: {
    status: "ready",
    items: TITLES.slice(5, 13).map((name, k) => ({ type: "anime", title: { id: `dz:rec${k}`, name, year: "2023", rating: "7.8" } })),
    reply: "Here are top anime worth a look.",
  },
};

/** What the page of the home does with its cards: the made-up YouTube, and the titles taken off Continue watching. */
export interface HomeActs {
  youtube?: RowColumn;
  gone?: readonly string[];
  leave?(name: string): void;
  /** Videos left halfway, for the Continue watching card. */
  videos?: readonly MediaItem[];
  /** OK on a title of that card, and the names played so far, the last one first: they lead its row, as on the TV. */
  play?(name: string): void;
  played?: readonly string[];
  /** The tab the opened card is on, and changing it. */
  tab?: ContinueTab;
  pickTab?(t: ContinueTab): void;
  /** No Continue watching card: a child's home, or the card taken off. */
  apart?: boolean;
}

/** Today's styles unless the workbench's own menu changed them (`styles`). `turn` is the covers' turn (card-covers.ts):
 *  the folded cards show other titles on each, none twice. */
export function nestColumns(art: Art, styles: Record<string, CardStyle> = {}, turn = 0, { youtube, gone = [], leave = noop, videos = [], play = noop, played = [], tab = "all", pickTab = noop, apart = false }: HomeActs = {}): RowColumn[] {
  const onCovers = new Set<string>();
  const covers = (all: MediaItem[], style: CardStyle) =>
    coverPicks(all, collapsedShape(style).count, turn, onCovers, (it) => ({ id: it.title, name: it.title }));
  // As app.tsx builds them: Continue watching first (landscape stills), then the picks, My List, the genres, and on
  // Anime the assistant's picks above the end bar.
  const card = (key: string, kind: "movie" | "series" | "anime", name: string, unit: string, whole: MediaItem[], started: number): RowColumn => {
    const all = whole.filter((it) => !gone.includes(it.title));
    const going = all.filter((it) => it.resume).length;
    const [now, next] = going ? [all.slice(0, going), all.slice(going)] : [all, []];
    const titles = (list: MediaItem[], resume: boolean) => (i: number) => (list[i] ? { type: "movie" as const, title: { id: list[i].title, name: list[i].title, year: "", rating: "" }, resume, row: key } : null);
    // The second title in progress is another app's, whose menu is its own.
    const other = started > 1 ? now.findIndex((it) => it.resume && it.title === whole[1].title) : -1;
    const lines = (name: string): OwnLine[] => [
      { id: "open", label: `▶ ${tr("Open in {app}", { app: "Example" })}`, run: noop },
      { id: "leave", label: `⊘ ${tr("Remove from Continue watching")}`, run: () => (leave(name), tr("{name} removed from Continue watching", { name })) },
    ];
    return {
      kind: "media",
      key,
      name,
      unit,
      // One word, whatever the card holds (app.tsx MEDIA).
      label: name,
      episodes: key !== "cinema",
      items: now,
      target: (i) => (i === other ? null : titles(now, going > 0)(i)),
      own: (i) => (i === other ? { name: now[i].title, lines: () => lines(now[i].title) } : null),
      small: covers(apart ? all : [...next, ...now], styleFor(styles, key)),
      heading: going ? tr("Continue watching") : tr("Tonight's picks"),
      wide: going > 0,
      style: styleFor(styles, key),
      run: noop,
      recommend: noop,
      seeAll: noop,
      recs: RECS[key],
      more: [
        ...(going ? [{ label: tr("Tonight's picks"), items: next, run: noop, target: titles(next, false) }] : []),
        ...["My List", ...DISCOVER.filter((d) => d.kind === kind).map((d) => d.label)].map((words, r) => ({
          label: tr(words),
          items: media(art, r * 3, 10, 0, () => "2024"),
          run: noop,
        })),
        ...(RECS[key]?.status === "ready" ? [{ label: tr("Picked for you"), items: media(art, 5, 8, 0, () => "2023"), run: noop }] : []),
      ],
    };
  };
  const cinema = media(art, 0, 10, 2, () => "2019", "today's popular films");
  const shows = withEpisodes(media(art, 2, 8, 3, (k) => (k < 3 ? "" : "2022"), "today's popular shows"), 3);
  // Films, shows and videos in turn, as they were last watched (launcher continue-card.ts).
  const left = [
    { of: cinema.filter((it) => it.resume), as: { own: { type: "movie" } } },
    { of: shows.filter((it) => it.resume), as: { own: { type: "series" } } },
    { of: videos, as: { video: {} } },
  ].map(({ of, as }) => of.filter((it) => !gone.includes(it.title)).map((it) => ({ it, ...as }) as unknown as Halfway & { it: MediaItem }));
  const everything = apart ? [] : Array.from({ length: 6 }, (_, k) => left.flatMap((l) => l[k] ?? [])).flat();
  const turnOf = ({ it }: { it: MediaItem }) => (played.includes(it.title) ? played.indexOf(it.title) : played.length);
  everything.sort((a, b) => turnOf(a) - turnOf(b));
  const { tabs, at, list } = tabbed(everything, tab);
  const itemOf = (h: Halfway) => (h as (typeof everything)[number]).it;
  const halfway = list.map(itemOf);
  return [
    {
      kind: "assistant",
      key: "assistant",
      label: tr("Assistant"),
      run: noop,
      ...briefing(day(14), "Robin", [{ text: "Call the plumber", due: "17:00" }, { text: "Bring the bins in" }]),
    },
    ...(halfway.length
      ? [{
          kind: "media" as const,
          key: "continue",
          name: tr("Continue watching"),
          label: tr("Continue watching"),
          heading: "",
          items: halfway,
          small: everything.map(itemOf),
          tabs: tabs.length ? { names: tabs.map((t) => ({ all: tr("All [titles]"), movies: tr("Movies"), shows: tr("Shows"), youtube: "YouTube" })[t]), at, pick: (i: number) => tabs[i] && pickTab(tabs[i]) } : undefined,
          style: styles.continue ?? { layout: everything.length > 1 ? "stills" : "poster" },
          wide: true,
          episodes: true,
          run: (i: number) => void (halfway[i] && play(halfway[i].title)),
          own: (i: number) => (halfway[i] ? { name: halfway[i].title, row: "continue/continue", lines: () => [{ id: "leave", label: `⊘ ${tr("Remove from Continue watching")}`, run: () => leave(halfway[i].title) }] } : null),
        }]
      : []),
    { kind: "weather", key: "weather", label: tr("Weather"), run: noop, weather: WEATHER },
    { kind: "calendar", key: "calendar", label: tr("Calendar"), run: noop, date: new Date(2026, 10, 20) },
    card("cinema", "movie", tr("Cinema"), "films", cinema, 2),
    card("shows", "series", tr("Shows"), "shows", shows, 3),
    card("anime", "anime", tr("Anime"), "titles", media(art, 4, 8, 0, () => "12 episodes", "today's trending anime"), 0),
    ...(youtube ? [youtube] : []),
    // A Nuvio collection (launcher collections.ts): folded, its folders' covers; opened, the folders and then a row of
    // titles per folder, with "Open collection" on the end bar.
    {
      kind: "media",
      key: "nuvio:example",
      name: "Weekend marathons",
      label: "Weekend marathons",
      items: ["Space operas", "Slow burns", "Heists", "Road trips", "Rainy Sundays"].map((title, k) => ({ poster: art.posters[k % art.posters.length], title, named: true })),
      style: styles["nuvio:example"] ?? { layout: "grid" },
      heading: tr("Folders"),
      run: noop,
      seeAll: noop,
      allLabel: tr("Open collection"),
      endLine: collectionLine({ title: "Weekend marathons", folders: ["a", "b", "c", "d", "e"].map((id) => ({ id, title: id, kind: "movie" as const })) }),
      more: ["Space operas", "Slow burns", "Heists"].map((label, r) => ({ label, items: media(art, r * 2, 10, 0, () => "2021"), run: noop })),
    },
    { key: "home", label: tr("Home [lights]"), run: noop, kind: "home", title: lightsOnLabel(lightCount(LIGHT_DEVICES)), sub: tr("{n} lux in the room", { n: 120 }), actions: mainMoods().map((m) => ({ icon: m.icon, label: m.label })) },
    {
      key: "reminders",
      label: tr("Reminders"),
      run: noop,
      kind: "list",
      items: [
        // As the home draws them (launcher app.tsx): the second was asked for in English and is due tomorrow.
        { title: "Call the plumber", sub: `⏰ ${dueLabel({ due: "17:00", dueAt: day(17).getTime() }, day(14))}`, color: "#3ccf6e" },
        { title: "Bring the bins in before the wind gets up", sub: `⏰ ${dueLabel({ due: "tomorrow at 8", dueAt: day(32).getTime() }, day(14))}`, color: "#3ccf6e" },
        { title: "Water the plants", meta: "✓", color: "#6d6c68", done: true },
      ],
      add: `+ ${tr("Add reminder")}`,
    },
  ];
}

export function catalogRows(art: Art): HomeRow[] {
  const row = (id: string, name: string, from: number, n: number, extra: Partial<Title> = {}): HomeRow => ({
    id,
    title: name,
    items: Array.from({ length: n }, (_, k) => ({ ...title(art, from + k), ...extra })),
  });
  const cont = row("continue", "Continue watching", 0, 4);
  // The first has a logo (the catalog home hero shows it once focus rests); the others show their names.
  cont.items = cont.items.map((t, k) => ({ ...t, progressPct: 20 + k * 18, badge: k === 1 ? "Next · S01E03" : undefined, ...(k === 0 ? { logo: art.logos[0] } : {}) }));
  const fresh = row("new", "New releases", 2, 10);
  fresh.items = fresh.items.map((t, k) => (k % 3 === 1 ? { ...t, watched: true } : t));
  return [cont, row("popular", "Popular", 4, 12), fresh, row("mylist", "My list", 6, 6)];
}

/**
 * The search screen's finder (launcher/src/search.tsx): the invented titles, in films, shows and anime, matched by
 * word start after a short wait, as a server would answer. Honours the abort, as the real one does.
 */
/** A search with no catalog answering, as on a TV without internet: each request fails after a short wait. */
export const searchOffline = (_q: string, signal: AbortSignal): Promise<SearchResult[]> =>
  new Promise((_, reject) => {
    const t = setTimeout(() => reject(new Error("The catalogs are not answering")), 400);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("aborted", "AbortError"));
    });
  });

export function searchFixture(art: Art): (q: string, signal: AbortSignal) => Promise<SearchResult[]> {
  const kinds = ["movie", "series", "anime"] as const;
  const all: SearchResult[] = Array.from({ length: 36 }, (_, i) => ({
    type: kinds[i % 3],
    title: {
      id: `dz:s${i}`,
      name: i < TITLES.length ? TITLES[i] : `${TITLES[i % TITLES.length]} ${["II", "Returns", "Stories"][Math.floor(i / TITLES.length) - 1]}`,
      year: String(1996 + ((i * 5) % 29)),
      rating: (6 + ((i * 7) % 35) / 10).toFixed(1),
      poster: art.posters[i % art.posters.length],
    },
  }));
  return (q, signal) =>
    new Promise((resolve, reject) => {
      const words = q.toLowerCase().split(" ").filter(Boolean);
      const t = setTimeout(
        () => resolve(all.filter((r) => words.every((w) => r.title.name.toLowerCase().split(" ").some((n) => n.startsWith(w))))),
        180 + Math.random() * 220,
      );
      signal.addEventListener("abort", () => {
        clearTimeout(t);
        reject(new DOMException("aborted", "AbortError"));
      });
    });
}

/** Recent searches for the empty search screen. */
export const RECENT_SEARCHES = ["northern lights", "night ferry", "copper"];

// The lights panel (launcher/src/lights.tsx): a made-up home of four rooms, a few devices in none, and enough routines
// to scroll. Ids are invented; nothing here reaches SmartThings.
const HOME = "loc-home";
export const LIGHT_ROOMS: StRoom[] = [
  { id: "room-living", name: "Living room", locationId: HOME },
  { id: "room-kitchen", name: "Kitchen", locationId: HOME },
  { id: "room-bed", name: "Bedroom", locationId: HOME },
  { id: "room-study", name: "Study", locationId: HOME },
  { id: "room-hall", name: "Hallway", locationId: HOME },
];

const lamp = (id: string, name: string, roomId: string | undefined, on: boolean, extra: Partial<StDevice> = {}): StDevice => ({
  id,
  name,
  kind: "light",
  local: false,
  dimmable: false,
  on,
  locationId: HOME,
  ...(roomId ? { roomId } : {}),
  ...extra,
});

export const LIGHT_DEVICES: StDevice[] = [
  lamp("d-couch", "Couch light", "room-living", true, { dimmable: true, level: 40, local: true }),
  lamp("d-side-l", "Side light left", "room-living", true, { dimmable: true, level: 65, colour: true, local: true }),
  lamp("d-side-r", "Side light right", "room-living", false, { colour: true, local: true }),
  lamp("d-reading", "Reading lamp", "room-living", false),
  { ...lamp("d-amp", "Sound system", "room-living", true), kind: "audio" },
  lamp("d-ceiling", "Ceiling", "room-kitchen", false, { dimmable: true }),
  lamp("d-counter", "Counter strip", "room-kitchen", true, { dimmable: true, level: 100 }),
  lamp("d-bedside-1", "Bedside one", "room-bed", false, { dimmable: true }),
  lamp("d-bedside-2", "Bedside two", "room-bed", false, { dimmable: true }),
  lamp("d-desk", "Desk lamp", "room-study", true),
  lamp("d-porch", "Porch", undefined, false),
  lamp("d-garden", "Garden string lights", undefined, true),
  { ...lamp("d-tv", "Television", "room-living", true), kind: "tv" },
];

export const LIGHT_SCENES: StScene[] = [
  { id: "scene-film", name: "Film night", locationId: HOME, lastRun: Date.now() - 26 * 3600_000 },
  { id: "scene-after", name: "After the film: hallway and kitchen", locationId: HOME },
  { id: "scene-wake", name: "Good morning", locationId: HOME, lastRun: Date.now() - 9 * 3600_000 },
  { id: "scene-dinner", name: "Dinner", locationId: HOME },
  { id: "scene-read", name: "Reading corner", locationId: HOME },
  { id: "scene-off", name: "Everything off", locationId: HOME, lastRun: Date.now() - 40 * 60_000 },
  { id: "scene-fail", name: "Away (fails here)", locationId: HOME },
];

/** SmartThings as the Mood panel and Settings call it, answering after a short wait; "Away" is refused, to show the failure. */
export const LIGHTS_API: Pick<SmartThings, "runScene" | "command" | "roomsIn"> = {
  runScene: (id) => new Promise((ok, no) => setTimeout(() => (id === "scene-fail" ? no(new Error("refused")) : ok({ status: "success" })), 900)),
  command: () => new Promise((ok) => setTimeout(() => ok({ results: [] }), 300)),
  roomsIn: () => new Promise((ok) => setTimeout(() => ok(LIGHT_ROOMS), 400)),
};

/** Settings › Automation on the fixture home: switches land after a short wait and stay for the page's life. */
export function smartThingsFixture(devices: StDevice[], onChange: () => void): SmartThingsSetup {
  return {
    devices,
    scenes: LIGHT_SCENES,
    rooms: LIGHT_ROOMS,
    command: (id, c) => LIGHTS_API.command(id, c).then(() => {
      const d = devices.find((x) => x.id === id);
      if (d) d.on = !d.on;
      onChange();
    }),
    onChange,
  };
}

/** The TV's apps as Settings › Home screen lists them (made-up ids; the TV's own settings are left out, as Secretary does). */
export const SETTINGS_APPS: HostApp[] = [
  { id: "AAAAAAAAAA.browser", name: "Browser" },
  { id: "BBBBBBBBBB.gallery", name: "Gallery" },
  { id: "CCCCCCCCCC.music", name: "Music" },
  { id: "DDDDDDDDDD.photos", name: "Photos" },
  { id: "EEEEEEEEEE.radio", name: "Radio" },
  { id: "FFFFFFFFFF.guide", name: "User Guide" },
  { id: "111299001912", name: "YouTube", note: "Has its own card on the home screen too" },
];

/** Settings as a viewer left them: spoiler protection on Bands, home notifications off, the guide and YouTube hidden. */
export const SETTINGS_FIXTURE: DashboardSettings = {
  ...DEFAULT_SETTINGS,
  playback: { ...DEFAULT_SETTINGS.playback, spoilerProtection: "blur" },
  home: { ...DEFAULT_SETTINGS.home, homeAlerts: false, hiddenApps: ["FFFFFFFFFF.guide", "111299001912"] },
};

/** The TV's apps for the shelf (made-up names and ids): every third with a wide banner, as Android TV gives, the others an icon or only a name. */
const SHELF_APPS = ["Harbour TV", "Kite Player", "Meadow", "Nightowl", "Orchard Radio", "Pebble Games", "Quarry", "Rooftop", "Signal Box", "Tidepool", "Umbrella", "Vantage", "Windmill", "Yonder", "Zephyr", "Almanac", "Beacon", "Cinder"];
const INPUTS: readonly TvInput[] = [{ id: "hdmi1", label: "HDMI 1" }];
const HIDDEN_APPS = ["app:16", "app:17"];
const shelfApps = (art: Art) =>
  SHELF_APPS.map((name, i) => ({
    id: `app:${i}`,
    name,
    ...(i % 3 === 0 ? { banner: art.stills[i % art.stills.length] } : {}),
    ...(i % 3 === 1 ? { iconPath: art.icons[i % art.icons.length] } : {}),
  }));

/** The app shelf under the home cards, and what All apps lists (launcher shelf.ts). */
export const shelfFixture = (art: Art): ShelfItem[] => shelfItems(shelfApps(art), [], HIDDEN_APPS, INPUTS, appIcon);
export const allAppsFixture = (art: Art): ShelfItem[] => allApps(shelfApps(art), [], HIDDEN_APPS, [{ id: "settings", name: tr("TV settings") }], appIcon);

/** A profile with many collections: 22 cards, as the one the home was measured on (docs/performance.md, "Secretary as the home"). */
export function longRow(art: Art, styles: Record<string, CardStyle> = {}, turn = 0, acts: HomeActs = {}): RowColumn[] {
  const row = nestColumns(art, styles, turn, acts);
  const one = row.find((c) => c.key === "nuvio:example");
  if (one?.kind !== "media") return row;
  const more = Array.from({ length: 22 - row.length }, (_, k): RowColumn => {
    const name = ["Studio picks", "Short films", "Classics", "Award winners", "Documentaries", "Family night", "Festival", "Shorts", "Travel", "Music on film", "Late night", "Sunday matinee"][k % 12];
    const key = `nuvio:more${k}`;
    return { ...one, key, name, label: name, style: styles[key] ?? { layout: k % 2 ? "grid" : "stills" }, items: one.items.map((it, i) => ({ ...it, poster: art.posters[(i + k) % art.posters.length], still: art.stills[(i + k) % art.stills.length] })) };
  });
  const at = row.indexOf(one) + 1;
  // Last, as on the TV: what was taken off the home row, more than the card shows at once.
  const gone = ["Weather", "Recent", "Anime", "Home [lights]", "Reminders"].map((title) => ({ title: tr(title), sub: tr("Put it back") }));
  return [...row.slice(0, at), ...more.slice(1), ...row.slice(at), { key: "add", label: tr("Add to home"), run: noop, kind: "list", items: gone }];
}

/** A child's home: the weather, Cinema, Shows and the children's collection, and nothing else (catalog-kit lib/home/choice.ts kidsCard). */
export function childRow(art: Art, styles: Record<string, CardStyle> = {}, turn = 0, acts: HomeActs = {}): RowColumn[] {
  return nestColumns(art, styles, turn, { ...acts, apart: true })
    .filter((c) => ["weather", "cinema", "shows", "nuvio:example"].includes(c.key))
    .map((c) => (c.kind === "media" ? { ...c, recommend: undefined, recs: undefined, ...(c.key === "nuvio:example" ? { name: "Cartoons", label: "Cartoons" } : {}) } : c));
}

/** A made-up saga for the timeline: nine steps, none watched yet. */
export const sagaFixture = (art: Art): SagaDef => ({
  id: "dz-saga",
  title: "The Harbour Cycle",
  subtitle: "Nine stories of one coast, in the order they happened",
  kicker: "Saga",
  type: "movie",
  steps: TITLES.slice(0, 9).map((name, i) => ({
    id: `dz:saga${i}`,
    name,
    year: String(2003 + ((i * 5) % 17)),
    rating: "7.8",
    runtimeMin: 96 + i * 7,
    catalogType: "movie" as const,
    chronologicalRank: i + 1,
    releaseRank: ((i * 4) % 9) + 1,
    eraLabel: `Year ${1890 + i * 12}`,
    curatorNote: "Drawn by the design workbench: a line or two on why this one sits here, long enough to run onto a second line of the panel and stop there.",
    poster: art.posters[i],
    background: art.backgrounds[i % art.backgrounds.length],
  })),
});

type FolderProps = Parameters<typeof NuvioFolder>[0];
/** A collection's folder of three lists, answered by `folderAnswer` (documentation-only addresses). */
export const FOLDER_FIXTURE: Pick<FolderProps, "collection" | "folder" | "sources"> = (() => {
  const lists = ["Space operas", "Slow burns", "Heists"];
  const source = (title: string, i: number) => ({ provider: "addon" as const, addonId: "example.lists", type: "movie", catalogId: `list${i}`, title });
  const folder: FolderProps["folder"] = { id: "f1", title: "Weekend marathons", tileShape: "POSTER", hideTitle: false, catalogSources: lists.map(source) };
  const catalog = (title: string, i: number) => ({ type: "movie", id: `list${i}`, name: title, extra: [{ name: "skip" }] });
  const addon = {
    url: "https://lists.example.com/manifest.json", name: "Example Lists", enabled: true, sort_order: 0, fetchedAt: 0,
    manifest: { id: "example.lists", name: "Example Lists", version: "1.0.0", description: "", resources: ["catalog"], types: ["movie"], catalogs: lists.map(catalog) },
  };
  return {
    collection: { id: "c1", title: "Example collection", pinToTop: false, viewMode: "ROWS", showAllTab: true, folders: [folder] },
    folder,
    sources: lists.map((title, i) => ({ key: `k${i}`, title, kind: "movie" as const, source: source(title, i), addon, catalog: catalog(title, i) })),
  };
})();
export const folderAnswer = (art: Art, url: string) => {
  const from = Number(url.match(/list(\d)/)?.[1] ?? 0) * 3;
  return { metas: /skip=[1-9]/.test(url) ? [] : TITLES.map((_, k) => { const i = (from + k) % TITLES.length; return { id: `kitsu:${900000 + from * 100 + i}`, type: "movie", name: TITLES[i], releaseInfo: String(1990 + k * 3), imdbRating: "7.4", poster: art.posters[i], background: art.backgrounds[i % art.backgrounds.length] }; }) };
};

/** The player's options, as PlayerView builds them: a page of pages, a list with one in use, values that cycle. */
const PLAYER_PAGES: Record<string, MenuPage> = {
  top: { id: "top", title: "Options", rows: [
    { id: "audio", label: "Audio", value: "English", go: "audio" },
    { id: "subs", label: "Subtitles", value: "Off [subtitles]", go: "subs" },
    { id: "picture", label: "Picture", value: "Fit", cycles: true },
    { id: "night", label: "Brightness", value: "", cycles: true, presses: true },
    { id: "room", label: "Room", go: "room" },
    { id: "info", label: "Info", go: "info" },
  ] },
  room: { id: "room", title: "Room", rows: ["Lights off", "Lights soft", "Movie scene", "Back to normal"].map((label, i) => ({ id: `r${i}`, label })) },
  audio: { id: "audio", title: "Audio", rows: [
    { id: "a0", label: "English", value: "Dolby Digital 5.1", checked: true },
    { id: "a1", label: "French", value: "AAC 2.0" },
    { id: "a2", label: "English, with the director's comments over the whole film", value: "AAC 2.0" },
  ] },
  subs: { id: "subs", title: "Subtitles", rows: ["Off [subtitles]", "English", "French", "Spanish", "German", "Italian", "Dutch", "Danish", "Norwegian", "Swedish"].map((label, i) => ({ id: `s${i}`, label, checked: i === 0 })) },
  info: { id: "info", title: "Info", rows: [], empty: "Nothing here" },
};
export const playerPage = (id: string): MenuPage | undefined => {
  const page = PLAYER_PAGES[id];
  return page && { ...page, title: tr(page.title), empty: page.empty && tr(page.empty), rows: page.rows.map((r) => ({ ...r, label: tr(r.label), value: r.value && tr(r.value) })) };
};
