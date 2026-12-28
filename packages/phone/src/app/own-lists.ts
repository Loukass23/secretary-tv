// One's own lists of titles (docs/phone.md, "My lists"). They are kept with the profile on Nuvio. Nuvio's collections hold
// lists of addons only, so the app's own site serves a copy as an addon (src/relay/shelf.ts), and a collection has a folder
// for each list. Pure: lists-store.ts reads and writes.
import { cleanTitle, type Edit as CollectionEdit, foldersOf, newCollection, OWN, type Raw, rawId, rawSources, same } from "./collections.ts";
import type { Edit, Obj } from "./entry-store.ts";
import { isKey, randomKey } from "../relay/protocol.ts";
import { addonIdOf, isListsAddon, isTag, type Item, ITEMS_MAX, LISTS_MAX, type OwnList, readItem, readList, TITLES_MAX, typesIn } from "../relay/shelf-format.ts";

export type { Item, OwnList };
/** Where the site keeps the copy, and the key that may change it. */
export interface ShelfKey {
  address: string;
  key: string;
  tag: string;
}

export const listsOf = (o: Obj | null): OwnList[] => (Array.isArray(o?.lists) ? o.lists.map(readList).filter((l): l is OwnList => l !== null) : []);
export function shelfOf(o: Obj | null): ShelfKey | null {
  const s = o?.shelf as Partial<ShelfKey> | null | undefined;
  return s && isKey(s.address) && isKey(s.key) && isTag(s.tag) ? { address: s.address, key: s.key, tag: s.tag } : null;
}
export const newListId = (): string => randomKey(8);
export const newShelf = (): ShelfKey => ({ address: randomKey(), key: randomKey(), tag: randomKey(8) });

// --- Changes ---------------------------------------------------------------------------------------------------------

const on = (id: string, change: (l: OwnList) => OwnList): Edit => (o) => ({ ...o, lists: listsOf(o).map((l) => (l.id === id ? change(l) : l)) });

export const makeList = (id: string, title: string, items: readonly Item[] = []): Edit => (o) => {
  const all = listsOf(o);
  return all.some((l) => l.id === id) ? o : { ...o, lists: [...all, { id, title, items: [...items] }] };
};
export const renameList = (id: string, title: string): Edit => on(id, (l) => ({ ...l, title }));
export const removeList = (id: string): Edit => (o) => ({ ...o, lists: listsOf(o).filter((l) => l.id !== id) });
/** A new title goes first: that is where it is looked for. */
export const putItem = (id: string, item: Item): Edit => on(id, (l) => ({ ...l, items: [item, ...l.items.filter((i) => i.id !== item.id)] }));
export const dropItem = (id: string, title: string): Edit => on(id, (l) => ({ ...l, items: l.items.filter((i) => i.id !== title) }));
/** `order`: title ids. One added elsewhere meanwhile, which it does not name, stays in front. */
export const orderItems = (id: string, order: readonly string[]): Edit =>
  on(id, (l) => ({ ...l, items: l.items.map((i, n) => ({ i, n, at: order.indexOf(i.id) })).sort((a, b) => a.at - b.at || a.n - b.n).map(({ i }) => i) }));
/** The first phone that needs a shelf makes it; another that comes at the same moment takes that one. */
export const giveShelf = (s: ShelfKey): Edit => (o) => (shelfOf(o) ? o : { ...o, shelf: s });

/** Why nothing more fits; null while it does. */
export function fullOf(lists: readonly OwnList[], id?: string): "lists" | "list" | "all" | null {
  if (lists.reduce((n, l) => n + l.items.length, 0) >= TITLES_MAX) return "all";
  if (id === undefined) return lists.length >= LISTS_MAX ? "lists" : null;
  return (lists.find((l) => l.id === id)?.items.length ?? 0) >= ITEMS_MAX ? "list" : null;
}

export const itemOf = (type: Item["type"], t: { id: string; name: string; year?: string; poster?: string; background?: string }): Item | null =>
  readItem({ type, id: t.id, name: t.name, year: t.year?.slice(0, 4), poster: t.poster, background: t.background });

// --- On the TV: a collection with a folder for each list -------------------------------------------------------------

export const LISTS_COLLECTION = `${OWN}lists`;

const LABEL = { movie: "Films", series: "Shows", anime: "Anime" } as const;
export type Label = (en: (typeof LABEL)[keyof typeof LABEL]) => string;

const sourcesFor = (l: OwnList, tag: string, label: Label): Raw[] =>
  typesIn(l).map((type) => ({ provider: "addon", addonId: addonIdOf(tag), addonName: "Secretary", addonBaseUrl: null, type, catalogId: l.id, catalogName: l.title, genre: null, title: typesIn(l).length > 1 ? label(LABEL[type]) : l.title }));

/** Whether a folder shows this list. One made while the list was empty has nothing in it yet but its id. */
const shows = (f: Raw, l: Pick<OwnList, "id">): boolean => rawId(f) === `${OWN}${l.id}` || rawSources(f).some((s) => isListsAddon(s.addonId) && s.catalogId === l.id);
export const shownIn = (list: readonly unknown[], l: Pick<OwnList, "id">): Raw[] => list.filter((c): c is Raw => rawId(c) !== "" && foldersOf(c as Raw).some((f) => shows(f, l)));

function folderOf(l: OwnList, tag: string, label: Label): Raw {
  const sources = sourcesFor(l, tag, label);
  const art = l.items.find((i) => i.background)?.background ?? null;
  return {
    id: `${OWN}${l.id}`, title: l.title, coverImageUrl: art, focusGifUrl: null, focusGifEnabled: true, coverEmoji: art ? null : "🍿", tileShape: "LANDSCAPE", hideTitle: false,
    heroBackdropUrl: art, heroVideoUrl: null, titleLogoUrl: null, sources, catalogSources: sources.map(({ provider: _, ...s }) => s),
  };
}

/** Puts a folder of the list in the collection of lists, which is made when there is none. */
export const showList = (l: OwnList, tag: string, title: string, label: Label): CollectionEdit => (list) => {
  const f = folderOf(l, tag, label);
  const has = list.some((c) => rawId(c) === LISTS_COLLECTION);
  return has
    ? list.map((c) => (rawId(c) === LISTS_COLLECTION ? { ...(c as Raw), folders: [...foldersOf(c as Raw).filter((x) => !shows(x, l)), f] } : c))
    : [...list, newCollection(title, [f], LISTS_COLLECTION)];
};

/** Takes the list out of a collection. The collection of lists goes with its last one. */
export const hideList = (id: string, l: Pick<OwnList, "id">): CollectionEdit => (list) =>
  list.flatMap((c) => {
    if (rawId(c) !== id) return [c];
    const folders = foldersOf(c as Raw).filter((f) => !shows(f, l));
    return folders.length || id !== LISTS_COLLECTION ? [{ ...(c as Raw), folders }] : [];
  });

/** Brings the folders of a list in step with it: its name, unless the folder was given another, what is in it, and a first picture. */
export const followList = (id: string, l: OwnList, was: string, tag: string, label: Label): CollectionEdit => (list) =>
  list.map((c) => {
    if (rawId(c) !== id) return c;
    const next = foldersOf(c as Raw).map((f) => {
      if (!shows(f, l)) return f;
      const fresh = folderOf(l, tag, label);
      // An empty list keeps its folder: without a source Nuvio's apps would drop it.
      const parts = l.items.length ? { sources: fresh.sources, catalogSources: fresh.catalogSources } : {};
      const art = !f.coverImageUrl && fresh.coverImageUrl ? { coverImageUrl: fresh.coverImageUrl, heroBackdropUrl: fresh.heroBackdropUrl, coverEmoji: null } : {};
      return { ...f, ...parts, ...art, ...(cleanTitle(String(f.title)) === was && { title: l.title }) };
    });
    return same(next, foldersOf(c as Raw)) ? c : { ...(c as Raw), folders: next };
  });
