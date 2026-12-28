// Changing a profile's collections (docs/phone.md, "Collections"). Nuvio keeps them as one list that is replaced whole, and
// this app reads only a part of what is in it: so every change here is made to the list as it was stored, and what is not
// understood is carried along. Pure: collection-store.ts reads and writes.
import { collectionsArray, type NuvioCollection, parseCollections } from "@secretary/nuvio";

export type Raw = Record<string, unknown>;
/** The list as Nuvio stores it. */
export type RawList = readonly unknown[];
export type Edit = (list: RawList) => RawList;

/** The collections made on the phone. The family manager writes `sectv:` ids and touches no other. */
export const OWN = "own:";
const MANAGED = "sectv:";
/** The family's own addons: a collection filled by nothing else came with the TV set-up, whatever its id. */
const FAMILY = new Set(["org.secretary.manager", "org.secretary.edge"]);

const isRaw = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const idOf = (v: unknown): string => (isRaw(v) && (typeof v.id === "string" || typeof v.id === "number") ? String(v.id) : "");
const listOf = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isRaw) : []);
/** A folder's lists. The editor on nuvio.tv writes two keys, and one of them is often empty. */
export const rawSources = (f: Raw): Raw[] => [listOf(f.sources), listOf(f.catalogSources)].find((l) => l.length) ?? [];
export const foldersOf = (c: Raw): Raw[] => listOf(c.folders);
export const find = (list: RawList, id: string): Raw | undefined => list.find((c): c is Raw => idOf(c) === id);
export const rawId = idOf;

/** Written by the family manager, which writes it again whenever it is applied: a change to it would not last. */
export function isManaged(c: Raw): boolean {
  const id = idOf(c);
  if (id.startsWith(OWN)) return false;
  if (id.startsWith(MANAGED)) return true;
  const sources = foldersOf(c).flatMap(rawSources);
  return sources.length > 0 && sources.every((s) => FAMILY.has(String(s.addonId)));
}

const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
export const newId = (random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string => OWN + Array.from(random(12), (b) => ALPHABET[b % ALPHABET.length]).join("");

/** The same whatever order the server gives the keys back in. */
export const same = (a: unknown, b: unknown): boolean => flat(a) === flat(b);
const flat = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (isRaw(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

// --- Changes ---------------------------------------------------------------------------------------------------------

const onOne = (id: string, change: (c: Raw) => Raw): Edit => (list) => list.map((c) => (idOf(c) === id && isRaw(c) ? change(c) : c));
const onFolder = (id: string, folder: string, change: (f: Raw) => Raw): Edit => onOne(id, (c) => ({ ...c, folders: (c.folders as unknown[]).map((f) => (idOf(f) === folder && isRaw(f) ? change(f) : f)) }));

export const TITLE_MAX = 60;
/** What a name may be; null for nothing left of it. */
export const cleanTitle = (t: string): string | null => t.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, TITLE_MAX) || null;

export const rename = (id: string, title: string): Edit => onOne(id, (c) => ({ ...c, title }));
export const pin = (id: string, on: boolean): Edit => onOne(id, (c) => ({ ...c, pinToTop: on }));
export const remove = (id: string): Edit => (list) => list.filter((c) => idOf(c) !== id);
/** Puts one in, after another when it is named and there. */
export const add = (c: Raw, after = ""): Edit => (list) => {
  const rest = list.filter((x) => idOf(x) !== idOf(c));
  const at = after ? rest.findIndex((x) => idOf(x) === after) + 1 : 0;
  return at ? [...rest.slice(0, at), c, ...rest.slice(at)] : [...rest, c];
};

/** `order`: folder ids. One it does not name keeps its place at the end; what is no folder stays last, untouched. */
export const orderFolders = (id: string, order: readonly string[]): Edit =>
  onOne(id, (c) => {
    const all = Array.isArray(c.folders) ? (c.folders as unknown[]) : [];
    const rank = (f: unknown) => (order.indexOf(idOf(f)) + 1 || order.length + 1);
    return { ...c, folders: all.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map(({ f }) => f) };
  });
export const removeFolder = (id: string, folder: string): Edit => onOne(id, (c) => ({ ...c, folders: (c.folders as unknown[]).filter((f) => idOf(f) !== folder) }));
export const renameFolder = (id: string, folder: string, title: string): Edit => onFolder(id, folder, (f) => ({ ...f, title }));
/** A picture of the folder, behind it on the whole screen too. Its name is written on it: another picture may have none. */
export const pictureOf = (id: string, folder: string, src: string): Edit =>
  onFolder(id, folder, (f) => ({ ...f, coverImageUrl: src, heroBackdropUrl: src, tileShape: "LANDSCAPE", hideTitle: false }));
export const addFolders = (id: string, folders: readonly Raw[]): Edit => onOne(id, (c) => ({ ...c, folders: [...(Array.isArray(c.folders) ? (c.folders as unknown[]) : []), ...folders] }));

// --- Making ----------------------------------------------------------------------------------------------------------

/** A folder as it is, for another collection. */
export const copyFolder = (f: Raw, id = newId()): Raw => ({ ...structuredClone(f), id });

export const newCollection = (title: string, folders: readonly Raw[], id: string = newId()): Raw => ({
  id, title, backdropImageUrl: null, pinToTop: false, focusGlowEnabled: true, viewMode: "TABBED_GRID", showAllTab: true, folders: [...folders],
});

/** One's own version of a collection of the manager's: the same in everything, under ids it does not know. */
export const copyOf = (c: Raw, title = String(c.title ?? ""), make: () => string = newId): Raw => ({ ...structuredClone(c), id: make(), title, pinToTop: false, folders: foldersOf(c).map((f) => copyFolder(f, make())) });

/** A list of an addon of the profile. */
export interface ListRef {
  addonId: string;
  addonName: string;
  type: string;
  catalogId: string;
  name: string;
}

/** A folder of one list. The addon is named by its id alone: its address may hold a key. */
export function folderFrom(l: ListRef, title: string, picture?: string, id = newId()): Raw {
  const source = { addonId: l.addonId, addonName: l.addonName, addonBaseUrl: null, type: l.type, catalogId: l.catalogId, catalogName: l.name, genre: null, title: l.name };
  return {
    id, title, coverImageUrl: picture ?? null, focusGifUrl: null, focusGifEnabled: true, coverEmoji: null, tileShape: "LANDSCAPE", hideTitle: false,
    heroBackdropUrl: picture ?? null, heroVideoUrl: null, titleLogoUrl: null, sources: [{ provider: "addon", ...source }], catalogSources: [source],
  };
}

/** The folder of a collection that is a copy of this one: the same name and the same lists, whatever its id and picture. */
export const copyIn = (c: Raw, f: Raw): Raw | undefined => foldersOf(c).find((x) => x.title === f.title && same(rawSources(x), rawSources(f)));
/** The folder that holds this list and nothing else, whatever it is called now. */
export const listIn = (c: Raw, l: ListRef): Raw | undefined =>
  foldersOf(c).find((x) => {
    const [s, more] = rawSources(x);
    return s && !more && s.addonId === l.addonId && s.type === l.type && s.catalogId === l.catalogId;
  });

/** Whether every collection that shows would still be read by the TV (Nuvio's own limits, `COLLECTION_CAPS`). */
export function fits(list: RawList): boolean {
  const usable = list.filter((c) => isRaw(c) && foldersOf(c).some((f) => rawSources(f).length));
  return (parseCollections(list)?.length ?? 0) >= usable.length;
}

export const parsed = (list: RawList): NuvioCollection[] => parseCollections(collectionsArray(list)) ?? [];
