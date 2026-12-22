import type { SourceRow } from "@secretary/nuvio";
import { LISTS_ID } from "./addon.ts";
import type { Shape } from "./apply.ts";
import { rowById, rowId, type Row } from "./rows.ts";

type Obj = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The manager's own rows, by the first part of their catalog id. */
const MANAGER = "org.secretary.manager";
const FROM_MANAGER: Record<string, string> = {
  "trending-films": "top.trending-films", "trending-series": "top.trending-series", "new-films": "top.new-films", "new-series": "top.new-series", "anime-new": "anime.new-series",
};

/** The list that takes a source's place; undefined when there is none, and the source then stays as it is. */
export function rowFor(source: Obj, folder: Obj, collection: Obj, old: string): Row | undefined {
  const [, preset, part] = text(folder.id).split(":");
  if (source.addonId === MANAGER) return rowById.get(FROM_MANAGER[text(source.catalogId).split(".")[0]] ?? "");
  if (source.provider === "tmdb") {
    if (!text(folder.id).startsWith("sectv:")) return undefined;
    if (preset === "streaming") return rowById.get(rowId(`service.${part}`, text(source.title)));
    if (preset === "discover" && part === "best") return rowById.get(rowId("top", `Best ${text(source.title)}`));
    if (preset === "anime") return rowById.get(rowId("anime", `${text(source.title)} ${part}`));
    return undefined;
  }
  if (source.addonId !== old) return undefined;
  const group = (["genre", "studio", "decade", "discover"] as const).find((g) => text(collection.title).toLowerCase().includes(g));
  // One folder can hold two lists here (the watchlist, and what is being watched).
  return group && (rowById.get(rowId(group, text(source.title))) ?? rowById.get(rowId(group, text(folder.title))));
}

export interface Conversion extends Shape {
  converted: number;
  /** Folders that keep a source of the old addon. */
  left: string[];
  dropped: string[];
  pictures: number;
}

const PICTURES = ["coverImageUrl", "focusGifUrl", "heroBackdropUrl", "titleLogoUrl", "backdropImageUrl"];

/** Same collections, folders, order and settings; other sources and picture addresses. */
export function convert(from: Shape, { old, base, drop, art, covers = {}, off = false }: { old: string; base: string; drop: readonly string[]; art: Readonly<Record<string, string>>; /** For folders without one, by folder id. */ covers?: Readonly<Record<string, string>>; /** Switch the old addon off, and take away the folders only it could fill. */ off?: boolean }): Conversion {
  const origin = new URL(base).origin;
  const out: Conversion = { addons: [], collections: [], converted: 0, left: [], dropped: [], pictures: 0 };
  const pictures = (o: Obj): Obj => {
    const next = { ...o };
    for (const k of PICTURES) {
      const mine = art[text(o[k])];
      if (mine) {
        next[k] = origin + mine;
        out.pictures++;
      }
    }
    return next;
  };
  const oldBases = new Set<string>();
  for (const c of from.collections as Obj[]) {
    if (drop.includes(text(c.id))) {
      out.dropped.push(text(c.title));
      continue;
    }
    const folders = (c.folders as Obj[]).flatMap((f) => {
      const list = [f.sources, f.catalogSources].find((v): v is Obj[] => Array.isArray(v) && v.length > 0) ?? [];
      let changed = false;
      const sources = list.map((s) => {
        const row = rowFor(s, f, c, old);
        if (!row) return s;
        changed = true;
        out.converted++;
        return { provider: "addon", addonId: LISTS_ID, addonBaseUrl: base, addonName: "Secretary", type: row.type, catalogId: row.id, catalogName: row.name, title: text(s.title) && s.addonId !== old ? s.title : row.name, genre: null };
      });
      const stuck = list.filter((s, i) => s.addonId === old && sources[i] === s);
      if (stuck.length) out.left.push(`${text(c.title)} / ${text(f.title)}`);
      for (const s of stuck) if (text(s.addonBaseUrl)) oldBases.add(text(s.addonBaseUrl));
      if (off && stuck.length && stuck.length === list.length) return [];
      const next = pictures(f);
      const cover = covers[text(f.id)];
      if (cover && !text(f.coverImageUrl)) {
        next.coverImageUrl = origin + cover;
        out.pictures++;
      }
      return [changed ? { ...next, sources, catalogSources: sources.filter((s) => (s as Obj).provider !== "tmdb").map(({ provider: _, ...s }: Obj) => s) } : next];
    });
    out.collections.push({ ...pictures(c), folders });
  }
  const mine: SourceRow = { url: `${base}/manifest.json`, name: "Secretary", enabled: true };
  const isOld = (r: SourceRow) => /\/secretary-addon\/[^/]+\/manifest\.json$/.test(r.url) || r.url === mine.url;
  const at = from.addons.findIndex(isOld);
  const isOff = (r: SourceRow) => off && [...oldBases].some((b) => r.url === b || r.url.startsWith(`${b}/`));
  const rest = from.addons.filter((r) => !isOld(r)).map((r) => (isOff(r) ? { ...r, enabled: false } : r));
  const place = at < 0 ? rest.length : at;
  out.addons = [...rest.slice(0, place), mine, ...rest.slice(place)];
  return out;
}
