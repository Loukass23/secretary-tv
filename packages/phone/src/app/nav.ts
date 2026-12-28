// Where the app is, in the address after #, so that the phone's Back button works and a link opens the right page.
import { readJson, writeJson } from "@secretary/tv-kit/src/storage.ts";
import { isTitleId, OFFER_MS, readPair } from "../relay/protocol.ts";
import type { CatalogType, Title } from "./data.ts";
import { createStore } from "./store.ts";

export type Tab = "home" | "search" | "tv" | "me";
export const TABS: readonly Tab[] = ["home", "search", "tv", "me"];
export type Page =
  | { at: "title"; type: CatalogType; id: string }
  | { at: "folder"; collection: string; folder: string }
  | { at: "row"; kind: CatalogType; id: string }
  | { at: "accounts" }
  | { at: "saved" }
  | { at: "alerts" }
  | { at: "lists" }
  | { at: "list"; id: string }
  | { at: "tvhome" }
  | { at: "collections" }
  | { at: "collection"; id: string }
  | { at: "fill"; id: string }
  | { at: "share" }
  | { at: "profiles" }
  | { at: "pair"; tv: string; code: string };
export interface Place {
  tab: Tab;
  page: Page | null;
}

const isKind = (v: string): v is CatalogType => v === "movie" || v === "series" || v === "anime";
const part = (s: string | undefined) => {
  try {
    return decodeURIComponent(s ?? "");
  } catch {
    return "";
  }
};

/** What an address means; the tab stays the one it was opened from. */
export function readPlace(hash: string, tab: Tab): Place {
  const [head, ...rest] = hash.replace(/^#\/?/, "").split("/");
  if ((TABS as readonly string[]).includes(head)) return { tab: head as Tab, page: null };
  const [a, b] = rest.map(part);
  if (head === "t" && isKind(a) && (isTitleId(b) || /^tmdb:(movie|tv):\d{1,9}$/.test(b))) return { tab, page: { at: "title", type: a, id: b } };
  if (head === "c" && a && b) return { tab, page: { at: "folder", collection: a, folder: b } };
  if (head === "l" && isKind(a) && b) return { tab, page: { at: "row", kind: a, id: b } };
  if (head === "accounts" || head === "profiles" || head === "alerts") return { tab: "me", page: { at: head } };
  if (head === "saved" || head === "tvhome" || head === "share") return { tab, page: { at: head } };
  if (head === "lists") return { tab, page: a ? { at: "list", id: a } : { at: "lists" } };
  if (head === "collections") return { tab, page: !a ? { at: "collections" } : b === "add" ? { at: "fill", id: a } : { at: "collection", id: a } };
  if (head === "pair") {
    const p = readPair(rest.join("/"));
    return p ? { tab: "tv", page: { at: "pair", ...p } } : { tab: "tv", page: null };
  }
  return { tab: "home", page: null };
}

/** A code scanned before anyone was signed in here: it is used once somebody is. */
const LATER = "phone.pairing";
export const keepPair = (): void => void (place.get().page?.at === "pair" && writeJson(LATER, { hash: location.hash, at: Date.now() }));
function keptPair(): string | null {
  const k = readJson<{ hash: string; at: number }>(LATER);
  if (k) writeJson(LATER, null);
  return k && Date.now() - k.at < OFFER_MS && k.hash.startsWith("#/pair/") ? k.hash : null;
}

export const place = createStore<Place>(readPlace(location.hash, "home"));
/** Pages opened since the app started: with none, Back goes to the tab. */
let depth = 0;
let stepping = false;

export function startNav(signedIn: boolean): void {
  addEventListener("hashchange", () => {
    if (!stepping) depth = Math.max(0, depth - 1);
    stepping = false;
    place.set(readPlace(location.hash, place.get().tab));
    if (!signedIn) keepPair();
  });
  if (!signedIn) return keepPair();
  const pair = keptPair();
  if (pair) go(pair, true);
}

export function go(hash: string, replace = false): void {
  if (location.hash === hash) return;
  stepping = true;
  if (replace) return location.replace(hash);
  depth++;
  location.hash = hash;
}
export const goTab = (tab: Tab): void => go(`#/${tab}`, place.get().page === null);
export function back(): void {
  if (depth > 0) history.back();
  else go(`#/${place.get().tab}`, true);
}

/** Titles by id, as the list they were tapped in has them: the page shows at once. */
const carried = new Map<string, Title>();
export const carriedTitle = (type: CatalogType, id: string): Title | undefined => carried.get(`${type}:${id}`);
export const carry = (type: CatalogType, t: Title): void => void carried.set(`${type}:${t.id}`, t);
export function openTitle(type: CatalogType, t: Title): void {
  carry(type, t);
  go(`#/t/${type}/${encodeURIComponent(t.id)}`);
}
