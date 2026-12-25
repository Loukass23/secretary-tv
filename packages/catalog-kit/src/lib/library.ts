// My List: titles the viewer saved, kept per app on the TV and synced with the Nuvio profile's library
// (lib/cloud.ts). Changes made here wait in a queue until the cloud has them, so an add or a removal made offline
// is neither lost nor undone by the next pull. A second list, MDBList's watchlist (lib/mdblist.ts), is shown with it:
// a title added or removed here goes to both, and nothing is copied from one to the other by itself.
import { kvNow, type OwnerKv, readMine as readJson, sameOwner, writeMine as writeJson } from "./owner.ts";
import type { CatalogType, Title } from "./types.ts";

export interface LibraryEntry {
  type: CatalogType;
  title: Title;
  addedAt: number;
}

export type LibraryChange = { op: "add"; entry: LibraryEntry } | { op: "remove"; type: CatalogType; id: string };

export interface LibraryRemote {
  /** The whole library, or null when it cannot be read. */
  pull(): Promise<LibraryEntry[] | null>;
  /** Sends queued changes in order; false when they did not all arrive (they are kept and sent again). */
  apply(changes: readonly LibraryChange[]): Promise<boolean>;
}

const LIST = "sectv.library.v1";
const PENDING = "sectv.library.pending";
/** The second list as last read, and what it has still to hear. */
const BESIDE = "sectv.library.beside";
const BESIDE_PENDING = "sectv.library.beside.pending";
const MAX = 500;

let remote: LibraryRemote | null = null;
let beside: LibraryRemote | null = null;

export function setLibraryRemote(r: LibraryRemote | null): void {
  remote = r;
}

/** MDBList's watchlist, for a profile that has one; null for none, and its titles are gone from the list. */
export function setLibraryBeside(r: LibraryRemote | null): void {
  beside = r;
}

// Titles shown with IMDb-id artwork carry no poster URL; the library row gets that artwork's address, so other
// devices (the official Nuvio apps) have a poster too.
const slim = (t: Title): Title => ({
  id: t.id,
  name: t.name,
  year: t.year,
  rating: t.rating,
  poster: t.poster ?? (t.id.startsWith("tt") ? `https://images.metahub.space/poster/medium/${t.id}/img` : undefined),
  background: t.background,
});

const same = (e: Pick<LibraryEntry, "type">, type: CatalogType, id: string, eid: string) => e.type === type && eid === id;

const read = (key: string): LibraryEntry[] => {
  const list = readJson<LibraryEntry[]>(key);
  return Array.isArray(list) ? list.filter((e) => e?.title?.id) : [];
};

/** The profile's own list, with the second one's titles it lacks, the last added first. Pure so it can be tested. */
export function joined(own: readonly LibraryEntry[], other: readonly LibraryEntry[]): LibraryEntry[] {
  const mine = new Set(own.map((e) => e.title.id));
  const more = other.filter((e) => !mine.has(e.title.id));
  return more.length ? [...own, ...more].sort((a, b) => b.addedAt - a.addedAt) : [...own];
}

export function loadLibrary(): LibraryEntry[] {
  return beside ? joined(read(LIST), read(BESIDE)) : read(LIST);
}

export const inLibrary = (type: CatalogType, id: string) => loadLibrary().some((e) => same(e, type, id, e.title.id));

/** The list after one change. Pure so it can be tested. */
export function applyChange(list: readonly LibraryEntry[], c: LibraryChange): LibraryEntry[] {
  if (c.op === "add") {
    const rest = list.filter((e) => !same(e, c.entry.type, c.entry.title.id, e.title.id));
    return [c.entry, ...rest].slice(0, MAX);
  }
  return list.filter((e) => !same(e, c.type, c.id, e.title.id));
}

/** Adds or removes a title; returns whether it is in My List now. */
export function toggleLibrary(type: CatalogType, title: Title, now = Date.now()): boolean {
  const add = !inLibrary(type, title.id);
  const change: LibraryChange = add
    ? { op: "add", entry: { type, title: slim(title), addedAt: now } }
    : { op: "remove", type, id: title.id };
  note(LIST, PENDING, change);
  if (remote) void flush(remote, PENDING);
  if (beside) {
    note(BESIDE, BESIDE_PENDING, change);
    void flush(beside, BESIDE_PENDING);
  }
  return add;
}

function note(list: string, queue: string, change: LibraryChange): void {
  writeJson(list, applyChange(read(list), change));
  writeJson(queue, [...(readJson<LibraryChange[]>(queue) ?? []), change]);
}

const turns = new Map<string, Promise<unknown>>();

/** One sending at a time for each list: two at once would each send what the other is on its way with. */
function flush(r: LibraryRemote, queue: string): Promise<boolean> {
  const kv = kvNow();
  const mine = (turns.get(queue) ?? Promise.resolve()).then(() => send(r, queue, kv));
  turns.set(queue, mine.catch(() => undefined));
  return mine;
}

async function send(r: LibraryRemote, queue: string, kv: OwnerKv): Promise<boolean> {
  const pending = kv.get<LibraryChange[]>(queue) ?? [];
  if (!pending.length) return true;
  if (!(await r.apply(pending))) return false;
  // Changes queued while these were on their way stay for the next flush.
  kv.set(queue, (kv.get<LibraryChange[]>(queue) ?? []).slice(pending.length));
  return true;
}

/** One list read, with this TV's queued changes on top, then the queue sent. */
async function syncOne(r: LibraryRemote, list: string, queue: string): Promise<void> {
  const still = sameOwner();
  const theirs = await r.pull();
  if (!still()) return;
  if (theirs) {
    const pending = readJson<LibraryChange[]>(queue) ?? [];
    const merged = pending.reduce(applyChange, [...theirs].sort((a, b) => b.addedAt - a.addedAt));
    writeJson(list, merged.slice(0, MAX));
  }
  await flush(r, queue);
}

/** The cloud's library with this TV's queued changes on top, then the queue sent. Returns the list. */
export async function syncLibrary(): Promise<LibraryEntry[]> {
  await Promise.all([remote && syncOne(remote, LIST, PENDING), beside && syncOne(beside, BESIDE, BESIDE_PENDING)]);
  return loadLibrary();
}

/** Another account or profile took over: My List starts from its cloud library. */
export function clearLocalLibrary(): void {
  for (const key of [LIST, PENDING, BESIDE, BESIDE_PENDING]) writeJson(key, []);
}
