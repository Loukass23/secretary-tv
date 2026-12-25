// The addons of the profile that is watching, and what asks them (docs/addons.md). Apart from the stream plugins
// (lib/plugins.ts), so that Secretary's phone app has the lists, searches and title pages without what finds streams.
import { createAddonClient, createAddonStore } from "./addons.ts";
import { type RawMeta, setAddonMeta, toTitle } from "./cinemeta.ts";
import { onOwner, readMine, writeMine } from "./owner.ts";
import { listsAllowed } from "./profilemode.ts";
import type { CatalogType, Title } from "./types.ts";

/** Stremio addons installed here (lib/addons.ts): streams, subtitles, meta, catalogs. */
export const addonStore = createAddonStore({ kv: { get: readMine, set: writeMine } });
// A switch swaps the list before anything is asked of it: an adult's addons never answer for a child.
onOwner(() => addonStore.reload());

export const addons = createAddonClient(addonStore, undefined, undefined, listsAllowed);
// Addon meta first in fetchMeta, Cinemeta/Kitsu after; anime metas are "anime" or "series" depending on the addon.
setAddonMeta((type, id) => addons.meta<RawMeta>(type === "anime" ? ["anime", "series"] : [type], id));

/** Whether one of the addons this profile may read describes a title: on a child's profile, whether it may be opened. */
export const described = async (type: CatalogType, id: string): Promise<boolean> => (await addons.meta(type === "anime" ? ["anime", "series"] : [type], id)) !== null;

/** The search of a child's profile: its own addon's, and no other catalog. Throws when none of it answers. */
export async function searchLists(query: string): Promise<{ type: CatalogType; title: Title }[]> {
  const asked = (["movie", "series"] as const).flatMap((type) => addons.catalogs(type, { search: query }).map((c) => ({ type, ...c })));
  const got = await Promise.allSettled(asked.map(({ addon, catalog }) => addons.catalog<RawMeta>(addon, catalog, { search: query })));
  if (!got.some((r) => r.status === "fulfilled")) throw new Error("search is not answering");
  const seen = new Set<string>();
  return got.flatMap((r, i) => (r.status === "fulfilled" ? r.value.map(toTitle) : []).flatMap((title) => (title && !seen.has(title.id) && seen.add(title.id) ? [{ type: asked[i].type, title }] : [])));
}
