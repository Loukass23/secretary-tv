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

/** The services a profile has a key for (`mdblist`, `tmdb`, …), without the keys: they are dropped here. */
export async function credentialNames(c: NuvioClient, profile: number): Promise<string[]> {
  const rows = (await c.rpc<{ provider?: string; credential_json?: Record<string, unknown> }[] | null>("sync_pull_provider_credentials", { p_profile_id: profile })) ?? [];
  return rows.flatMap((r) => (r.provider && Object.values(r.credential_json ?? {}).some((v) => typeof v === "string" && v.trim()) ? [r.provider] : []));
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
