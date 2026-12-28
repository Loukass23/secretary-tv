// The TV's apps on the home, as one card of the row or a shelf under it (Settings › Home screen): the viewer's apps in
// their order, then the TV's inputs, then All apps. Pure, so
// it is unit tested; shelf.tsx draws it, app.tsx runs it.
import { tr } from "@secretary/tv-kit";
import type { AppEntry } from "./apps.ts";

export const APP_ORDER_KEY = "nest.appOrder";

/** How many tiles fit across the screen: the shelf never scrolls, what does not fit is in All apps. */
export const SHELF_SLOTS = 8;
/** Apps to a line in the Apps card, whose tiles fill it: as many as the shelf holds, two to a line. */
export const CARD_ACROSS = 2;
/** The Apps card's width; its tiles are about 16:9 with all the slots taken, as All apps' are. */
export const APPS_W = 454;
const CARD_GAP = 16;

/** Where app `i` of `n` sits in the Apps card, `h` tall: the lines share the height, and an odd one out takes its whole line. */
export function cardTile(i: number, n: number, h: number): { x: number; y: number; w: number; h: number } {
  const lines = Math.max(1, Math.ceil(n / CARD_ACROSS));
  const line = Math.floor(i / CARD_ACROSS);
  const at = (k: number) => Math.round((k * (h + CARD_GAP)) / lines);
  const half = (APPS_W - CARD_GAP) / 2;
  const alone = i === n - 1 && i % CARD_ACROSS === 0;
  return { x: (i % CARD_ACROSS) * (half + CARD_GAP), y: at(line), w: alone ? APPS_W : half, h: at(line + 1) - at(line) - CARD_GAP };
}

/** Apps to a line in All apps. */
export const APPS_ACROSS = 6;

export interface ShelfItem {
  key: string;
  kind: "app" | "input" | "all" | "settings";
  /** The app's or the input's id, to open it. */
  id: string;
  label: string;
  /** The app's wide picture (Android's banner), which holds its name; else its icon. */
  banner?: string;
  icon?: string;
  /** Not on the shelf, by the viewer's choice (All apps still lists it). */
  hidden?: boolean;
}

export interface TvInput {
  id: string;
  label: string;
}

/** Before the viewer orders them, the apps most people open come first; the rest keep their place, by name. */
const USUAL = [/netflix/i, /^youtube$/i, /prime ?video/i, /disney/i, /canal/i, /\b(?:hbo|max)\b/i, /apple tv/i, /arte/i, /crunchyroll/i, /spotify/i];
const usual = (name: string) => {
  const at = USUAL.findIndex((re) => re.test(name));
  return at < 0 ? USUAL.length : at;
};

export function loadAppOrder(store: { getItem(k: string): string | null }): string[] {
  try {
    const raw = JSON.parse(store.getItem(APP_ORDER_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/** The apps in the viewer's order; those it does not name (new ones) after them. */
export function orderApps<T extends Pick<AppEntry, "id" | "name">>(apps: readonly T[], order: readonly string[]): T[] {
  const rank = (a: T) => {
    const at = order.indexOf(a.id);
    return at < 0 ? order.length + usual(a.name) : at;
  };
  return apps.map((a, i) => ({ a, i, r: rank(a) })).sort((x, y) => x.r - y.r || x.i - y.i).map((x) => x.a);
}

const name = (a: Pick<AppEntry, "name">) => a.name.replace(/^Secretary\s+/, "");

/** What the shelf holds: the first apps not hidden, every connected input, and All apps at the end. */
export function shelfItems(apps: readonly AppEntry[], order: readonly string[], hidden: readonly string[], inputs: readonly TvInput[], icon: (a: AppEntry) => string | undefined): ShelfItem[] {
  const room = Math.max(3, SHELF_SLOTS - 1 - inputs.length);
  return [
    ...orderApps(apps.filter((a) => !hidden.includes(a.id)), order).slice(0, room).map((a) => ({ key: a.id, kind: "app" as const, id: a.id, label: name(a), banner: a.banner, icon: icon(a) })),
    ...inputs.slice(0, SHELF_SLOTS - 1 - room).map((i) => ({ key: i.id, kind: "input" as const, id: i.id, label: i.label })),
    { key: "all", kind: "all" as const, id: "all", label: tr("All apps") },
  ];
}

/** All apps: the shelf's order, then the hidden ones, then the TV's own settings (`last`). */
export function allApps(apps: readonly AppEntry[], order: readonly string[], hidden: readonly string[], last: readonly AppEntry[], icon: (a: AppEntry) => string | undefined): ShelfItem[] {
  const sorted = orderApps(apps, order);
  return [...sorted.filter((a) => !hidden.includes(a.id)), ...sorted.filter((a) => hidden.includes(a.id)), ...last].map((a) => ({
    key: a.id,
    kind: last.includes(a) ? ("settings" as const) : ("app" as const),
    id: a.id,
    label: name(a),
    banner: a.banner,
    icon: icon(a),
    ...(hidden.includes(a.id) ? { hidden: true } : {}),
  }));
}

/**
 * The order after `id` moved one place toward `dir` among the shelf's apps (`shown`, their ids in place). Ids of apps
 * that are not here (hidden, or on another TV of the same profile) are kept, after the ones that are.
 */
export function moveApp(all: readonly string[], shown: readonly string[], id: string, dir: -1 | 1, saved: readonly string[]): string[] {
  const at = shown.indexOf(id);
  const other = shown[at + dir];
  const out = [...all];
  if (at >= 0 && other !== undefined) {
    const [a, b] = [out.indexOf(id), out.indexOf(other)];
    [out[a], out[b]] = [out[b], out[a]];
  }
  return [...out, ...saved.filter((s) => !out.includes(s))];
}
