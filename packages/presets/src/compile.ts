import { type Lang, type Locale, localeId, parseLocale } from "./locale.ts";
import { ADDON_ROWS, type AddonRow, type Folder, isAddonRow, type Preset, PRESETS, type Row } from "./presets.ts";

/** The manifest id of the manager's addon: how a collection names it, whatever its address. */
export const ADDON_ID = "org.secretary.manager";
export const ADDON_NAME = "Secretary";

/** Collections made here have ids that start with this; everything else belongs to the family and is never touched. */
export const PREFIX = "sectv:";
export const collectionIdOf = (preset: string) => `${PREFIX}${preset}`;
export const presetOf = (collection: unknown): string | null => {
  const id = (collection as { id?: unknown } | null)?.id;
  return typeof id === "string" && id.startsWith(PREFIX) ? id.slice(PREFIX.length) : null;
};

export const presetById = (id: string): Preset | undefined => PRESETS.find((p) => p.id === id);

/** What has to be asked of TMDB before a collection can be written. */
export interface Facts {
  /** Streaming services of the region, by TMDB number. */
  services: ReadonlyMap<number, string>;
  /** Names of the studios and sagas the presets number: `company:3`. */
  names: ReadonlyMap<string, string>;
}

/** The studios and sagas to look up for these presets. */
export const checksOf = (presets: readonly Preset[]) => presets.flatMap((p) => p.folders.flatMap((f) => (f.check ? [f.check] : [])));

export const catalogId = (row: AddonRow, l: Locale) => `${row.id}.${localeId(l)}`;
/** A catalog id back to its row and language. They are in the id because a profile that uses profile 1's addons reads
 *  its own collections through profile 1's copy of the addon. */
export function readCatalogId(id: string): { row: AddonRow; locale: Locale } | null {
  const dot = id.lastIndexOf(".");
  const row = ADDON_ROWS.get(id.slice(0, dot));
  const locale = parseLocale(id.slice(dot + 1));
  return row && locale ? { row, locale } : null;
}

function serviceIn(f: Folder, facts: Facts): number | null {
  for (const id of f.service!.ids) {
    const name = facts.services.get(id);
    if (name && f.service!.name.test(name)) return id;
  }
  return null;
}

/** A folder that stands for something else than it says, or for a service the region does not have. */
function fits(f: Folder, facts: Facts): boolean {
  if (f.service) return serviceIn(f, facts) !== null;
  return !f.check || f.check.name.test(facts.names.get(`${f.check.kind}:${f.check.id}`) ?? "");
}

function toSource(row: Row, f: Folder, l: Locale, facts: Facts): Record<string, unknown> {
  const title = row.title[l.lang];
  if (isAddonRow(row)) {
    // No address: it holds the profile's token, and the apps find the addon by its id.
    return { provider: "addon", addonId: ADDON_ID, addonBaseUrl: null, addonName: ADDON_NAME, type: row.type, catalogId: catalogId(row, l), catalogName: title, title, genre: null };
  }
  const filters = { ...row.filters, ...(f.service ? { watchRegion: l.region, withWatchProviders: String(serviceIn(f, facts)) } : {}) };
  return { provider: "tmdb", tmdbSourceType: row.native, title, tmdbId: row.tmdbId ?? null, mediaType: row.type === "movie" ? "MOVIE" : "TV", sortBy: row.sort, filters };
}

export interface Compiled {
  collection: Record<string, unknown> & { id: string };
  /** Folders left out, by name: a service the region lacks, or a number TMDB gives another name. */
  leftOut: string[];
}

/** One preset as the collection Nuvio stores. The same ids in both languages, so changing language edits in place. */
export function compile(preset: Preset, l: Locale, facts: Facts): Compiled {
  const leftOut: string[] = [];
  const folders = preset.folders.flatMap((f) => {
    if (!fits(f, facts)) {
      leftOut.push(f.title[l.lang]);
      return [];
    }
    const sources = f.rows.map((r) => toSource(r, f, l, facts));
    return [{
      id: `${PREFIX}${preset.id}:${f.id}`, title: f.title[l.lang], coverImageUrl: null, focusGifUrl: null, focusGifEnabled: true, coverEmoji: f.emoji,
      tileShape: preset.shape, hideTitle: false, sources, catalogSources: sources.filter((s) => s.provider === "addon").map(({ provider: _, ...s }) => s),
      heroBackdropUrl: null, heroVideoUrl: null, titleLogoUrl: null,
    }];
  });
  return {
    collection: { id: collectionIdOf(preset.id), title: preset.title[l.lang], backdropImageUrl: null, pinToTop: false, focusGlowEnabled: true, viewMode: preset.view, showAllTab: false, folders },
    leftOut,
  };
}

/** Whether a collection has rows only the addon can fill. */
export const usesAddon = (collection: unknown): boolean => JSON.stringify(collection ?? null).includes(`"addonId":${JSON.stringify(ADDON_ID)}`);

/** Puts these collections in the list: in the place of an older version, else at the end. */
export function putCollections(list: readonly unknown[], mine: readonly { id: string }[]): unknown[] {
  const left = new Map(mine.map((c) => [c.id, c]));
  const out = list.flatMap((c) => {
    const id = (c as { id?: unknown } | null)?.id;
    if (typeof id !== "string" || !mine.some((m) => m.id === id)) return [c];
    const next = left.get(id);
    left.delete(id);
    return next ? [next] : [];
  });
  return [...out, ...left.values()];
}

/** The addon's catalogs for these languages, as its manifest lists them. */
export const catalogsFor = (locales: readonly Locale[]) =>
  locales.flatMap((l) => PRESETS.flatMap((p) => p.folders.flatMap((f) => f.rows.filter(isAddonRow).map((r) => ({ row: r, id: catalogId(r, l), type: r.type, name: catalogName(p, f, r, l.lang) })))));
const catalogName = (p: Preset, f: Folder, r: AddonRow, lang: Lang) => [...new Set([p.title[lang], f.title[lang], r.title[lang]])].join(" · ");
