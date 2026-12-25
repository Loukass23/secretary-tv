// MDBList for the lists and the sync: the shared client (packages/mdblist), with its watchlist and what is being
// watched as pages of the addon.
import { createMdblist as createClient, type MdbListItem, mdbPicture, type MdblistOptions } from "@secretary/mdblist";
import type { Page, Preview } from "./lists.ts";

export type { MdbEpisode, MdbMovie, MdbShow, MdbWatched } from "@secretary/mdblist";

export function createMdblist(o: MdblistOptions) {
  const c = createClient(o);
  return {
    ...c,
    async watchlist(): Promise<Page> {
      const r = await c.watchlistItems();
      const make = (type: Preview["type"]) => (x: MdbListItem) => preview(x.imdb_id ?? x.ids?.imdb, type, x.title, x.release_year, x.poster, undefined, x.description);
      return { items: [...(r.shows ?? []).flatMap(make("series")), ...(r.movies ?? []).flatMap(make("movie"))], end: true };
    },
    async watching(isAnime: (imdb: string) => boolean): Promise<Page> {
      type Item = { show?: { title?: string; year?: number; ids?: { imdb?: string | null }; poster?: string } };
      const items: Item[] = [];
      for (let offset = 0; offset < 500; offset += 100) {
        const r = await c.get<{ items?: Item[] }>("/upnext", { limit: "100", offset: String(offset) });
        items.push(...(r.items ?? []));
        if ((r.items?.length ?? 0) < 100) break;
      }
      return { items: items.flatMap(({ show: s }) => (s?.ids?.imdb && isAnime(s.ids.imdb) ? preview(s.ids.imdb, "series", s.title, s.year, s.poster) : [])), end: true };
    },
  };
}
export type Mdblist = ReturnType<typeof createMdblist>;

function preview(id: string | null | undefined, type: Preview["type"], name?: string, year?: number, poster?: string, background?: string, description?: string): Preview[] {
  if (!id || !/^tt\d+$/.test(id) || !name) return [];
  const p = mdbPicture(poster, "w500");
  const b = mdbPicture(background, "w1280");
  return [{ id, type, name, ...(p ? { poster: p } : {}), ...(b ? { background: b } : {}), ...(description ? { description } : {}), ...(year ? { releaseInfo: String(year) } : {}) }];
}
