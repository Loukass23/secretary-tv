import type { NuvioClient } from "./http.ts";

// Whole-account reads for the family manager (docs/manager.md): what a profile has, and a backup of everything.

export interface ProfileCounts {
  library: number;
  inProgress: number;
  watched: number;
}

type Counts = Record<string, number> | undefined;

/** Titles saved, in progress and watched, by profile number (`get_sync_overview`). */
export async function profileCounts(c: NuvioClient): Promise<(profile: number) => ProfileCounts> {
  const o = await c.rpc<{ library_items?: Counts; watch_progress?: Counts; watched_items?: Counts } | null>("get_sync_overview");
  const n = (m: Counts, profile: number) => Number(m?.[String(profile)]) || 0;
  return (profile) => ({ library: n(o?.library_items, profile), inProgress: n(o?.watch_progress, profile), watched: n(o?.watched_items, profile) });
}

const credentials = async (c: NuvioClient, profile: number) =>
  (await c.rpc<{ provider?: string; credential_json?: Record<string, unknown> }[] | null>("sync_pull_provider_credentials", { p_profile_id: profile })) ?? [];
const keyIn = (o: Record<string, unknown> | undefined): string => Object.values(o ?? {}).find((v): v is string => typeof v === "string" && v.trim() !== "")?.trim() ?? "";

/** The services a profile has a key for (`mdblist`, `tmdb`, …), without the keys: they are dropped here. */
export async function credentialNames(c: NuvioClient, profile: number): Promise<string[]> {
  return (await credentials(c, profile)).flatMap((r) => (r.provider && keyIn(r.credential_json) ? [r.provider] : []));
}

/** The profile's own keys by service. For the app that uses them: they are never shown or logged. */
export async function serviceKeys(c: NuvioClient, profile: number): Promise<Record<string, string>> {
  return Object.fromEntries((await credentials(c, profile)).flatMap((r) => (r.provider && keyIn(r.credential_json) ? [[r.provider, keyIn(r.credential_json)]] : [])));
}

/** The one for a service, "" for none. */
export const serviceKey = async (c: NuvioClient, profile: number, provider: string): Promise<string> => (await serviceKeys(c, profile))[provider] ?? "";

/** Keeps the profile's key for one service in place of the one before, or takes it away with "". The others stay. */
export async function setServiceKey(c: NuvioClient, profile: number, provider: string, key: string, origin?: string): Promise<void> {
  const by = { p_profile_id: profile, ...(origin ? { p_origin_client_id: origin } : {}) };
  if (key) await c.rpc("sync_push_provider_credentials", { ...by, p_credentials: [{ provider, credential_json: { api_key: key } }] });
  else await c.rpc("sync_delete_provider_credentials", { ...by, p_provider: provider });
}

export interface AccountBackup {
  /** Nuvio's document, as it came. */
  document: Record<string, unknown>;
  /** How many rows of each kind it holds. */
  counts: Record<string, number>;
}

/**
 * Everything the account syncs, as Nuvio's own backup document: the one `import-account` restores on a self-hosted
 * server. PINs, sessions, tracker sign-ins and service keys are not in it. Addon and plugin addresses are, and those
 * often hold a personal key, so keep it encrypted.
 */
export async function exportAccount(c: NuvioClient): Promise<AccountBackup> {
  const document = await c.rpc<Record<string, unknown> | null>("sync_export_account_backup");
  const data = document?.data as Record<string, unknown> | undefined;
  if (!document || !data || !Array.isArray(data.profiles)) throw new Error("Nuvio sent a backup that cannot be read");
  return { document, counts: Object.fromEntries(Object.entries(data).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.length]] : []))) };
}
