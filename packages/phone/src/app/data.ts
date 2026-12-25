// What the phone shows and changes of the profile: read from Nuvio Cloud and the profile's addons, with the code the TV
// uses (packages/catalog-kit/src/lib). The lists of addons, plugins and collections are only ever read here.
import { findCatalogs } from "@secretary/assistant/src/search.ts";
import { addons, addonStore, searchLists } from "@secretary/catalog-kit/src/lib/addon-store.ts";
import { addonRowDefs } from "@secretary/catalog-kit/src/lib/addons.ts";
import { animeImdbIds, kindFor, onlyKind, withoutAnime } from "@secretary/catalog-kit/src/lib/animeguard.ts";
import { fetchMeta, fetchRow, getTmdbKey, mergeMeta, rowsFor, setMetaKeys } from "@secretary/catalog-kit/src/lib/cinemeta.ts";
import { hasAired } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { continueWatching, findNext } from "@secretary/catalog-kit/src/lib/going.ts";
import { inLibrary, type LibraryEntry, loadLibrary, setLibraryBeside, setLibraryRemote, syncLibrary, toggleLibrary } from "@secretary/catalog-kit/src/lib/library.ts";
import { createMdblist, mdblistTracker, mdblistWatchlist, setRatings } from "@secretary/catalog-kit/src/lib/mdblist.ts";
import { interleave, loadNuvioCollections, loadSourcePage, type ResolvedSource, resolveSources, setCollectionsRemote, type SourceKeys, syncNuvioCollections, withImdbId } from "@secretary/catalog-kit/src/lib/nuviocollections.ts";
import { sameOwner, storeFor } from "@secretary/catalog-kit/src/lib/owner.ts";
import { kidsMode, MANAGED_KEY, profileMode } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { installId, nuvioLibrary, nuvioRemote } from "@secretary/catalog-kit/src/lib/profile-sync.ts";
import { episodeKey, forgetProgress, isTitleWatched, markEpisodesWatched, markTitleWatched, setResumeRemote, setResumeTrackers, setTitleWatchedHere, syncAllResume, tickedIds, type UnifiedResumeEntry, watchedEpisodes } from "@secretary/catalog-kit/src/lib/resume.ts";
import type { CatalogType, Title, Video } from "@secretary/catalog-kit/src/lib/types.ts";
import { deleteWatched, listCounts, listProfiles, MANAGER_SETTINGS, type NuvioCollection, progressKey, deleteProgress, pullAddons, pullCollections, pullSettings, pushWatched, serviceKeys, sharesPrimary, toHome } from "@secretary/nuvio";
import { currentLang } from "@secretary/tv-kit/src/i18n.ts";
import { applyLanguage } from "./language.ts";
import { accounts, cloud, owner, profileNow } from "./session.ts";
import { createStore } from "./store.ts";

export type { CatalogType, LibraryEntry, Title, UnifiedResumeEntry, Video };

/** Goes up with every change of what is kept, so the screens draw again from it. */
export const version = createStore(0);
const bump = () => version.set(version.get() + 1);
/** Nuvio did not answer the last time it was asked. */
export const offline = createStore(false);
/** The profile's MDBList: a key or none; null until it was read. */
export const mdblistOn = createStore<boolean | null>(null);

const own = storeFor(() => owner);
const kv = { managed: () => own.getItem(MANAGED_KEY) };
addonStore.subscribe(bump);

setResumeRemote(nuvioRemote("movie"));
setLibraryRemote(nuvioLibrary());
setCollectionsRemote({
  owner: () => owner,
  pull: () => pullCollections(cloud, profileNow()).then((c) => c?.collections ?? null, () => null),
});

/** The cards the profile's TV home leaves out: their kinds are left out here too. */
export function kinds(): CatalogType[] {
  const cards = (() => {
    try {
      return toHome(JSON.parse(kv.managed() ?? "null") as Record<string, unknown> | null).cards;
    } catch {
      return {};
    }
  })();
  return [...(cards.cinema === false ? [] : ["movie" as const]), ...(cards.shows === false ? [] : ["series" as const]), ...(cards.anime === false ? [] : ["anime" as const])];
}

// --- Bringing it up to date ------------------------------------------------------------------------------------------

/**
 * Settles once the addons can be asked. The first one to describe a title is believed for as long as the app is open, so
 * a page opened a moment too early would keep another catalog's language.
 */
let addonsIn: () => void = () => {};
const addonsReady = new Promise<void>((resolve) => {
  addonsIn = resolve;
  if (addonStore.list().length && addonStore.list().every((a) => !a.enabled || a.manifest)) resolve();
});

/** The profile's addons, read and never written. An empty answer is believed only when the server counts none. */
async function readAddons(): Promise<void> {
  const profile = profileNow();
  const from = (await sharesPrimary(cloud, profile)).addons ? 1 : profile;
  const rows = await pullAddons(cloud, from);
  if (!rows.length && addonStore.list().length && (await listCounts(cloud, from))?.addons !== 0) return;
  addonStore.replace(rows);
  await addonStore.refresh();
}

/** MDBList takes no changes from a web page: those go through the app's own address (src/relay/mdblist.ts). */
const throughRelay = (key: string): typeof fetch => (input, init) => {
  const url = new URL(String(input));
  if (init?.method !== "POST") return fetch(url, { ...init, cache: "no-store" });
  return fetch(`/mdblist${url.pathname}`, { method: "POST", headers: { "content-type": "application/json", "x-mdblist-key": key }, body: init.body });
};
export const mdblistWith = (key: string) => createMdblist({ key, fetch: throughRelay(key) });

async function readKeys(): Promise<void> {
  const keys = kidsMode() ? {} : await serviceKeys(cloud, profileNow());
  setMetaKeys({ tmdbApiKey: keys.tmdb ?? "" });
  const c = keys.mdblist ? mdblistWith(keys.mdblist) : null;
  // The TV reads MDBList's history; the phone only tells it what is marked here.
  setResumeTrackers(c ? [{ ...mdblistTracker(c), pullWatched: async () => null }] : []);
  setLibraryBeside(c ? mdblistWatchlist(c, { language: () => (currentLang() === "fr" ? "fr" : undefined) }) : null);
  setRatings(c);
  mdblistOn.set(Boolean(c));
}

let running: Promise<void> | null = null;
/** Reads everything again; one at a time. Each part shows as soon as it is in. */
export function refresh(): Promise<void> {
  if (!owner) return Promise.resolve();
  running ??= (async () => {
    try {
      const managed = await pullSettings(cloud, profileNow(), MANAGER_SETTINGS);
      // First of all: whether this is a child's profile. Until it is known nothing shows (profilemode.ts).
      own.setItem(MANAGED_KEY, JSON.stringify(managed ?? null));
      applyLanguage();
      offline.set(false);
      bump();
      const id = accounts.activeId();
      await Promise.allSettled([
        listProfiles(cloud).then((list) => id && accounts.keepProfiles(id, list)).then(bump),
        readAddons().finally(addonsIn),
        syncNuvioCollections().then(bump),
        readKeys().then(() => syncLibrary()).then(bump),
        syncAllResume().then(bump).then(() => addonsReady).then(() => findNext()).then((more) => more && bump()),
        kidsMode() ? null : animeImdbIds().then(bump),
      ]);
    } catch {
      offline.set(true);
      addonsIn();
    } finally {
      running = null;
    }
  })();
  return running;
}

/** After the key was changed here. */
export const keyChanged = () => readKeys().then(() => syncLibrary()).then(bump);

// --- What is shown ---------------------------------------------------------------------------------------------------

export const known = () => profileMode() !== "unknown";
export { continueWatching, inLibrary, isTitleWatched, kidsMode, loadLibrary, tickedIds, watchedEpisodes };

export const going = (kind?: CatalogType): UnifiedResumeEntry[] => (kind ? onlyKind(kind, continueWatching()) : continueWatching());
export const saved = (kind?: CatalogType): LibraryEntry[] => (kind ? onlyKind(kind, loadLibrary()) : loadLibrary());

const keys = (): SourceKeys => ({ tmdb: getTmdbKey(), trakt: "" });
export const sourcesOf = (f: NuvioCollection["folders"][number], kind?: CatalogType): ResolvedSource[] =>
  resolveSources(f.catalogSources, addonStore.active(), keys()).filter((r) => !kind || r.kind === kind);

/** The profile's collections, with the folders this phone can read: of one kind, or of all. */
export function collections(kind?: CatalogType): NuvioCollection[] {
  const list = loadNuvioCollections().flatMap((c) => {
    const folders = c.folders.filter((f) => sourcesOf(f, kind).length);
    return folders.length ? [{ ...c, folders }] : [];
  });
  return [...list.filter((c) => c.pinToTop), ...list.filter((c) => !c.pinToTop)];
}

export interface RowDef {
  id: string;
  title: string;
  kind: CatalogType;
  url: string;
  /** The address of what follows the first `skip` titles, when the list goes on. */
  page?: (skip: number) => string;
}

/** The lists of a kind: the general ones, then the profile's addons'. A child's profile has its own addon's only. */
export const rows = (kind: CatalogType): RowDef[] =>
  [...(kidsMode() ? [] : rowsFor(kind)), ...addonRowDefs(addons.catalogs(kind), addons.catalogUrl)].map((r) => ({ ...r, kind }));

const kept = new Map<string, Promise<Title[]>>();
/** A list by its address, asked for once while the app is open. */
export function titlesAt(url: string, kind: CatalogType): Promise<Title[]> {
  const hit = kept.get(url);
  if (hit) return hit;
  const p = fetchRow(url).then((list) => (kidsMode() ? list : withoutAnime(kind, list)));
  kept.set(url, p);
  p.catch(() => kept.delete(url));
  return p;
}

/** A list that goes on: call `more` for the next titles until it gives none. */
export interface Pager {
  more(): Promise<Title[]>;
}

export function pageRow(r: RowDef): Pager {
  let have = 0;
  let over = false;
  const seen = new Set<string>();
  return {
    async more() {
      if (over) return [];
      const got = await titlesAt(have && r.page ? r.page(have) : r.url, r.kind);
      have += got.length;
      const fresh = got.filter((t) => !seen.has(t.id) && seen.add(t.id));
      over = !r.page || !fresh.length;
      return fresh.map((t) => ({ ...t, catalogType: r.kind }));
    },
  };
}

/** Several sources as one list, taken in turn from each. */
export function pageSources(sources: readonly ResolvedSource[]): Pager {
  const k = keys();
  const state = sources.map((source) => ({ source, page: 0, have: 0, more: true }));
  const seen = new Set<string>();
  return {
    async more() {
      const open = state.filter((s) => s.more);
      const got = await Promise.allSettled(open.map((s) => loadSourcePage(s.source, s.page + 1, s.have, k)));
      if (open.length && got.every((g) => g.status === "rejected")) throw new Error("no source answers");
      const lists = got.map((g, i) => {
        const s = open[i];
        if (g.status === "rejected") {
          s.more = false;
          return [];
        }
        s.page++;
        s.have += g.value.items.length;
        s.more = g.value.more;
        return g.value.items;
      });
      const fresh = interleave(lists).filter((t) => !seen.has(t.id) && seen.add(t.id));
      // A page of titles that were all there already is not the end while a source has more.
      return fresh.length || !state.some((s) => s.more) ? fresh : this.more();
    },
  };
}

export interface Hit {
  type: CatalogType;
  title: Title;
}
export const search = (q: string, signal: AbortSignal): Promise<Hit[]> => (kidsMode() ? addonsReady.then(() => searchLists(q)) : findCatalogs(q, { signal }));

/** A title with everything its page shows; null when nobody describes it (on a child's profile: when it may not be shown). */
export async function details(type: CatalogType, id: string, have?: Title): Promise<Title | null> {
  await addonsReady;
  const known = id.startsWith("tmdb:") ? await withImdbId({ id, name: "", year: "", rating: "" }, keys()) : null;
  const m = await fetchMeta(type, known?.id ?? id);
  return m && (have ? mergeMeta({ ...have, id: m.id || have.id }, m) : m);
}

/** The kind a title opens as: an anime found among the series is one. */
export const kindOf = (type: CatalogType, t: Title): CatalogType => kindFor(t.catalogType ?? type, t);

// --- What is changed -------------------------------------------------------------------------------------------------

export interface Mark {
  type: CatalogType;
  id: string;
  on: boolean;
  /** The film or the show itself, not some episodes of it. */
  whole?: boolean;
  episodes?: { season: number; episode: number }[];
}
/** Told of each change, so that a TV with the same profile shows it at once (remote.ts). */
export const changed = { list: () => {}, mark: (_m: Mark) => {} };

export function toggleSaved(type: CatalogType, t: Title): boolean {
  const on = toggleLibrary(type, t);
  bump();
  changed.list();
  return on;
}

const contentType = (type: CatalogType) => (type === "movie" ? ("movie" as const) : ("series" as const));

/** A film or a whole show, watched or not. */
export function markTitle(type: CatalogType, t: Title, on: boolean): void {
  markTitleWatched(t.id, on, type);
  const aired = (t.videos ?? []).filter((v) => hasAired(v));
  if (aired.length) markEpisodesWatched(t.id, aired, on);
  bump();
  changed.mark({ type, id: t.id, on, whole: true, ...(aired.length && aired.length <= 400 ? { episodes: aired.map(({ season, episode }) => ({ season, episode })) } : {}) });
}

/** Episodes of a show, kept with the profile: Nuvio has a row for each. */
export function markEpisodes(type: CatalogType, t: Title, list: readonly Video[], on: boolean): void {
  if (!list.length) return;
  markEpisodesWatched(t.id, list, on, type);
  if (!on && isTitleWatched(t.id)) setTitleWatchedHere(t.id, false);
  const [c, p, still] = [cloud, profileNow(), sameOwner()];
  const at = Date.now();
  const sent = on
    ? pushWatched(c, p, list.map((v) => ({ content_id: t.id, content_type: contentType(type), title: t.name, season: v.season, episode: v.episode, watched_at: at }))).then(() => deleteProgress(c, p, list.map((v) => progressKey(t.id, v.season, v.episode))))
    : deleteWatched(c, p, list.map((v) => ({ content_id: t.id, season: v.season, episode: v.episode })));
  sent.catch(() => still() && offline.set(true));
  bump();
  changed.mark({ type, id: t.id, on, episodes: list.slice(0, 400).map(({ season, episode }) => ({ season, episode })) });
}

/** Takes a title off Continue watching. */
export async function forget(id: string): Promise<boolean> {
  const done = forgetProgress(id);
  bump();
  const ok = await done;
  changed.list();
  return ok;
}

export { episodeKey, installId };
