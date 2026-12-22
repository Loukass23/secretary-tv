import { randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { exportAccount } from "@secretary/nuvio";
import type { Db } from "./db.ts";
import type { Links } from "./links.ts";
import { Refused } from "./members.ts";
import type { Vault } from "./vault.ts";

export interface Backup {
  id: string;
  createdAt: number;
  kind: "manual" | "nightly";
  counts: Record<string, number>;
  /** Bytes in the database, compressed and encrypted. */
  size: number;
}

/** Nightly backups kept for an account; the ones made by hand stay until deleted. */
export const NIGHTLY_KEPT = 14;
const DUE_MS = 23 * 3600_000;
const RETRY_MS = 6 * 3600_000;

export function createBackups({ db, vault, links, now = Date.now }: { db: Db; vault: Vault; links: Links; now?: () => number }) {
  const running = new Map<string, Promise<Backup>>();
  const failedAt = new Map<string, number>();

  const list = (linkId: string): Backup[] =>
    db
      .all<Omit<Backup, "counts"> & { counts: string }>("SELECT id, created_at createdAt, kind, counts, length(data) size FROM backups WHERE link_id = ? ORDER BY created_at DESC, id", linkId)
      .map((b) => ({ ...b, counts: JSON.parse(b.counts) as Record<string, number> }));

  async function make(linkId: string, kind: Backup["kind"]): Promise<Backup> {
    const c = links.client(linkId);
    if (!c.session.signedIn()) throw new Refused(409, "signed-out");
    let backup;
    try {
      backup = await exportAccount(c);
    } catch {
      throw c.session.signedIn() ? new Refused(502, "nuvio") : new Refused(409, "signed-out");
    }
    const id = randomUUID();
    const data = vault.seal(gzipSync(JSON.stringify(backup.document)), `backup:${id}`);
    const createdAt = now();
    db.tx(() => {
      db.run("INSERT INTO backups (id, link_id, created_at, kind, counts, data) VALUES (?, ?, ?, ?, ?, ?)", id, linkId, createdAt, kind, JSON.stringify(backup.counts), data);
      db.run(
        "DELETE FROM backups WHERE link_id = ? AND kind = 'nightly' AND id NOT IN (SELECT id FROM backups WHERE link_id = ? AND kind = 'nightly' ORDER BY created_at DESC, id LIMIT ?)",
        linkId, linkId, NIGHTLY_KEPT,
      );
    });
    return { id, createdAt, kind, counts: backup.counts, size: data.length };
  }

  /** One at a time per account: a second request gets the one under way. */
  function run(linkId: string, kind: Backup["kind"] = "manual"): Promise<Backup> {
    const now_ = running.get(linkId);
    if (now_) return now_;
    const p = make(linkId, kind).finally(() => running.delete(linkId));
    running.set(linkId, p);
    return p;
  }

  return {
    list,
    run,
    /** Nuvio's own backup document, as `import-account` and the official dashboard read it. */
    read(linkId: string, id: string): { createdAt: number; json: Buffer } {
      const b = db.get<{ created_at: number; data: Uint8Array }>("SELECT created_at, data FROM backups WHERE id = ? AND link_id = ?", id, linkId);
      if (!b) throw new Refused(404, "not-found");
      return { createdAt: b.created_at, json: gunzipSync(vault.open(b.data, `backup:${id}`)) };
    },
    remove(linkId: string, id: string): void {
      if (!db.run("DELETE FROM backups WHERE id = ? AND link_id = ?", id, linkId)) throw new Refused(404, "not-found");
    },
    /** Backs up every linked account whose last backup is a day old. Called every hour; a failure waits six. */
    async nightly(failed: (label: string) => void = () => {}): Promise<void> {
      for (const link of links.list()) {
        if (!links.client(link.id).session.signedIn()) continue;
        if (now() - (list(link.id)[0]?.createdAt ?? 0) < DUE_MS || now() - (failedAt.get(link.id) ?? 0) < RETRY_MS) continue;
        try {
          await run(link.id, "nightly");
          failedAt.delete(link.id);
        } catch {
          failedAt.set(link.id, now());
          failed(link.label);
        }
      }
    },
  };
}

export type Backups = ReturnType<typeof createBackups>;
