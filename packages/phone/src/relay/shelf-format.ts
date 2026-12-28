// One's own lists of titles as the phone sends them and the app's site serves them (docs/phone.md, "My lists"). Everything
// that arrives is checked here piece by piece: it is served to TVs and to Nuvio's own apps as a small addon.
import { isTitleId, type Kind } from "./protocol.ts";

/** A title in a list, with what a tile of it needs. */
export interface Item {
  type: Kind;
  id: string;
  name: string;
  year?: string;
  poster?: string;
  background?: string;
}
export interface OwnList {
  id: string;
  title: string;
  items: Item[];
}
export interface Shelf {
  /** Ends the addon's id, by which collections name it: the address itself is in no collection. */
  tag: string;
  /** What the addon is called among the profile's others. */
  name: string;
  lists: OwnList[];
}

export const LISTS_MAX = 30;
export const ITEMS_MAX = 200;
/** In all lists together: what is kept with the profile stays small. */
export const TITLES_MAX = 2000;
export const BODY_MAX = 900_000;
export const NAME_MAX = 60;

const ADDON = "org.secretary.lists.";
export const addonIdOf = (tag: string): string => ADDON + tag;
export const isListsAddon = (id: unknown): boolean => typeof id === "string" && id.startsWith(ADDON);
export const isTag = (v: unknown): v is string => typeof v === "string" && /^[a-z2-9]{8}$/.test(v);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const words = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** A picture's address; `localhost` is the make-believe Nuvio's (scripts/demo.ts). */
const https = (v: unknown): string | undefined => (typeof v === "string" && v.length <= 300 && /^(?:https:\/\/|http:\/\/localhost:\d+\/)[^\s"<>]+$/.test(v) ? v : undefined);

export function readItem(v: unknown): Item | null {
  if (!isObj(v) || !isTitleId(v.id) || (v.type !== "movie" && v.type !== "series" && v.type !== "anime")) return null;
  const name = words(v.name, 200);
  const [poster, background] = [https(v.poster), https(v.background)];
  return name ? { type: v.type, id: v.id, name, ...(typeof v.year === "string" && /^\d{4}$/.test(v.year) && { year: v.year }), ...(poster && { poster }), ...(background && { background }) } : null;
}

export function readList(v: unknown): OwnList | null {
  if (!isObj(v) || !isTag(v.id) || !Array.isArray(v.items)) return null;
  const title = words(v.title, NAME_MAX);
  const seen = new Set<string>();
  const items = v.items.map(readItem).filter((i): i is Item => i !== null && !seen.has(i.id) && Boolean(seen.add(i.id)));
  return title && items.length <= ITEMS_MAX ? { id: v.id, title, items } : null;
}

/** What was sent, whole; null when any list of it cannot be one. A title that is none is left out. */
export function readShelf(v: unknown): Shelf | null {
  if (!isObj(v) || !isTag(v.tag) || !Array.isArray(v.lists) || v.lists.length > LISTS_MAX) return null;
  const lists = v.lists.map(readList);
  if (lists.some((l) => !l) || new Set(lists.map((l) => l!.id)).size !== lists.length) return null;
  if (lists.reduce((n, l) => n + l!.items.length, 0) > TITLES_MAX) return null;
  return { tag: v.tag, name: words(v.name, NAME_MAX) || "Secretary", lists: lists as OwnList[] };
}

/** How the addon files a title. What only Kitsu knows is anime; the TV finds the anime among the rest by itself. */
export type ListType = "movie" | "series" | "anime";
export const LIST_TYPES: readonly ListType[] = ["movie", "series", "anime"];
export const typeOf = (i: Pick<Item, "type" | "id">): ListType => (i.id.startsWith("kitsu:") ? "anime" : i.type === "movie" ? "movie" : "series");
export const typesIn = (l: Pick<OwnList, "items">): ListType[] => LIST_TYPES.filter((t) => l.items.some((i) => typeOf(i) === t));

export const manifestOf = (s: Shelf) => ({
  id: addonIdOf(s.tag), version: "1.0.0", name: s.name, description: "Lists made in Secretary", resources: ["catalog"], types: [...new Set(s.lists.flatMap(typesIn))], idPrefixes: ["tt", "kitsu:"],
  // Off the home screens: they are opened from a collection.
  catalogs: s.lists.flatMap((l) => typesIn(l).map((type) => ({ type, id: l.id, name: l.title, showInHome: false, extra: [] }))),
});
/** All of a list at once: it is short enough to need no pages. */
export const metasOf = (l: OwnList, type: ListType) =>
  l.items.filter((i) => typeOf(i) === type).map((i) => ({ id: i.id, type: type === "movie" ? "movie" : "series", name: i.name, ...(i.poster && { poster: i.poster }), ...(i.background && { background: i.background }), ...(i.year && { releaseInfo: i.year }) }));
