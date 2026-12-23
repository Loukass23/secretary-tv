// How a set of collections is written down, and turned into what Nuvio stores. `$BASE` (the profile's address) and
// `$ORIGIN` are left for the manager to fill in.
import type { Row } from "./rows.ts";

export type Lang = "en" | "fr";
export type Words = Readonly<Record<Lang, string>>;
export const w = (en: string, fr = en): Words => ({ en, fr });

export interface Folder {
  id: string;
  title: Words;
  emoji: string;
  rows: readonly (readonly [row: string, title: Words])[];
}
export interface Collection {
  id: string;
  title: Words;
  view: "TABBED_GRID" | "ROWS";
  folders: readonly Folder[];
}

/** `named`: the covers have the folder's name on them, so the app need not write it. `hero`: the picture behind the
 *  whole screen; without one an app enlarges the cover. */
export function kitOf(list: readonly Collection[], lang: Lang, { rows, cover, hero, addonId, named }: { rows: ReadonlyMap<string, Row>; cover: (collection: string, folder: string) => string | undefined; hero?: (collection: string, folder: string) => string | undefined; addonId: string; named: boolean }) {
  return list.map((c, i) => ({
    id: c.id, title: c.title[lang], pinToTop: i === 0, viewMode: c.view, showAllTab: false, focusGlowEnabled: true, backdropImageUrl: null,
    folders: c.folders.map((f) => {
      const url = cover(c.id, f.id);
      const catalogSources = f.rows.map(([id, title]) => {
        const row = rows.get(id);
        if (!row) throw new Error(`no list ${id}`);
        return { addonId, addonName: "Secretary", addonBaseUrl: "$BASE", type: row.type, catalogId: id, catalogName: row.name, genre: null, title: title[lang] };
      });
      return {
        id: `${c.id}:${f.id}`, title: f.title[lang], hideTitle: named && url !== undefined, tileShape: "LANDSCAPE", coverEmoji: f.emoji, coverImageUrl: url ?? null,
        focusGifUrl: null, focusGifEnabled: true, heroVideoUrl: null, heroBackdropUrl: hero?.(c.id, f.id) ?? null, titleLogoUrl: null,
        sources: catalogSources.map((s) => ({ provider: "addon", ...s })), catalogSources,
      };
    }),
  }));
}
