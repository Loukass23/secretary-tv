import { randomBytes } from "node:crypto";
import type { Db } from "./db.ts";
import { Refused } from "./members.ts";
import type { Vault } from "./vault.ts";

// The Workers the manager hands profiles' private addresses to: how to call them, and the addresses' tokens.

export interface At {
  linkId: string;
  profile: number;
}

/** `codes`: what to tell the admin when it is not set up, does not answer, or refuses the key. */
export function createRemote({ url, key, codes, fetch: f }: { url: string; key: string; codes: { none: string; down: string; key: string }; fetch: typeof fetch }) {
  const ready = Boolean(url && key);
  async function ask<T>(path: string, init?: RequestInit): Promise<T> {
    if (!ready) throw new Refused(409, codes.none);
    let res: Response;
    try {
      res = await f(`${url}${path}`, init);
    } catch {
      throw new Refused(502, codes.down);
    }
    if (!res.ok) throw new Refused(502, res.status === 401 ? codes.key : codes.down);
    return (await res.json()) as T;
  }
  return {
    ready,
    ask,
    admin: <T>(path: string, body?: unknown) => ask<T>(`/admin/${path}`, { headers: { authorization: `Bearer ${key}` }, ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) }),
  };
}

/** A sealed token for each profile, in a table of its own. */
export function createTokens({ db, vault, table, context }: { db: Db; vault: Vault; table: "edge_tokens" | "stream_tokens"; context: string }) {
  const sealedAs = (at: At) => `${context}:${at.linkId}:${at.profile}`;
  const of = (at: At): string | undefined => {
    const row = db.get<{ token: Uint8Array }>(`SELECT token FROM ${table} WHERE link_id = ? AND profile = ?`, at.linkId, at.profile);
    return row && vault.open(row.token, sealedAs(at)).toString();
  };
  return {
    of,
    /** The profile's token, made the first time it is asked for. */
    for(at: At): string {
      const kept = of(at);
      if (kept) return kept;
      const token = randomBytes(24).toString("base64url");
      db.run(`INSERT INTO ${table} (link_id, profile, token) VALUES (?, ?, ?)`, at.linkId, at.profile, vault.seal(token, sealedAs(at)));
      return token;
    },
    drop: (at: At): void => void db.run(`DELETE FROM ${table} WHERE link_id = ? AND profile = ?`, at.linkId, at.profile),
  };
}
