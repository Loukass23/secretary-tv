// A Nuvio folder's first titles, for its row in Secretary's opened collection card (launcher collections.ts): the
// first page of each source the TV can read, taken in turn (as the folder page's All tab). Secretary imports this
// lazily when a collection card opens, so the addon client stays out of its first bundle.
import type { CollectionSource, NuvioClient } from "@secretary/nuvio";
import { getTmdbKey, type RawMeta, toTitle } from "./cinemeta.ts";
import { interleave, loadSourcePage, resolveSources, type SourceKeys } from "./nuviocollections.ts";
import { shareCloud, syncListsOnce } from "./cloud.ts";
import { addons, addonStore, pluginStore } from "./plugins.ts";
import type { CatalogType, Title } from "./types.ts";

/** The plugins and addons of the profile that just started watching, read from Nuvio (launcher app.tsx). */
export const syncLists = (client: NuvioClient) => {
  // Before the catalog ever opened, this chunk only has a client of its own, signed out.
  shareCloud(client);
  // Read before anything is asked of them: a list just brought here has no manifests yet.
  return syncListsOnce(pluginStore, addonStore).then(() => addonStore.refresh());
};

declare const __TRAKT_CLIENT_ID__: string | undefined;

const keys = (): SourceKeys => ({ tmdb: getTmdbKey(), trakt: typeof __TRAKT_CLIENT_ID__ !== "undefined" ? __TRAKT_CLIENT_ID__ : "" });

/** Up to `max` titles of the folder; a source that fails is left out. Empty when none can be read on this TV. */
export async function folderTitles(sources: readonly CollectionSource[], max = 20): Promise<Title[]> {
  const k = keys();
  // The addons the TV has: the catalog refreshes them on its own start; here the last read is enough.
  const active = addonStore.active();
  const resolved = resolveSources(sources, active, k).slice(0, 6);
  const pages = await Promise.all(resolved.map((r) => loadSourcePage(r, 1, 0, k).then((p) => p.items, () => [] as Title[])));
  return interleave(pages).slice(0, max);
}

/** The search of a child's profile: its own addon's, and no other catalog. Throws when none of it answers. */
export async function searchLists(query: string): Promise<{ type: CatalogType; title: Title }[]> {
  const asked = (["movie", "series"] as const).flatMap((type) => addons.catalogs(type, { search: query }).map((c) => ({ type, ...c })));
  const got = await Promise.allSettled(asked.map(({ addon, catalog }) => addons.catalog<RawMeta>(addon, catalog, { search: query })));
  if (!got.some((r) => r.status === "fulfilled")) throw new Error("search is not answering");
  const seen = new Set<string>();
  return got.flatMap((r, i) => (r.status === "fulfilled" ? r.value.map(toTitle) : []).flatMap((title) => (title && !seen.has(title.id) && seen.add(title.id) ? [{ type: asked[i].type, title }] : [])));
}
