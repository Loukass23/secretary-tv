/** Who an address belongs to. The lists are the same for everyone but in language; two of them are someone's own. */
export interface Tenant {
  id: string;
  /** Whose watchlist and shows in progress; none, and those two lists are empty. */
  mdblist: string;
  /** As TMDB names it: `fr-FR`. */
  language: string;
  region: string;
}

interface Sql {
  exec(q: string, ...args: (string | number)[]): { toArray(): Record<string, unknown>[] };
}

export async function hashOf(token: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The profiles the manager set up. An address is kept as a hash: reading this table opens nothing. */
export function createTenants(sql: Sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, mdblist TEXT NOT NULL, language TEXT NOT NULL, region TEXT NOT NULL)");
  return {
    async byToken(token: string): Promise<Tenant | undefined> {
      return sql.exec("SELECT id, mdblist, language, region FROM tenants WHERE token = ?", await hashOf(token)).toArray()[0] as unknown as Tenant | undefined;
    },
    /** Another token for the same id ends the old address. */
    async put(raw: Partial<Tenant> & { token?: unknown }): Promise<Tenant> {
      const { id, token, mdblist = "", language, region } = raw;
      if (typeof id !== "string" || !/^[\w:-]{3,100}$/.test(id) || typeof token !== "string" || !/^[\w-]{24,64}$/.test(token)) throw new Error("not a profile");
      if (typeof mdblist !== "string" || mdblist.length > 200 || !/^[a-z]{2}-[A-Z]{2}$/.test(language ?? "") || !/^[A-Z]{2}$/.test(region ?? "")) throw new Error("not a profile's settings");
      sql.exec(
        "INSERT INTO tenants (id, token, mdblist, language, region) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET token = excluded.token, mdblist = excluded.mdblist, language = excluded.language, region = excluded.region",
        id, await hashOf(token), mdblist, language!, region!,
      );
      return { id, mdblist: mdblist ? "set" : "", language: language!, region: region! };
    },
    remove: (id: string): void => void sql.exec("DELETE FROM tenants WHERE id = ?", id),
  };
}
