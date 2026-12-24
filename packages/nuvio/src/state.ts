import { type AppsState, pullApps, pushApps } from "./apps.ts";
import type { NuvioClient } from "./http.ts";
import { listCounts } from "./extensions.ts";
import { collectionsArray } from "./collections.ts";
import { MANAGER_SETTINGS, pullSettings, pushSettings, YOUTUBE_SETTINGS } from "./settings.ts";
import { listProfiles, patchProfile, type ProfilePatch } from "./profiles.ts";

// Everything about a profile that the family manager can change (docs/manager.md), read whole, compared and written
// back. The lists are full-replace on the server, so a read that may be wrong throws instead of passing for "empty".

export interface SourceRow {
  /** As stored: some apps keep the `/manifest.json`, some do not. */
  url: string;
  name: string | null;
  enabled: boolean;
  /** Plugins only. Kinds this code does not know are carried along untouched. */
  repo_type?: string | null;
}

export interface ProfileState {
  look: { name: string; color: string; avatarId: string | null; avatarUrl: string | null };
  /** Uses profile 1's list; the profile's own is kept by the server, unused. */
  sharing: { addons: boolean; plugins: boolean };
  addons: SourceRow[];
  plugins: SourceRow[];
  collections: unknown[];
  /** Service keys as the server keeps them: `{ mdblist: { api_key: "…" } }`. */
  keys: Record<string, Record<string, unknown>>;
  /** The manager's settings for the TV home (settings.ts); null for none, undefined when the server cannot keep any. */
  home?: Record<string, unknown> | null;
  /** Some settings of the Nuvio apps (apps.ts); undefined when the server cannot keep any. */
  apps?: AppsState;
  /** The manager's YouTube channels for the profile, as stored; null for none, undefined when the server cannot keep any. */
  youtube?: Record<string, unknown> | null;
}

export type Section = keyof ProfileState;
export const SECTIONS: readonly Section[] = ["look", "sharing", "addons", "plugins", "collections", "keys", "home", "apps", "youtube"];

/** JSON with sorted keys: the database returns objects with their keys in another order than they were sent. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** A state kept before a section existed, or from a server without it, says nothing about it. */
const known = (s: Section, a: ProfileState, b: ProfileState) => (s !== "home" && s !== "apps" && s !== "youtube") || (a[s] !== undefined && b[s] !== undefined);

export const changedSections = (a: ProfileState, b: ProfileState): Section[] => SECTIONS.filter((s) => known(s, a, b) && canonical(a[s]) !== canonical(b[s]));

const toSource = (r: Partial<SourceRow>): SourceRow => ({ url: String(r.url ?? ""), name: r.name ?? null, enabled: r.enabled !== false });

/** The profile as it is now. Throws when any part of it cannot be read for certain. */
export async function readState(c: NuvioClient, index: number): Promise<ProfileState> {
  const list = (table: string, columns: string) =>
    c.table<Partial<SourceRow>[]>(`${table}?select=${columns}&profile_id=eq.${index}&order=sort_order.asc`);
  const [profiles, addons, plugins, rows, keys, home, apps, youtube] = await Promise.all([
    listProfiles(c),
    list("addons", "url,name,enabled,sort_order"),
    list("plugins", "url,name,enabled,sort_order,repo_type"),
    c.rpc<unknown>("sync_pull_collections", { p_profile_id: index }),
    c.rpc<{ provider?: string; credential_json?: Record<string, unknown> }[] | null>("sync_pull_provider_credentials", { p_profile_id: index }),
    pullSettings(c, index, MANAGER_SETTINGS),
    pullApps(c, index),
    pullSettings(c, index, YOUTUBE_SETTINGS),
  ]);
  const p = profiles.find((x) => x.index === index);
  if (!p) throw new Error(`no profile ${index}`);
  const collections = Array.isArray(rows) && !rows.length ? [] : collectionsArray(rows);
  if (!Array.isArray(addons) || !Array.isArray(plugins) || !collections) throw new Error("the profile's lists cannot be read");
  if (!addons.length || !plugins.length) {
    const counts = await listCounts(c, index);
    if (!counts || counts.addons !== addons.length || counts.plugins !== plugins.length) throw new Error("the server's counts do not agree with its lists");
  }
  return {
    look: { name: p.name, color: p.color, avatarId: p.avatarId ?? null, avatarUrl: p.avatarUrl ?? null },
    sharing: { addons: p.usesPrimaryAddons, plugins: p.usesPrimaryPlugins },
    addons: addons.map(toSource),
    plugins: plugins.map((r) => ({ ...toSource(r), repo_type: r.repo_type ?? null })),
    collections,
    keys: Object.fromEntries((keys ?? []).flatMap((k) => (k.provider ? [[k.provider, k.credential_json ?? {}]] : []))),
    ...(home !== undefined && { home }),
    ...(apps !== undefined && { apps }),
    ...(youtube !== undefined && { youtube }),
  };
}

const numbered = (rows: readonly SourceRow[]) => rows.map((r, i) => ({ ...r, sort_order: i }));

/** Writes the parts of `to` that differ from `from`, and no others. A failure part-way leaves the earlier parts written. */
export async function writeState(c: NuvioClient, index: number, from: ProfileState, to: ProfileState, origin: string): Promise<void> {
  const changed = new Set(changedSections(from, to));
  const by = { p_profile_id: index, p_origin_client_id: origin };
  if (changed.has("addons")) await c.rpc("sync_push_addons", { ...by, p_addons: numbered(to.addons) });
  if (changed.has("plugins")) await c.rpc("sync_push_plugins", { ...by, p_plugins: numbered(to.plugins) });
  if (changed.has("collections")) await c.rpc("sync_push_collections", { p_profile_id: index, p_collections_json: to.collections });
  if (changed.has("keys")) {
    const set = Object.entries(to.keys).filter(([k, v]) => canonical(v) !== canonical(from.keys[k]));
    if (set.length) await c.rpc("sync_push_provider_credentials", { ...by, p_credentials: set.map(([provider, credential_json]) => ({ provider, credential_json })) });
    for (const provider of Object.keys(from.keys)) if (!(provider in to.keys)) await c.rpc("sync_delete_provider_credentials", { ...by, p_provider: provider });
  }
  if (changed.has("home")) await pushSettings(c, index, MANAGER_SETTINGS, to.home ?? null);
  if (changed.has("apps")) await pushApps(c, index, from.apps!, to.apps!);
  if (changed.has("youtube")) await pushSettings(c, index, YOUTUBE_SETTINGS, to.youtube ?? null);
  const patch: ProfilePatch = {};
  if (to.look.name !== from.look.name) patch.name = to.look.name;
  if (to.look.color !== from.look.color) patch.color = to.look.color;
  if (to.look.avatarUrl !== from.look.avatarUrl || to.look.avatarId !== from.look.avatarId) {
    // The server keeps one or the other: giving either clears both first.
    if (to.look.avatarId && !to.look.avatarUrl) patch.avatarId = to.look.avatarId;
    else patch.avatarUrl = to.look.avatarUrl;
  }
  if (to.sharing.addons !== from.sharing.addons) patch.usesPrimaryAddons = to.sharing.addons;
  if (to.sharing.plugins !== from.sharing.plugins) patch.usesPrimaryPlugins = to.sharing.plugins;
  await patchProfile(c, index, patch);
}
