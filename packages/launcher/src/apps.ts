import { askAndroid, isAndroid } from "@secretary/tv-kit";
import { ANDROID_SETTINGS, KNOWN, PINS, YOUTUBE_APP_ID } from "./config.ts";
import { returnFrom } from "./home-return.ts";

export interface RawApp {
  id: string;
  name: string;
  iconPath?: string;
  /** The app's wide picture with its name on it (Android). */
  banner?: string;
  show?: boolean;
}

export interface AppEntry {
  id: string;
  name: string;
  iconPath?: string;
  banner?: string;
}

export type CatalogKind = "movie" | "series" | "anime";

export interface SlimTitle {
  id: string;
  name: string;
  year: string;
  rating: string;
  poster?: string;
  background?: string;
  /** A few lines about it, from the catalog, when it has them. */
  description?: string;
}

export interface UnifiedResumeEntry {
  type: CatalogKind;
  title: SlimTitle;
  episode?: {
    id: string;
    season: number;
    episode: number;
    name: string;
  };
  posSec: number;
  durSec: number;
  updated: number;
}

export interface SearchResult {
  type: CatalogKind;
  title: SlimTitle;
}

export const posterUrl = (t: Pick<SlimTitle, "id" | "poster">) =>
  t.poster ? t.poster.replace("/medium.", "/small.") : `https://images.metahub.space/poster/small/${t.id}/img`;

export const badgeFor = (entry: {
  type: CatalogKind;
  episode?: UnifiedResumeEntry["episode"];
  title?: SlimTitle;
  posSec?: number;
}) => {
  const kind = entry.type === "movie" ? "Film" : entry.type === "series" ? "Show" : "Anime";
  if (entry.episode) {
    const s = String(entry.episode.season).padStart(2, "0");
    const e = String(entry.episode.episode).padStart(2, "0");
    if (entry.posSec === 0) return `Next · S${s}E${e}`;
    return `${kind} · S${s}E${e}`;
  }
  if (entry.title?.year) return `${kind} · ${entry.title.year}`;
  return kind;
};

/** Package-style ids (ten alphanumerics, a dot, a name) or numeric store ids. */
const STORE_ID = /^(?:[A-Za-z0-9]{10}\.[\w-]+|\d+)$/;
/** getAppsInfo reports many internal services as visible. */
const INTERNAL_NAME = /service|worker|agent|e-?manual/i;

export interface Options {
  /** Shown first, in this order, even when the filters would drop them. */
  pins: readonly string[];
  /** Never shown. */
  hide: readonly string[];
  /** This launcher's own id. */
  self?: string;
  /** The list holds only real apps already (the Android shell asks for launcher entries): no id or name filter. */
  trusted?: boolean;
}

/** Pure so it can be tested: filters internals, pins first, the rest alphabetical. */
export function visibleApps(raw: readonly RawApp[], { pins, hide, self, trusted }: Options): AppEntry[] {
  const byId = new Map<string, RawApp>();
  for (const a of raw) byId.set(a.id, a);
  const pinned = pins.flatMap((id) => (byId.has(id) && id !== self ? [byId.get(id)!] : []));
  const rest = raw
    .filter(
      (a) =>
        a.show !== false &&
        a.id !== self &&
        !pins.includes(a.id) &&
        !hide.includes(a.id) &&
        (trusted || KNOWN.includes(a.id) || (STORE_ID.test(a.id) && !INTERNAL_NAME.test(a.name))),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...pinned, ...rest].map(({ id, name, iconPath, banner }) => ({ id, name, iconPath, ...(banner ? { banner } : {}) }));
}

/**
 * The shelf's apps: `visibleApps`' list without Secretary's own places (the TV's settings) and without the apps the
 * viewer hid in Settings › Apps. Only hidden ids are stored, so an app installed later shows.
 */
export function appsOnCard<T extends { id: string }>(apps: readonly T[], hidden: readonly string[], ownPlaces: readonly string[] = []): T[] {
  return apps.filter((a) => !ownPlaces.includes(a.id) && !hidden.includes(a.id));
}

type TizenApp = {
  getAppsInfo(ok: (apps: RawApp[]) => void, err?: (e: unknown) => void): void;
  launch(id: string, ok?: () => void, err?: (e: unknown) => void): void;
  getAppInfo?(id: string): RawApp;
  getCurrentApplication(): { appInfo: { id: string } };
};
const tizenApp = (): TizenApp | undefined =>
  (globalThis as { tizen?: { application?: TizenApp } }).tizen?.application;

export function listApps(): Promise<RawApp[]> {
  if (isAndroid()) return askAndroid<RawApp[]>("apps");
  return new Promise((resolve, reject) => {
    const app = tizenApp();
    if (!app) return reject(new Error("tizen.application unavailable"));
    app.getAppsInfo((list) => {
      const missing = KNOWN.filter((id) => !list.some((a) => a.id === id)).flatMap((id) => {
        try {
          const a = app.getAppInfo?.(id);
          return a ? [{ id: a.id, name: a.name, iconPath: a.iconPath }] : [];
        } catch {
          return [];
        }
      });
      resolve([...list, ...missing]);
    }, reject);
  });
}

export function launchApp(id: string): Promise<void> {
  if (isAndroid()) return (id === ANDROID_SETTINGS ? askAndroid("settings") : askAndroid("launch", { app: id })).then(() => undefined);
  return new Promise((resolve, reject) => {
    const app = tizenApp();
    if (!app) return reject(new Error("tizen.application unavailable"));
    app.launch(
      id,
      () => {
        // The TV's own menus open over Secretary and close onto it.
        comeBack(PINS.includes(id) ? null : id);
        resolve();
      },
      reject,
    );
  });
}

/** On a Samsung TV, after another app was opened: Secretary comes back once it is left, unless switched off in Settings. */
let returns = true;
export const setReturns = (on: boolean): void => {
  returns = on;
  if (!on) returnFrom(null);
};
const comeBack = (id: string | null) => returnFrom(returns ? id : null);

/** The device's own page on an app, to uninstall it or clear it (Android). */
export const appDetails = (id: string): Promise<void> => askAndroid("details", { app: id }).then(() => undefined);

/** Opens another TV app, after Secretary's ripple on the lights. */
export async function openApp(id: string): Promise<void> {
  await beforeLaunch();
  return launchApp(id);
}

/**
 * Opens the TV's YouTube app, on a video when given its payload (youtube.ts `watchPayload`: a view app-control with the
 * PAYLOAD datum `v=<id>`); when the TV does not take that, or off the TV, it is a plain launch of the app.
 */
export function openYoutube(payload?: string): Promise<void> {
  if (isAndroid()) {
    const video = payload && new URLSearchParams(payload).get("v");
    if (!video) return launchApp(YOUTUBE_APP_ID);
    return askAndroid("youtube", { app: YOUTUBE_APP_ID, video }).then(() => undefined, () => launchApp(YOUTUBE_APP_ID));
  }
  const t = (globalThis as {
    tizen?: {
      ApplicationControl?: new (op: string, uri: string | null, mime: null, cat: null, data: unknown[]) => unknown;
      ApplicationControlData?: new (key: string, value: string[]) => unknown;
      application?: { launchAppControl(c: unknown, id: string, ok?: () => void, err?: (e: unknown) => void): void };
    };
  }).tizen;
  if (!payload || !t?.ApplicationControl || !t.ApplicationControlData || !t.application) return launchApp(YOUTUBE_APP_ID);
  const { ApplicationControl, ApplicationControlData, application } = t;
  return new Promise((resolve) => {
    const ctl = new ApplicationControl("http://tizen.org/appcontrol/operation/view", null, null, null, [new ApplicationControlData("PAYLOAD", [payload])]);
    application.launchAppControl(ctl, YOUTUBE_APP_ID, () => (comeBack(YOUTUBE_APP_ID), resolve()), () => void launchApp(YOUTUBE_APP_ID).then(resolve, resolve));
  });
}

/** Something to finish before another app opens (Nest plays the lights' ripple); none in tests, and it never blocks the launch. */
let before: (() => Promise<void>) | null = null;
export const onBeforeLaunch = (fn: (() => Promise<void>) | null) => {
  before = fn;
};
const beforeLaunch = async () => {
  try {
    await before?.();
  } catch {
    // The app opens anyway.
  }
};

export function ownId(): string | undefined {
  // The shell leaves Secretary out of its list.
  if (isAndroid()) return undefined;
  try {
    return tizenApp()?.getCurrentApplication().appInfo.id;
  } catch {
    return undefined;
  }
}

/** Landscape art for a Continue Watching tile; anime (Kitsu ids) has no metahub background. */
export const backdropUrl = (entry: Pick<UnifiedResumeEntry, "type" | "title">) =>
  entry.title.background ??
  (entry.type === "anime" ? posterUrl(entry.title) : `https://images.metahub.space/background/medium/${entry.title.id}/img`);

/** A reminder as `@secretary/server` stores it (GET /reminders). */
export interface Reminder {
  id: string;
  text: string;
  due?: string;
  /** Epoch ms when the reminder is due on this TV, and when its toast fired (`localReminders`). */
  dueAt?: number;
  firedAt?: number;
  completed: boolean;
  source: "companion" | "gemini" | "local";
}

export interface ReminderState {
  items: Reminder[];
  aiSummary?: string;
}

/** Open reminders first, done ones after; each group keeps the server's order. */
export const orderReminders = (items: readonly Reminder[]): Reminder[] => [
  ...items.filter((r) => !r.completed),
  ...items.filter((r) => r.completed),
];

async function call<T>(f: typeof fetch, url: string, init?: RequestInit): Promise<T> {
  const res = await f(url, init);
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${url} ${res.status}`);
  return (await res.json()) as T;
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const fetchReminders = (serverUrl: string, f: typeof fetch = fetch) =>
  call<ReminderState>(f, `${serverUrl}/reminders`);

export const toggleReminder = (serverUrl: string, id: string, f: typeof fetch = fetch) =>
  call<ReminderState>(f, `${serverUrl}/reminders/${encodeURIComponent(id)}/toggle`, { method: "POST" });

export const addReminder = (serverUrl: string, text: string, f: typeof fetch = fetch) =>
  call<ReminderState>(f, `${serverUrl}/reminders`, post({ text, source: "local" }));

export type Scene = "cinema" | "warm" | "off" | "music";

/** Through the server, which has no sound system: music mode is its warm scene. */
export const setScene = (serverUrl: string, scene: Scene, f: typeof fetch = fetch) =>
  call<unknown>(f, `${serverUrl}/domotics/command`, post({ scene: scene === "music" ? "warm" : scene }));
