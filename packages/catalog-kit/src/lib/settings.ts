import { androidInfo, askAndroid, type BootAnimationMode, isAndroid, maybeAndroid, postAndroid, readJson, tr, writeJson } from "@secretary/tv-kit";
import { applyFont, applyType, isDisplayFont, isTextSize, isTypeStyle } from "@secretary/tv-kit/src/glass/type.ts";
import { type AccentName, ACCENTS, DISPLAY_FONTS, type DisplayFont, TEXT_SIZES, type TextSize, TYPE_STYLES, type TypeStyle } from "@secretary/tv-kit/src/glass/tokens.ts";
import { onOwner, readMine, storeFor, currentOwner, writeMine } from "./owner.ts";
import { START_AFTER, type StartAfter, startAfterLabel } from "./autoplay.ts";
import type { SheetOrder } from "../ui/sheet.ts";
import { patternLabel, SIZE_STEPS_GB, sizeLabel } from "./rules.ts";
import { cycleMode, DEFAULT_NIGHT, FOLLOWS, NIGHT_LEVELS, NIGHT_MODES, nightFromDim, nightOf, type NightSettings, WARMTHS } from "./night.ts";
import { DEFAULT_PICTURE, DV_CHOICES, HDR_CHOICES, pictureOf, type PictureSettings, QUALITIES, SOUND_CHOICES, VOICES } from "./picture.ts";
import { type Countdown, COUNTDOWNS, countdownLabel } from "./upnext.ts";
import { automaticLang, LANG_NAME, LANGUAGE_CHOICES, type LanguageChoice } from "./language.ts";
import {
  type Auto,
  CARD_SHAPE_LABELS,
  CARD_SHAPES,
  CARD_SIZE_LABELS,
  CARD_SIZES,
  type CardShape,
  type CardSize,
  FOLDER_VIEW_LABELS,
  FOLDER_VIEWS,
  type FolderView,
  TAB_STYLE_LABELS,
  TAB_STYLES,
  type TabStyle,
} from "./collectionlayout.ts";

// The Hub has Search and Settings; the dashboard is Secretary Nest (docs/launcher.md).
export type OverlayTab = "search" | "settings";
export type ClockFormat = "24h" | "12h";
/** The accent (tv-kit glass tokens.ts ACCENTS): the secretary bird's plumage. */
export type AccentTheme = AccentName;
/**
 * Spoiler protection on a show's page, for episodes not yet watched (lib/titlepage.ts `isSpoiler`). `blur` (shown as
 * "Bands", the id kept for saved settings): their stills are flat bands of their own colours and their synopses flat
 * bars (lib/spoilerbands.ts); `hide`: only their number and title show. The titles always stay readable.
 */
export type SpoilerMode = "off" | "blur" | "hide";
export const SPOILER_MODES: readonly SpoilerMode[] = ["off", "blur", "hide"];
export const SPOILER_LABELS: Record<SpoilerMode, string> = { off: "Off", blur: "Bands", hide: "Hide" };

/** A stored spoiler setting: the old switch (on) is Bands; anything unknown is Off. */
export function spoilerModeOf(v: unknown): SpoilerMode {
  if (v === true) return "blur";
  return SPOILER_MODES.includes(v as SpoilerMode) ? (v as SpoilerMode) : "off";
}

/**
 * Settings' categories, as its tabs show them (ui/HubOverlay.tsx). Secretary adds lines of its own to some of them
 * (host.ts HostSettingsPart): Automation and Accounts hold nothing else.
 */
export const SETTING_TABS = ["Playback", "Picture and sound", "Sources", "Home screen", "Appearance", "Automation", "Accounts", "System"] as const;
export type SettingTab = (typeof SETTING_TABS)[number];

/** One line under each tab's name, saying what is in it. */
export const SETTING_TAB_BLURB: Record<SettingTab, string> = {
  Playback: "How titles start, play and end, your languages, spoilers and YouTube.",
  "Picture and sound": "What this TV can show and play, and which sources go first for it. The same for every profile.",
  Sources: "How a source is picked, then the repositories, debrid keys and addons streams come from.",
  "Home screen": "Secretary's features, the Home button and the TV's apps. A new app shows until you hide it.",
  Appearance: "The language, colours, fonts, the clock, how collections look and night mode.",
  Automation: "What the lights and the sound system do, with a film and without.",
  Accounts: "Watch trackers, YouTube and your phones.",
  System: "New versions, what this TV can do, and restoring the defaults.",
};

/** Where the TV's apps are on the home screen. */
export type AppsPlace = "card" | "shelf";
const APPS_PLACES: readonly AppsPlace[] = ["card", "shelf"];
const APPS_PLACE_LABEL: Record<AppsPlace, string> = { card: "One card", shelf: "Below the cards" };

export const NIGHT_MODE_LABEL: Record<NightSettings["mode"], string> = { off: "Off", on: "On", auto: "Automatic" };
const FOLLOWS_LABEL: Record<NightSettings["follows"], string> = { hours: "The hours", room: "The room's light" };
const WARMTH_LABEL: Record<NightSettings["warm"], string> = { off: "Off", light: "Light [tint]", strong: "Strong [tint]" };
/** An hour as the clock shows it. */
export const hourLabel = (h: number, format: ClockFormat): string => (format === "12h" ? `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}` : `${String(h).padStart(2, "0")}:00`);
/** The next hour of the day either way, never the other end of the night: from 22:00 to 22:00 would be no night at all. */
const stepHour = (h: number, dir: 1 | -1, other: number): number => {
  const next = (h + dir + 24) % 24;
  return next === other ? (next + dir + 24) % 24 : next;
};
/** A change to when it is on starts from the setting itself, not from what was last switched by hand. */
const night = (s: DashboardSettings, patch: Partial<NightSettings>): DashboardSettings => ({ ...s, night: { ...s.night, ...patch } });

export interface DashboardSettings {
  general: {
    bootAnimation: BootAnimationMode;
    clockFormat: ClockFormat;
    /** What Secretary's own texts are in (lib/language.ts). In Settings › Appearance. */
    language: LanguageChoice;
    accentTheme: AccentTheme;
    /** The type style and text size (tv-kit glass tokens.ts TYPE_STYLES, TEXT_SIZES), in Settings › Appearance. */
    typeStyle: TypeStyle;
    textSize: TextSize;
    /** The display face (tv-kit glass tokens.ts DISPLAY_FONTS), in Settings › Appearance › Font. */
    displayFont: DisplayFont;
    /**
     * Reduce motion: no push-in on a focused home card and no transition when a card opens (Secretary's home). On the
     * page as `data-sg-motion="reduced"` (applyLook). In Settings › Appearance.
     */
    reduceMotion: boolean;
  };
  domotics: {
    cinemaAutoDim: boolean;
    /** The background takes the mood of the focused poster (its dominant colour). */
    moodBackground: boolean;
  };
  /** Settings › Picture and sound (lib/picture.ts): the TV's, like `domotics`, not the profile's. */
  picture: PictureSettings;
  /** Settings › Appearance › Night (lib/night.ts): the TV's too. */
  night: NightSettings;
  /** How Nuvio collections look (lib/collectionlayout.ts); a row or a folder can carry its own choice on top. */
  collections: {
    cardShape: Auto<CardShape>;
    cardSize: Auto<CardSize>;
    folderView: Auto<FolderView>;
    tabStyle: Auto<TabStyle>;
  };
  playback: {
    /** OK on a title in progress (Nest's Continue watching) plays it at once, or opens its page first. */
    resumeAtOnce: boolean;
    /** How long Play waits for slower providers before starting the best source found (lib/autoplay.ts). */
    startAfter: StartAfter;
    /** Sources outside these sizes, in GB, are tried after the others (lib/rules.ts); null is no limit. */
    maxSizeGb: number | null;
    minSizeGb: number | null;
    /** Patterns typed on the TV (lib/rules.ts): only sources matching `require` autoplay; `prefer` goes first. */
    require: string;
    prefer: string;
    /** Start a title, and the next episode, with the same kind of source as last time (lib/sourcepref.ts). */
    rememberSource: boolean;
    /** The sources sheet grouped by quality, or in the providers' own order (ui/sheet.ts). */
    sheetOrder: SheetOrder;
    /** How long the Up next card counts down before the next episode starts (lib/upnext.ts). */
    upNextCountdown: Countdown;
    /** Skip intros and recaps without asking (lib/skip.ts). */
    autoSkip: boolean;
    /** Paused for 4 s, the screen says what is playing (lib/pausepanel.ts). */
    pausePanel: boolean;
    /**
     * Audio languages, most wanted first (ISO 639-1), sent as LANG_PREF. Empty is Automatic: the TV's language ranks
     * the sources, and providers keep what their repository's worker guessed for them, as before this setting.
     */
    audioLangs: string[];
    /** Subtitle languages for a source in another language (VOSTFR-style); empty is the audio languages. */
    subLangs: string[];
    /** Spoiler protection on a show's page (`SpoilerMode`): Off by default. Saved as a boolean before 2026-11-25 (on: Blur). */
    spoilerProtection: SpoilerMode;
  };
  /**
   * Secretary's own home screen (launcher/src/features.ts): where the TV's apps are and which are left out, and the features a viewer can
   * switch off. Each is on by default, as before these switches.
   */
  home: {
    /** The TV's apps on the home: one card among the others, or a shelf under them (launcher/src/shelf.ts). */
    appsAs: AppsPlace;
    /** Apps taken off that card or shelf, by id. Only hidden ids are kept, so an app installed later shows. */
    hiddenApps: string[];
    /** The Reminders card, the bell's count, and reminders in the assistant's greeting. */
    reminders: boolean;
    /** A notice when something at home changes (SmartThings), also kept in the Recent card. */
    homeAlerts: boolean;
    /** The answer to a voice question is read aloud. Was `nest.speak` ("0" off) before this setting. */
    spokenReplies: boolean;
    /** The microphone opens as soon as focus reaches the assistant; off, OK or the mic key starts it. */
    listenOnFocus: boolean;
    /** On a Samsung TV: Secretary comes back after an app it opened (launcher/src/home-return.ts). */
    returnHome: boolean;
    /** On Android: what was left halfway in other apps is in Continue watching (launcher/src/other-apps.ts). */
    otherApps: boolean;
  };
}

/** The languages Settings cycles through; a code outside it (another TV language) is kept as it is. */
export const LANGUAGES: readonly string[] = ["en", "fr", "es", "de", "it", "pt", "ja", "ko", "hi", "ru", "zh", "ar", "nl", "pl", "tr"];

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  fr: "French",
  es: "Spanish",
  de: "German",
  it: "Italian",
  pt: "Portuguese",
  ja: "Japanese",
  ko: "Korean",
  hi: "Hindi",
  ru: "Russian",
  zh: "Chinese",
  ar: "Arabic",
  nl: "Dutch",
  pl: "Polish",
  tr: "Turkish",
};

export const languageLabel = (code: string | undefined) => (code ? (LANGUAGE_NAMES[code] ?? code.toUpperCase()) : "None");

/** The TV's language ("fr-FR" → "fr"), English when it does not say. */
export function systemLang(): string {
  const tag = typeof navigator !== "undefined" ? navigator.language : "";
  const code = /^([a-z]{2,3})(?![a-z])/i.exec(tag ?? "")?.[1]?.toLowerCase();
  return code ?? "en";
}

type LangSettings = Pick<DashboardSettings["playback"], "audioLangs" | "subLangs">;

/** The audio languages the sources are ranked by: the chosen ones, else the TV's. */
export const audioLangsOf = (p: Pick<LangSettings, "audioLangs">) => (p.audioLangs.length ? p.audioLangs : [systemLang()]);

/** The subtitle languages the sources are ranked by: the chosen ones, else the audio ones (FansubGroup-style anime). */
export const subLangsOf = (p: LangSettings) => (p.subLangs.length ? p.subLangs : audioLangsOf(p));

/**
 * The LANG_PREF providers read (packages/plugins sandbox.ts): "fr,en;subs=fr", or "fr" without subtitles. Nothing
 * while both are Automatic, so a provider keeps the worker's guess: the live providers return no French release under
 * "en", where the worker's "bilingual" did.
 */
export function langPref(p: LangSettings): string | undefined {
  if (!p.audioLangs.length && !p.subLangs.length) return undefined;
  const audio = audioLangsOf(p).join(",");
  return p.subLangs.length ? `${audio};subs=${p.subLangs.join(",")}` : audio;
}

const langList = (v: unknown, fallback: string[]) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[a-z]{2,3}$/.test(x)) : fallback;

export const DEFAULT_SETTINGS: DashboardSettings = {
  general: {
    bootAnimation: "standard",
    clockFormat: "24h",
    language: "auto",
    accentTheme: "ember",
    typeStyle: "studio",
    textSize: "normal",
    displayFont: "grotesk",
    reduceMotion: false,
  },
  domotics: {
    cinemaAutoDim: false,
    moodBackground: true,
  },
  picture: DEFAULT_PICTURE,
  night: DEFAULT_NIGHT,
  collections: { cardShape: "auto", cardSize: "auto", folderView: "auto", tabStyle: "auto" },
  playback: {
    resumeAtOnce: true,
    startAfter: "5",
    maxSizeGb: null,
    minSizeGb: null,
    require: "",
    prefer: "",
    rememberSource: true,
    sheetOrder: "grouped",
    upNextCountdown: "5",
    autoSkip: false,
    pausePanel: true,
    audioLangs: [],
    subLangs: [],
    spoilerProtection: "off",
  },
  home: {
    appsAs: "card",
    hiddenApps: [],
    reminders: true,
    homeAlerts: true,
    spokenReplies: true,
    listenOnFocus: true,
    returnHome: true,
    otherApps: true,
  },
};

export const ACCENT_THEMES: Record<AccentTheme, { label: string; hex: string; ink: string }> = ACCENTS;

/** The accents before the plumage set (Nov 2026), each to its nearest: Rose had none, so it takes the default. */
const OLD_ACCENTS: Record<string, AccentTheme> = { raptor: "ember", rose: "ember", blue: "slate", gold: "ochre" };

/** A stored accent: one of ours, an old one mapped to the new set, anything else the default. */
export function accentThemeOf(v: unknown): AccentTheme {
  if (typeof v === "string" && v in ACCENTS) return v as AccentTheme;
  return (typeof v === "string" && OLD_ACCENTS[v]) || DEFAULT_SETTINGS.general.accentTheme;
}

/**
 * The one accent (tv-kit glass tokens.ts ACCENT): every focus fill, badge, kicker, progress bar and tab takes this
 * colour, and `--tinta` is the ink on it. Secretary calls it at start and whenever the setting changes.
 */
export function applyThemeToDocument(theme: AccentTheme): void {
  if (typeof document === "undefined") return;
  const spec = ACCENT_THEMES[theme] ?? ACCENT_THEMES.ember;
  const root = document.documentElement;
  root.style.setProperty("--accent", spec.hex);
  root.style.setProperty("--tinta", spec.ink);
}

/** The page's look from the settings: the accent, the type style, the text size, the display face and motion. */
export function applyLook(
  general: Pick<DashboardSettings["general"], "accentTheme" | "typeStyle" | "textSize"> & { displayFont?: DisplayFont; reduceMotion?: boolean },
): void {
  applyThemeToDocument(general.accentTheme);
  applyType(general.typeStyle, general.textSize);
  applyFont(general.displayFont);
  applyMotion(general.reduceMotion === true);
}

/** Reduce motion on the page: `data-sg-motion="reduced"` on `<html>`, which the screens' CSS reads. */
export function applyMotion(reduced: boolean): void {
  if (typeof document === "undefined") return;
  if (reduced) document.documentElement.setAttribute("data-sg-motion", "reduced");
  else document.documentElement.removeAttribute("data-sg-motion");
}

const SETTINGS_KEY = "sectv:settings:v1";
/** The lights, the background, the picture, the sound and night mode belong to the room: the same for every profile. */
const DEVICE_SETTINGS_KEY = "sectv:settings:device:v1";
const mine = storeFor(currentOwner);
/** Spoken replies before they were a setting: "0" was off. Still written, so an older build reads the same choice. */
export const LEGACY_SPEAK_KEY = "nest.speak";
const RECENT_SEARCHES_KEY = "sectv:recent-searches:v1";
const MAX_RECENT_SEARCHES = 8;

const DEFAULT_RECENT_SEARCHES = ["Dune", "Severance", "The Matrix", "Attack on Titan"];

export function loadRecentSearches(): string[] {
  const list = readMine<string[]>(RECENT_SEARCHES_KEY);
  if (!Array.isArray(list)) return [...DEFAULT_RECENT_SEARCHES];
  return list.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, MAX_RECENT_SEARCHES);
}

export function saveRecentSearch(query: string): string[] {
  const clean = query.trim();
  if (clean.length < 2) return loadRecentSearches();
  const existing = loadRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...existing].slice(0, MAX_RECENT_SEARCHES);
  writeMine(RECENT_SEARCHES_KEY, next);
  return next;
}

export function clearRecentSearches(): string[] {
  writeMine(RECENT_SEARCHES_KEY, []);
  return [];
}

/** Secretary's preferences kept under their own keys before they were settings (read when the settings lack them). */
export interface LegacyPrefs {
  /** `nest.speak`: "0" muted the spoken replies. */
  speak?: string | null;
}

const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const idList = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0))] : []);

/**
 * Settings saved by older builds keep their extra keys on disk; only the known ones are read. A section an older build
 * never saved (`home`) takes its defaults, except what `legacy` still holds from before it was a setting.
 */
export function mergeSettings(partial?: Partial<DashboardSettings> | null, legacy: LegacyPrefs = {}): DashboardSettings {
  const legacySpeak = legacy.speak === "0" ? false : DEFAULT_SETTINGS.home.spokenReplies;
  if (!partial || typeof partial !== "object") {
    const fresh = structuredClone(DEFAULT_SETTINGS);
    fresh.home.spokenReplies = legacySpeak;
    return fresh;
  }
  const g = partial.general ?? ({} as Partial<DashboardSettings["general"]>);
  const d = partial.domotics ?? ({} as Partial<DashboardSettings["domotics"]>);
  const p = partial.playback ?? ({} as Partial<DashboardSettings["playback"]>);
  const c = partial.collections ?? ({} as Partial<DashboardSettings["collections"]>);
  const h = (partial.home && typeof partial.home === "object" ? partial.home : {}) as Partial<DashboardSettings["home"]>;
  const pick = <T extends string>(list: readonly T[], v: unknown): Auto<T> => (list.includes(v as T) ? (v as T) : "auto");
  return {
    general: {
      bootAnimation: g.bootAnimation ?? DEFAULT_SETTINGS.general.bootAnimation,
      clockFormat: g.clockFormat ?? DEFAULT_SETTINGS.general.clockFormat,
      language: LANGUAGE_CHOICES.includes(g.language as LanguageChoice) ? (g.language as LanguageChoice) : DEFAULT_SETTINGS.general.language,
      accentTheme: accentThemeOf(g.accentTheme),
      typeStyle: isTypeStyle(g.typeStyle) ? g.typeStyle : DEFAULT_SETTINGS.general.typeStyle,
      textSize: isTextSize(g.textSize) ? g.textSize : DEFAULT_SETTINGS.general.textSize,
      displayFont: isDisplayFont(g.displayFont) ? g.displayFont : DEFAULT_SETTINGS.general.displayFont,
      reduceMotion: typeof g.reduceMotion === "boolean" ? g.reduceMotion : DEFAULT_SETTINGS.general.reduceMotion,
    },
    domotics: {
      cinemaAutoDim: d.cinemaAutoDim ?? DEFAULT_SETTINGS.domotics.cinemaAutoDim,
      moodBackground: d.moodBackground ?? DEFAULT_SETTINGS.domotics.moodBackground,
    },
    picture: pictureOf(partial.picture),
    night: nightOf(partial.night),
    collections: {
      cardShape: pick(CARD_SHAPES, c.cardShape),
      cardSize: pick(CARD_SIZES, c.cardSize),
      folderView: pick(FOLDER_VIEWS, c.folderView),
      tabStyle: pick(TAB_STYLES, c.tabStyle),
    },
    playback: {
      resumeAtOnce: p.resumeAtOnce ?? DEFAULT_SETTINGS.playback.resumeAtOnce,
      startAfter: p.startAfter && START_AFTER.includes(p.startAfter) ? p.startAfter : DEFAULT_SETTINGS.playback.startAfter,
      maxSizeGb: SIZE_STEPS_GB.includes(p.maxSizeGb ?? null) ? (p.maxSizeGb ?? null) : null,
      minSizeGb: SIZE_STEPS_GB.includes(p.minSizeGb ?? null) ? (p.minSizeGb ?? null) : null,
      require: typeof p.require === "string" ? p.require : "",
      prefer: typeof p.prefer === "string" ? p.prefer : "",
      rememberSource: p.rememberSource ?? DEFAULT_SETTINGS.playback.rememberSource,
      sheetOrder: p.sheetOrder === "provider" ? "provider" : "grouped",
      upNextCountdown: p.upNextCountdown && COUNTDOWNS.includes(p.upNextCountdown) ? p.upNextCountdown : "5",
      autoSkip: p.autoSkip ?? false,
      pausePanel: p.pausePanel ?? true,
      audioLangs: langList(p.audioLangs, []),
      subLangs: langList(p.subLangs, []),
      spoilerProtection: spoilerModeOf(p.spoilerProtection),
    },
    home: {
      appsAs: APPS_PLACES.includes(h.appsAs as AppsPlace) ? (h.appsAs as AppsPlace) : DEFAULT_SETTINGS.home.appsAs,
      hiddenApps: idList(h.hiddenApps),
      reminders: bool(h.reminders, DEFAULT_SETTINGS.home.reminders),
      homeAlerts: bool(h.homeAlerts, DEFAULT_SETTINGS.home.homeAlerts),
      spokenReplies: bool(h.spokenReplies, legacySpeak),
      listenOnFocus: bool(h.listenOnFocus, DEFAULT_SETTINGS.home.listenOnFocus),
      returnHome: bool(h.returnHome, DEFAULT_SETTINGS.home.returnHome),
      otherApps: bool(h.otherApps, DEFAULT_SETTINGS.home.otherApps),
    },
  };
}

function readLegacy(): LegacyPrefs {
  try {
    return { speak: mine.getItem(LEGACY_SPEAK_KEY) };
  } catch {
    return {};
  }
}

export function loadSettings(): DashboardSettings {
  const own = readMine<Partial<DashboardSettings>>(SETTINGS_KEY);
  // `domotics` as it always was, with `picture` and `night` beside its fields: an older build reads what it knows of it.
  let device = readJson<DashboardSettings["domotics"] & { picture?: unknown; night?: unknown }>(DEVICE_SETTINGS_KEY);
  if (!device && own?.domotics) writeJson(DEVICE_SETTINGS_KEY, (device = own.domotics));
  const s = mergeSettings(own, readLegacy());
  // The Dim setting from before night mode was a profile's: the first one that is on becomes the TV's, there and then, or
  // the next profile to save anything would put it off again.
  const dim = device?.night ? null : nightFromDim((own?.general as { dim?: unknown } | undefined)?.dim);
  if (dim) writeJson(DEVICE_SETTINGS_KEY, (device = { ...(device ?? DEFAULT_SETTINGS.domotics), night: dim }));
  const night = nightOf(device?.night);
  return { ...s, domotics: mergeSettings({ domotics: device ?? undefined }).domotics, picture: pictureOf(device?.picture), night };
}

const listeners = new Set<(s: DashboardSettings) => void>();
// Another profile's settings take over the page at once.
onOwner(() => {
  const s = loadSettings();
  listeners.forEach((l) => l(s));
});

/** Calls `cb` with the settings after every save, from Settings or from Secretary's home (Blue mutes the replies). */
export function onSettings(cb: (s: DashboardSettings) => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

export function saveSettings(next: DashboardSettings): DashboardSettings {
  const merged = mergeSettings(next);
  writeMine(SETTINGS_KEY, merged);
  writeJson(DEVICE_SETTINGS_KEY, { ...merged.domotics, picture: merged.picture, night: merged.night });
  try {
    mine.setItem(LEGACY_SPEAK_KEY, merged.home.spokenReplies ? "1" : "0");
  } catch {
    // The setting above is what this build reads.
  }
  listeners.forEach((l) => l(merged));
  return merged;
}

/** Changes Secretary's own preferences (the `home` section) and saves. */
export const saveHome = (patch: Partial<DashboardSettings["home"]>) => {
  const s = loadSettings();
  return saveSettings({ ...s, home: { ...s.home, ...patch } });
};

/** Shows or hides one app on the home screen. */
export function toggleApp(s: DashboardSettings, id: string): DashboardSettings {
  const hidden = s.home.hiddenApps.includes(id) ? s.home.hiddenApps.filter((x) => x !== id) : [...s.home.hiddenApps, id];
  return { ...s, home: { ...s.home, hiddenApps: hidden } };
}

export interface SettingItemDef {
  id: string;
  /** A line of one kind of device only. */
  only?: "tizen" | "android";
  /** The tab it is under. */
  section: SettingTab;
  /** The heading it is under there, over the first line of each; lines of one group follow each other. */
  group?: string;
  label: string;
  description: string;
  getValue(s: DashboardSettings): string;
  /** The next value either way; `ok` when OK asked for it, which goes round where the arrows stop (a slider). */
  cycle(s: DashboardSettings, dir: 1 | -1, ok?: boolean): DashboardSettings;
  /** A slider: how far along it is, 0 to 1, drawn under the preview in place of its choices. */
  meter?(s: DashboardSettings): number;
  /** A switch: whether it is on, so its line lights up in the accent (Settings' list). */
  on?(s: DashboardSettings): boolean;
  /** A few fixed values: all of them and the one set, shown under the preview beside the list. */
  choices?(s: DashboardSettings): { items: readonly string[]; at: number };
  /** Its value and choices are drawn as they are: a language is found by its own name, whatever the page speaks. */
  ownWords?: true;
  /** A setting typed with the TV keyboard: OK opens it with the current text, Left clears it. */
  text?: { get(s: DashboardSettings): string; set(s: DashboardSettings, value: string): DashboardSettings };
}

/** The lines of a tab on this device. */
export const settingItems = (tab: string): SettingItemDef[] => SETTING_ITEMS.filter((it) => it.section === tab && (!it.only || (it.only === "android") === isAndroid()));

/** The languages to cycle through, with the current one in it when it is not one of ours. */
const withCurrent = (code: string | undefined) => (code && !LANGUAGES.includes(code) ? [code, ...LANGUAGES] : [...LANGUAGES]);

const ACCENT_ORDER = Object.keys(ACCENTS) as AccentTheme[];
const FONT_ORDER = Object.keys(DISPLAY_FONTS) as DisplayFont[];
const TYPE_STYLE_ORDER = Object.keys(TYPE_STYLES) as TypeStyle[];
const TEXT_SIZE_ORDER = Object.keys(TEXT_SIZES) as TextSize[];
const BOOT_ORDER: readonly BootAnimationMode[] = ["standard", "fade", "instant"];

function cycleOption<T>(list: readonly T[], current: T, dir: 1 | -1): T {
  const idx = Math.max(0, list.indexOf(current));
  return list[(idx + dir + list.length) % list.length];
}

const HDR_LABEL = { auto: "Automatic", prefer: "Prefer", avoid: "Avoid" } as const;
const QUALITY_LABEL = { auto: "Automatic", "4k": "4K", "1080p": "1080p" } as const;
const SOUND_LABEL = { auto: "Automatic", surround: "Surround first", stereo: "Stereo first" } as const;
export const VOICES_LABEL = { off: "Off", on: "On", strong: "Strong [voices]" } as const;

/** The hand on the sound itself (soundswitch.ts), which only the Android shell has: a Samsung build carries none of it. */
const SOUND_ITEMS: readonly SettingItemDef[] = !maybeAndroid ? [] : [
  {
    id: "picture.voices",
    only: "android",
    section: "Picture and sound",
    label: "Louder voices",
    description: "Over the music and the noise. Dolby and DTS then go out as plain 5.1 or 7.1",
    getValue: (s) => VOICES_LABEL[s.picture.voices],
    choices: (s) => ({ items: VOICES.map((x) => VOICES_LABEL[x]), at: VOICES.indexOf(s.picture.voices) }),
    cycle: (s, dir) => ({ ...s, picture: { ...s.picture, voices: cycleOption(VOICES, s.picture.voices, dir) } }),
  },
  {
    id: "picture.softer",
    only: "android",
    section: "Picture and sound",
    label: "Softer loud scenes",
    description: "And quiet ones louder, for the evening. Dolby and DTS then go out as plain 5.1 or 7.1",
    getValue: (s) => (s.picture.softer ? "On" : "Off"),
    on: (s) => s.picture.softer,
    cycle: (s) => ({ ...s, picture: { ...s.picture, softer: !s.picture.softer } }),
  },
];

/** Android's Home button; a Samsung TV's package leaves it out (docs/android.md). */
const HOME_BUTTON: readonly SettingItemDef[] = !maybeAndroid ? [] : [
  {
    id: "home.button",
    only: "android",
    section: "Home screen",
    group: "Home button",
    label: "Home button",
    description: "Opens Secretary; hold it for the device's own home. OK opens the switch: Accessibility, Secretary",
    getValue: () => {
      const device = androidInfo();
      return !device?.home ? "The device's own home" : device.homeStuck ? "On, but not running · OK, then switch it on" : "Secretary";
    },
    on: () => {
      const device = androidInfo();
      return device?.home === true && !device.homeStuck;
    },
    cycle: (s) => {
      void askAndroid("accessibility").catch(() => {});
      return s;
    },
  },
];

export const SETTING_ITEMS: readonly SettingItemDef[] = [
  {
    id: "playback.resumeAtOnce",
    section: "Playback",
    group: "Films and shows",
    label: "Resume from Continue watching",
    description: "OK on a title in progress plays it, or opens its page first",
    getValue: (s) => (s.playback.resumeAtOnce ? "Plays at once" : "Opens the page"),
    cycle: (s) => ({ ...s, playback: { ...s.playback, resumeAtOnce: !s.playback.resumeAtOnce } }),
  },
  {
    id: "playback.autoSkip",
    section: "Playback",
    group: "Films and shows",
    label: "Skip intros by themselves",
    description: "Off, a Skip intro pill shows for 10 seconds",
    getValue: (s) => (s.playback.autoSkip ? "On" : "Off"),
    on: (s) => s.playback.autoSkip,
    cycle: (s) => ({ ...s, playback: { ...s.playback, autoSkip: !s.playback.autoSkip } }),
  },
  {
    id: "playback.upNextCountdown",
    section: "Playback",
    group: "Films and shows",
    label: "Up next countdown",
    description: "How long the Up next card waits before the next episode; Off never starts it by itself",
    getValue: (s) => countdownLabel(s.playback.upNextCountdown),
    cycle: (s, dir) => ({ ...s, playback: { ...s.playback, upNextCountdown: cycleOption(COUNTDOWNS, s.playback.upNextCountdown, dir) } }),
  },
  {
    id: "playback.pausePanel",
    section: "Playback",
    group: "Films and shows",
    label: "Pause panel",
    description: "Paused for 4 seconds, the screen says what is playing",
    getValue: (s) => (s.playback.pausePanel ? "On" : "Off"),
    on: (s) => s.playback.pausePanel,
    cycle: (s) => ({ ...s, playback: { ...s.playback, pausePanel: !s.playback.pausePanel } }),
  },
  {
    id: "playback.spoilerProtection",
    section: "Playback",
    group: "Films and shows",
    label: "Spoiler protection",
    description: "Episodes you have not watched yet, on a show's page",
    getValue: (s) => SPOILER_LABELS[s.playback.spoilerProtection],
    on: (s) => s.playback.spoilerProtection !== "off",
    choices: (s) => ({ items: SPOILER_MODES.map((m) => SPOILER_LABELS[m]), at: SPOILER_MODES.indexOf(s.playback.spoilerProtection) }),
    cycle: (s, dir) => ({ ...s, playback: { ...s.playback, spoilerProtection: cycleOption(SPOILER_MODES, s.playback.spoilerProtection, dir) } }),
  },
  {
    id: "playback.audioLangs",
    section: "Playback",
    group: "Languages",
    label: "Audio language",
    description: "Sources in this language go first, and its sound plays",
    getValue: (s) =>
      s.playback.audioLangs.length ? languageLabel(s.playback.audioLangs[0]) : tr("Automatic ({name})", { name: tr(languageLabel(systemLang())) }),
    cycle: (s, dir) => {
      const options = ["", ...withCurrent(s.playback.audioLangs[0])];
      const next = cycleOption(options, s.playback.audioLangs[0] ?? "", dir);
      return { ...s, playback: { ...s.playback, audioLangs: next ? [next] : [] } };
    },
  },
  {
    id: "playback.subLangs",
    section: "Playback",
    group: "Languages",
    label: "Subtitles for other languages",
    description: "When no source has your language, these subtitles go next",
    getValue: (s) => (s.playback.subLangs.length ? languageLabel(s.playback.subLangs[0]) : "Same as audio"),
    cycle: (s, dir) => {
      const options = ["", ...withCurrent(s.playback.subLangs[0])];
      const next = cycleOption(options, s.playback.subLangs[0] ?? "", dir);
      return { ...s, playback: { ...s.playback, subLangs: next ? [next] : [] } };
    },
  },
  {
    id: "picture.hdr",
    section: "Picture and sound",
    label: "HDR",
    description: "Prefer puts HDR first, Avoid keeps it for last",
    getValue: (s) => HDR_LABEL[s.picture.hdr],
    choices: (s) => ({ items: HDR_CHOICES.map((x) => HDR_LABEL[x]), at: HDR_CHOICES.indexOf(s.picture.hdr) }),
    cycle: (s, dir) => ({ ...s, picture: { ...s.picture, hdr: cycleOption(HDR_CHOICES, s.picture.hdr, dir) } }),
  },
  {
    id: "picture.dolbyVision",
    section: "Picture and sound",
    label: "Dolby Vision",
    description: isAndroid() ? "Where the TV lacks it, sources with nothing else go last" : "Samsung TVs do not show it: sources with nothing else go last",
    getValue: (s) => HDR_LABEL[s.picture.dolbyVision],
    choices: (s) => ({ items: DV_CHOICES.map((x) => HDR_LABEL[x]), at: DV_CHOICES.indexOf(s.picture.dolbyVision) }),
    cycle: (s, dir) => ({ ...s, picture: { ...s.picture, dolbyVision: cycleOption(DV_CHOICES, s.picture.dolbyVision, dir) } }),
  },
  {
    id: "picture.quality",
    section: "Picture and sound",
    label: "Highest quality",
    description: "1080p keeps 4K for last, for a slow connection",
    getValue: (s) => QUALITY_LABEL[s.picture.quality],
    choices: (s) => ({ items: QUALITIES.map((x) => QUALITY_LABEL[x]), at: QUALITIES.indexOf(s.picture.quality) }),
    cycle: (s, dir) => ({ ...s, picture: { ...s.picture, quality: cycleOption(QUALITIES, s.picture.quality, dir) } }),
  },
  {
    id: "picture.matchFrameRate",
    only: "android",
    section: "Picture and sound",
    label: "Match the film's frame rate",
    description: "Films move at their own rhythm. Android's own setting has to be on Always",
    getValue: (s) => (!s.picture.matchFrameRate ? "Off" : androidInfo()?.matchRate === false ? "Off in Android's settings" : "On"),
    on: (s) => s.picture.matchFrameRate && androidInfo()?.matchRate !== false,
    cycle: (s) => ({ ...s, picture: { ...s.picture, matchFrameRate: !s.picture.matchFrameRate } }),
  },
  {
    id: "picture.sound",
    section: "Picture and sound",
    label: "Sound",
    description: "Which sources go first when their picture is the same",
    getValue: (s) => SOUND_LABEL[s.picture.sound],
    choices: (s) => ({ items: SOUND_CHOICES.map((x) => SOUND_LABEL[x]), at: SOUND_CHOICES.indexOf(s.picture.sound) }),
    cycle: (s, dir) => ({ ...s, picture: { ...s.picture, sound: cycleOption(SOUND_CHOICES, s.picture.sound, dir) } }),
  },
  ...SOUND_ITEMS,
  {
    id: "playback.startAfter",
    section: "Sources",
    group: "How one is picked",
    label: "Start playing after",
    description: "4K starts at once; otherwise Play waits this long",
    getValue: (s) => startAfterLabel(s.playback.startAfter),
    cycle: (s, dir) => ({ ...s, playback: { ...s.playback, startAfter: cycleOption(START_AFTER, s.playback.startAfter, dir) } }),
  },
  {
    id: "playback.rememberSource",
    section: "Sources",
    group: "How one is picked",
    label: "Remember my source",
    description: "Start with the kind of release you picked last time",
    getValue: (s) => (s.playback.rememberSource ? "On" : "Off"),
    on: (s) => s.playback.rememberSource,
    cycle: (s) => ({ ...s, playback: { ...s.playback, rememberSource: !s.playback.rememberSource } }),
  },
  {
    id: "playback.maxSizeGb",
    section: "Sources",
    group: "How one is picked",
    label: "Largest file autoplay picks",
    description: "Bigger sources are tried last, never hidden",
    getValue: (s) => sizeLabel(s.playback.maxSizeGb),
    cycle: (s, dir) => ({ ...s, playback: { ...s.playback, maxSizeGb: cycleOption(SIZE_STEPS_GB, s.playback.maxSizeGb, dir) } }),
  },
  {
    id: "playback.minSizeGb",
    section: "Sources",
    group: "How one is picked",
    label: "Smallest file autoplay picks",
    description: "Smaller sources are tried last, never hidden",
    getValue: (s) => sizeLabel(s.playback.minSizeGb),
    cycle: (s, dir) => ({ ...s, playback: { ...s.playback, minSizeGb: cycleOption(SIZE_STEPS_GB, s.playback.minSizeGb, dir) } }),
  },
  {
    id: "playback.sheetOrder",
    section: "Sources",
    group: "How one is picked",
    label: "Sources list order",
    description: "Grouped by quality, or in the providers' own order",
    getValue: (s) => (s.playback.sheetOrder === "provider" ? "Providers' order" : "Grouped by quality"),
    cycle: (s) => ({
      ...s,
      playback: { ...s.playback, sheetOrder: s.playback.sheetOrder === "provider" ? "grouped" : "provider" },
    }),
  },
  {
    id: "playback.require",
    section: "Sources",
    group: "How one is picked",
    label: "Autoplay only matching",
    description: "Only matching sources autoplay. OK types, Left clears",
    getValue: (s) => patternLabel(s.playback.require),
    cycle: (s) => ({ ...s, playback: { ...s.playback, require: "" } }),
    text: { get: (s) => s.playback.require, set: (s, v) => ({ ...s, playback: { ...s.playback, require: v } }) },
  },
  {
    id: "playback.prefer",
    section: "Sources",
    group: "How one is picked",
    label: "Prefer sources matching",
    description: "Matching sources are tried first. OK types, Left clears",
    getValue: (s) => patternLabel(s.playback.prefer),
    cycle: (s) => ({ ...s, playback: { ...s.playback, prefer: "" } }),
    text: { get: (s) => s.playback.prefer, set: (s, v) => ({ ...s, playback: { ...s.playback, prefer: v } }) },
  },
  {
    id: "home.reminders",
    section: "Home screen",
    group: "Features",
    label: "Reminders",
    description: "The card, the bell's count and the greeting; nothing is deleted",
    getValue: (s) => (s.home.reminders ? "On" : "Off"),
    on: (s) => s.home.reminders,
    cycle: (s) => ({ ...s, home: { ...s.home, reminders: !s.home.reminders } }),
  },
  {
    id: "home.homeAlerts",
    section: "Home screen",
    group: "Features",
    label: "Home notifications",
    description: "A notice when something at home changes (SmartThings)",
    getValue: (s) => (s.home.homeAlerts ? "On" : "Off"),
    on: (s) => s.home.homeAlerts,
    cycle: (s) => ({ ...s, home: { ...s.home, homeAlerts: !s.home.homeAlerts } }),
  },
  {
    id: "home.otherApps",
    only: "android",
    section: "Home screen",
    group: "Features",
    label: "Continue watching from other apps",
    description: "What was left halfway in the apps that share it with the TV",
    getValue: (s) => (!s.home.otherApps ? "Off" : androidInfo()?.watching ? "On" : "Needs your permission · OK asks"),
    on: (s) => s.home.otherApps && androidInfo()?.watching === true,
    cycle: (s) => {
      if (androidInfo()?.watching) return { ...s, home: { ...s.home, otherApps: !s.home.otherApps } };
      postAndroid("allow-watching");
      return { ...s, home: { ...s.home, otherApps: true } };
    },
  },
  {
    id: "home.spokenReplies",
    section: "Home screen",
    group: "Features",
    label: "Spoken replies",
    description: "Answers to voice questions are read aloud; Blue switches it",
    getValue: (s) => (s.home.spokenReplies ? "On" : "Off"),
    on: (s) => s.home.spokenReplies,
    cycle: (s) => ({ ...s, home: { ...s.home, spokenReplies: !s.home.spokenReplies } }),
  },
  {
    id: "home.listenOnFocus",
    // A remote's microphone is opened by its button or by OK: not at every pass.
    only: "tizen",
    section: "Home screen",
    group: "Features",
    label: "Listen on focus",
    description: "The microphone opens when focus reaches the assistant",
    getValue: (s) => (s.home.listenOnFocus ? "On" : "Off"),
    on: (s) => s.home.listenOnFocus,
    cycle: (s) => ({ ...s, home: { ...s.home, listenOnFocus: !s.home.listenOnFocus } }),
  },
  ...HOME_BUTTON,
  {
    id: "home.mic",
    only: "android",
    section: "Home screen",
    group: "Home button",
    label: "Mic button",
    description: "Who the remote's microphone button talks to while Secretary is on the screen. OK on the assistant always talks to Secretary",
    getValue: () => (!androidInfo()?.speech ? "No voice on this device" : androidInfo()?.micButton ? "Secretary" : "The device's assistant"),
    on: () => androidInfo()?.micButton === true,
    cycle: (s) => s,
  },
  {
    id: "home.returnHome",
    only: "tizen",
    section: "Home screen",
    group: "Home button",
    label: "Come back after an app",
    description: "Home pressed in an app opened from Secretary, or closing it, brings Secretary back. In Secretary, Home opens Smart Hub",
    getValue: (s) => (s.home.returnHome ? "On" : "Off"),
    on: (s) => s.home.returnHome,
    cycle: (s) => ({ ...s, home: { ...s.home, returnHome: !s.home.returnHome } }),
  },
  {
    id: "home.appsAs",
    section: "Home screen",
    group: "Apps",
    label: "Your TV's apps",
    description: "One card among the others, or a shelf below them",
    getValue: (s) => APPS_PLACE_LABEL[s.home.appsAs],
    choices: (s) => ({ items: APPS_PLACES.map((p) => APPS_PLACE_LABEL[p]), at: APPS_PLACES.indexOf(s.home.appsAs) }),
    cycle: (s, dir) => ({ ...s, home: { ...s.home, appsAs: cycleOption(APPS_PLACES, s.home.appsAs, dir) } }),
  },
  {
    id: "general.language",
    section: "Appearance",
    label: "Language",
    description: "Secretary's own texts; titles follow your addons",
    ownWords: true,
    getValue: (s) => (s.general.language === "auto" ? tr("Automatic ({name})", { name: LANG_NAME[automaticLang()] }) : LANG_NAME[s.general.language]),
    choices: (s) => ({ items: LANGUAGE_CHOICES.map((c) => (c === "auto" ? tr("Automatic") : LANG_NAME[c])), at: LANGUAGE_CHOICES.indexOf(s.general.language) }),
    cycle: (s, dir) => ({ ...s, general: { ...s.general, language: cycleOption(LANGUAGE_CHOICES, s.general.language, dir) } }),
  },
  {
    id: "general.accentTheme",
    section: "Appearance",
    group: "Colours",
    label: "Accent colour",
    description: "Focus, the Play button, progress bars and badges",
    getValue: (s) => (ACCENT_THEMES[s.general.accentTheme] ?? ACCENT_THEMES.ember).label,
    choices: (s) => ({ items: ACCENT_ORDER.map((a) => ACCENT_THEMES[a].label), at: ACCENT_ORDER.indexOf(s.general.accentTheme) }),
    cycle: (s, dir) => ({
      ...s,
      general: {
        ...s.general,
        accentTheme: cycleOption(ACCENT_ORDER, s.general.accentTheme, dir),
      },
    }),
  },
  {
    id: "domotics.moodBackground",
    section: "Appearance",
    group: "Colours",
    label: "Poster colour",
    description: "The background takes the colour of the poster in focus",
    getValue: (s) => (s.domotics.moodBackground ? "On" : "Off"),
    on: (s) => s.domotics.moodBackground,
    cycle: (s) => ({
      ...s,
      domotics: { ...s.domotics, moodBackground: !s.domotics.moodBackground },
    }),
  },
  {
    id: "general.typeStyle",
    section: "Appearance",
    group: "Fonts",
    label: "Type style",
    description: "The faces of titles, numbers and buttons",
    getValue: (s) => TYPE_STYLES[s.general.typeStyle].label,
    choices: (s) => ({ items: TYPE_STYLE_ORDER.map((t) => TYPE_STYLES[t].label), at: TYPE_STYLE_ORDER.indexOf(s.general.typeStyle) }),
    cycle: (s, dir) => ({ ...s, general: { ...s.general, typeStyle: cycleOption(TYPE_STYLE_ORDER, s.general.typeStyle, dir) } }),
  },
  {
    id: "general.displayFont",
    section: "Appearance",
    group: "Fonts",
    label: "Font",
    description: "The face of titles and numbers; the type style says where it shows",
    getValue: (s) => DISPLAY_FONTS[s.general.displayFont].label,
    choices: (s) => ({ items: FONT_ORDER.map((f) => DISPLAY_FONTS[f].label), at: FONT_ORDER.indexOf(s.general.displayFont) }),
    cycle: (s, dir) => ({ ...s, general: { ...s.general, displayFont: cycleOption(FONT_ORDER, s.general.displayFont, dir) } }),
  },
  {
    id: "general.textSize",
    section: "Appearance",
    group: "Fonts",
    label: "Text size",
    description: "Every text on screen; Large is 15% bigger",
    getValue: (s) => TEXT_SIZES[s.general.textSize].label,
    choices: (s) => ({ items: TEXT_SIZE_ORDER.map((t) => TEXT_SIZES[t].label), at: TEXT_SIZE_ORDER.indexOf(s.general.textSize) }),
    cycle: (s, dir) => ({ ...s, general: { ...s.general, textSize: cycleOption(TEXT_SIZE_ORDER, s.general.textSize, dir) } }),
  },
  {
    id: "general.clockFormat",
    section: "Appearance",
    group: "Clock and movement",
    label: "Clock format",
    description: "The time in the header",
    getValue: (s) => (s.general.clockFormat === "24h" ? "24-hour (21:45)" : "12-hour (9:45 PM)"),
    choices: (s) => ({ items: ["24-hour", "12-hour"], at: s.general.clockFormat === "24h" ? 0 : 1 }),
    cycle: (s) => ({
      ...s,
      general: { ...s.general, clockFormat: s.general.clockFormat === "24h" ? "12h" : "24h" },
    }),
  },
  {
    id: "general.reduceMotion",
    section: "Appearance",
    group: "Clock and movement",
    label: "Reduce motion",
    description: "No push-in on focused cards, no movement when one opens",
    getValue: (s) => (s.general.reduceMotion ? "On" : "Off"),
    on: (s) => s.general.reduceMotion,
    cycle: (s) => ({ ...s, general: { ...s.general, reduceMotion: !s.general.reduceMotion } }),
  },
  {
    id: "general.bootAnimation",
    section: "Appearance",
    group: "Clock and movement",
    label: "Boot animation",
    description: "What shows while Secretary starts",
    getValue: (s) =>
      s.general.bootAnimation === "standard"
        ? "Standard (the quill rises in)"
        : s.general.bootAnimation === "fade"
          ? "Fade only"
          : "Instant (no splash)",
    choices: (s) => ({ items: ["Standard", "Fade only", "Instant"], at: BOOT_ORDER.indexOf(s.general.bootAnimation) }),
    cycle: (s, dir) => ({
      ...s,
      general: {
        ...s.general,
        bootAnimation: cycleOption(BOOT_ORDER, s.general.bootAnimation, dir),
      },
    }),
  },
  {
    id: "collections.cardShape",
    section: "Appearance",
    group: "Collections",
    label: "Collection cards",
    description: "Nuvio collection rows; a long OK on a row sets that row",
    getValue: (s) => CARD_SHAPE_LABELS[s.collections.cardShape],
    cycle: (s, dir) => ({ ...s, collections: { ...s.collections, cardShape: cycleOption(["auto", ...CARD_SHAPES] as const, s.collections.cardShape, dir) } }),
  },
  {
    id: "collections.cardSize",
    section: "Appearance",
    group: "Collections",
    label: "Collection card size",
    description: "Compact fits more cards on screen",
    getValue: (s) => CARD_SIZE_LABELS[s.collections.cardSize],
    cycle: (s, dir) => ({ ...s, collections: { ...s.collections, cardSize: cycleOption(["auto", ...CARD_SIZES] as const, s.collections.cardSize, dir) } }),
  },
  {
    id: "collections.folderView",
    section: "Appearance",
    group: "Collections",
    label: "Folder view",
    description: "How a folder opens; its View button sets that folder",
    getValue: (s) => FOLDER_VIEW_LABELS[s.collections.folderView],
    cycle: (s, dir) => ({ ...s, collections: { ...s.collections, folderView: cycleOption(["auto", ...FOLDER_VIEWS] as const, s.collections.folderView, dir) } }),
  },
  {
    id: "collections.tabStyle",
    section: "Appearance",
    group: "Collections",
    label: "Folder tabs",
    description: "How a folder's catalogs are picked",
    getValue: (s) => TAB_STYLE_LABELS[s.collections.tabStyle],
    cycle: (s, dir) => ({ ...s, collections: { ...s.collections, tabStyle: cycleOption(["auto", ...TAB_STYLES] as const, s.collections.tabStyle, dir) } }),
  },
  {
    id: "night.mode",
    section: "Appearance",
    group: "Night",
    label: "Night mode",
    description: "A darker, warmer screen. The moon at the top of the screen switches it too; hold OK on it to come here",
    getValue: (s) => NIGHT_MODE_LABEL[s.night.mode],
    on: (s) => s.night.mode !== "off",
    choices: (s) => ({ items: NIGHT_MODES.map((m) => NIGHT_MODE_LABEL[m]), at: NIGHT_MODES.indexOf(s.night.mode) }),
    cycle: (s, dir) => night(s, cycleMode(s.night, dir)),
  },
  {
    id: "night.level",
    section: "Appearance",
    group: "Night",
    label: "Night brightness",
    description: "In a film, it is under Picture too (Down)",
    getValue: (s) => tr("{n}%", { n: s.night.level }),
    ownWords: true,
    meter: (s) => s.night.level / 100,
    // The arrows stop at its ends, as on any slider; OK goes round, as on every other line.
    cycle: (s, dir, ok) => night(s, { level: ok ? cycleOption(NIGHT_LEVELS, s.night.level, 1) : NIGHT_LEVELS[Math.max(0, Math.min(NIGHT_LEVELS.length - 1, NIGHT_LEVELS.indexOf(s.night.level) + dir))] }),
  },
  {
    id: "night.warm",
    section: "Appearance",
    group: "Night",
    label: "Warm tint",
    description: "Less blue at night. Black turns a very dark brown, a film's black bars too",
    getValue: (s) => WARMTH_LABEL[s.night.warm],
    choices: (s) => ({ items: WARMTHS.map((w) => WARMTH_LABEL[w]), at: WARMTHS.indexOf(s.night.warm) }),
    cycle: (s, dir) => night(s, { warm: cycleOption(WARMTHS, s.night.warm, dir) }),
  },
  {
    id: "night.films",
    section: "Appearance",
    group: "Night",
    label: "During films and videos",
    description: "Off, only Secretary's own screens are darker",
    getValue: (s) => (s.night.films ? "On" : "Off"),
    on: (s) => s.night.films,
    cycle: (s) => night(s, { films: !s.night.films }),
  },
  {
    id: "night.follows",
    section: "Appearance",
    group: "Night",
    label: "Automatic goes by",
    description: "The room's light needs a sensor through SmartThings; without one, the hours are followed",
    getValue: (s) => FOLLOWS_LABEL[s.night.follows],
    choices: (s) => ({ items: FOLLOWS.map((f) => FOLLOWS_LABEL[f]), at: FOLLOWS.indexOf(s.night.follows) }),
    cycle: (s, dir) => night(s, { follows: cycleOption(FOLLOWS, s.night.follows, dir), hold: null }),
  },
  {
    id: "night.from",
    section: "Appearance",
    group: "Night",
    label: "Starts at",
    description: "The hours of automatic night mode",
    getValue: (s) => hourLabel(s.night.from, s.general.clockFormat),
    ownWords: true,
    cycle: (s, dir) => night(s, { from: stepHour(s.night.from, dir, s.night.to), hold: null }),
  },
  {
    id: "night.to",
    section: "Appearance",
    group: "Night",
    label: "Ends at",
    description: "The hours of automatic night mode",
    getValue: (s) => hourLabel(s.night.to, s.general.clockFormat),
    ownWords: true,
    cycle: (s, dir) => night(s, { to: stepHour(s.night.to, dir, s.night.from), hold: null }),
  },
  {
    id: "domotics.cinemaAutoDim",
    section: "Automation",
    group: "Films",
    label: "Movie lights",
    description: "Your movie scene on Play, its restore scene after",
    getValue: (s) => (s.domotics.cinemaAutoDim ? "On" : "Off"),
    on: (s) => s.domotics.cinemaAutoDim,
    cycle: (s) => ({
      ...s,
      domotics: { ...s.domotics, cinemaAutoDim: !s.domotics.cinemaAutoDim },
    }),
  },
];

/**
 * Why a line does nothing on this TV, in place of what it does: the voice switches of a build without a transcription or
 * speech key, the movie lights without SmartThings. Null when it works (or off the TV, where `has` says nothing).
 */
export function settingNote(id: string, has: { voice?: { listen: boolean; speak: boolean }; smartThings?: boolean }): { sub: string; value: string } | null {
  if (id === "home.listenOnFocus" && has.voice?.listen === false) {
    return { sub: "Voice is off: add NEST_GEMINI_API_KEY or NEST_GROQ_API_KEY in .env.tizen", value: "Needs a key" };
  }
  if (id === "home.spokenReplies" && has.voice?.speak === false) {
    return { sub: "Spoken replies are off: add NEST_GEMINI_API_KEY in .env.tizen", value: "Needs a key" };
  }
  if (id === "domotics.cinemaAutoDim" && has.smartThings === false) {
    return { sub: "Lights need SmartThings on this TV.", value: "Needs SmartThings" };
  }
  return null;
}
