// One's own lists at work (own-lists.ts): kept with the profile, copied to the app's site for the TV, and shown there through a
// collection. The site and the profile's addons are only touched once somebody said the lists may show on the TV.
import { addonStore } from "@secretary/catalog-kit/src/lib/addon-store.ts";
import { pullEntry, pushSettingsGuarded, sharesPrimary } from "@secretary/nuvio";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { type Item, manifestOf, type OwnList } from "../relay/shelf-format.ts";
import { addonsOf, addRow } from "./addon-row.ts";
import { rawId } from "./collections.ts";
import { bump, type CatalogType, changed, details, edits, installId, mayEdit, ownStore, readOwn, takeAddons, type Title } from "./data.ts";
import { createEntryStore, type Edit, type Obj } from "./entry-store.ts";
import { dropItem, followList, fullOf, giveShelf, hideList, itemOf, type Label, LISTS_COLLECTION, listsOf, makeList, newListId, newShelf, orderItems, putItem, removeList, renameList, type ShelfKey, shelfOf, showList, shownIn } from "./own-lists.ts";
import { cloud, profileNow } from "./session.ts";

/** What the phone keeps with the profile on Nuvio. */
const PHONE_SETTINGS = "secretary-phone";
const KEPT = "phone.lists";
/** What the site has: sent again when it differs, and now and then anyway, since the site forgets what nobody opens. */
const SENT = "phone.listsSent";
const AGAIN_MS = 30 * 86_400_000;

const label: Label = (en) => (en === "Films" ? tr("Films") : en === "Shows" ? tr("Shows") : tr("Anime"));

export const entry = createEntryStore({
  pull: () => pullEntry(cloud, profileNow(), PHONE_SETTINGS),
  push: (value, at) => pushSettingsGuarded(cloud, profileNow(), PHONE_SETTINGS, value, at),
  kept: { get: () => readOwn<Obj>(KEPT), set: (o) => ownStore.setItem(KEPT, JSON.stringify(o)) },
  // The copy first: a TV that is told reads it at once.
  onSaved: () => void send().then(() => changed.list(), () => {}),
});
entry.shown.subscribe(bump);

export const lists = (): OwnList[] => (mayEdit() ? listsOf(entry.shown.get()) : []);
export const listBy = (id: string): OwnList | undefined => lists().find((l) => l.id === id);
export const inLists = (title: string): OwnList[] => lists().filter((l) => l.items.some((i) => i.id === title));
const shelf = (): ShelfKey | null => shelfOf(entry.shown.get());

/** Reads them again; in data.ts refresh, after it is known that this is no child's profile. */
export async function readLists(): Promise<void> {
  await entry.read();
  await send().catch(() => {});
}

/** The site's copy, if there is one and it is not what is here. */
async function send(force = false): Promise<void> {
  const s = shelf();
  if (!s) return;
  const body = JSON.stringify({ tag: s.tag, name: tr("My lists"), lists: lists() });
  const mark = `${s.address}:${body.length}:${hash(body)}`;
  const last = readOwn<{ mark: string; at: number }>(SENT);
  if (!force && last?.mark === mark && Date.now() - last.at < AGAIN_MS) return;
  const res = await fetch(`/lists/${s.address}`, { method: "POST", headers: { "content-type": "application/json", "x-lists-key": s.key }, body });
  if (!res.ok) throw new Error(`the lists were not taken: ${res.status}`);
  ownStore.setItem(SENT, JSON.stringify({ mark, at: Date.now() }));
}
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/** Changes a list, and its folders with it: its name, what kinds are in it, its first picture. */
function change(id: string, ...what: Edit[]): void {
  const was = listBy(id);
  what.forEach((e) => entry.change(e));
  const [now, s] = [listBy(id), shelf()];
  if (!was || !now || !s) return;
  for (const c of shownIn(edits.shown.get() ?? [], now)) {
    const follow = followList(rawId(c), now, was.title, s.tag, label);
    const all = edits.shown.get()!;
    if (follow(all).some((x, i) => x !== all[i])) edits.change(tr("Followed “{name}”", { name: now.title }), rawId(c), follow, true);
  }
}

/** The title as a list keeps it; null when nothing the TV knows it by was found. */
export async function toItem(type: CatalogType, t: Title): Promise<Item | null> {
  const known = t.id.startsWith("tmdb:") ? await details(type, t.id, t).catch(() => null) : t;
  return known && itemOf(type, known);
}
/** Why nothing more fits, in words; empty while it does. */
export function noRoom(id?: string): string {
  const why = fullOf(lists(), id);
  return why === "lists" ? tr("There is room for {n} lists", { n: 30 }) : why === "list" ? tr("This list is full: {n} titles", { n: 200 }) : why ? tr("Your lists are full: {n} titles in all", { n: 2000 }) : "";
}
export function make(title: string, items: readonly Item[] = []): string {
  const id = newListId();
  entry.change(makeList(id, title, items));
  return id;
}
export const put = (id: string, item: Item): void => change(id, putItem(id, item));
export const drop = (id: string, title: string): void => change(id, dropItem(id, title));
export const name = (id: string, title: string): void => change(id, renameList(id, title));
export const order = (id: string, titles: readonly string[]): void => change(id, orderItems(id, titles));
/** A deleted list, as it was. */
export function bringBack(l: OwnList, onTv: boolean): void {
  entry.change(makeList(l.id, l.title, l.items));
  if (onTv) show(l);
}
export function forgetList(id: string): void {
  const l = listBy(id);
  if (l) hide(l);
  entry.change(removeList(id));
}

// --- On the TV ---------------------------------------------------------------------------------------------------------

export const onTvNow = (l: Pick<OwnList, "id">): boolean => shownIn(edits.shown.get() ?? [], l).length > 0;
/** Whether the profile has the addon already, from this phone or another: then a list goes to the TV without a question. */
export function ready(): boolean {
  const s = shelf();
  return s !== null && addonStore.list().some((a) => a.enabled && a.url.includes(`/lists/${s.address}/`));
}

/** Whose list of addons this profile uses: its own, or profile 1's. */
export const addonsAt = async (): Promise<number> => ((await sharesPrimary(cloud, profileNow())).addons ? 1 : profileNow());
export const sharesFirst = (): boolean => profileNow() !== 1;

/**
 * Makes the lists readable for the TV: a place on the app's site, the copy there, and one line more in the profile's addons.
 * Each step is looked at before the next, so what fails leaves the profile's addons as they were.
 */
export async function connect(): Promise<void> {
  if (!shelf()) entry.change(giveShelf(newShelf()));
  await entry.flush();
  const s = shelf();
  if (!s || entry.saving.get() !== "saved") throw new Error("Nuvio did not keep the lists");
  await send(true);
  const url = `${location.origin}/lists/${s.address}/manifest.json`;
  const there = await fetch(url, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<{ id?: string }>) : null), () => null);
  if (there?.id !== manifestOf({ tag: s.tag, name: "", lists: [] }).id) throw new Error("the site does not serve the lists");
  takeAddons(await addRow(addonsOf(cloud, await addonsAt(), installId()), url, tr("My lists")));
}

/** After `connect`. */
export function show(l: OwnList): void {
  const s = shelf();
  if (s) edits.change(tr("“{name}” on the TV", { name: l.title }), LISTS_COLLECTION, showList(l, s.tag, tr("My lists"), label));
}
export function hide(l: OwnList): void {
  for (const c of shownIn(edits.shown.get() ?? [], l)) edits.change(tr("“{name}” off the TV", { name: l.title }), rawId(c), hideList(rawId(c), l));
}
