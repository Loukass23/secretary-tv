import { type Cache, MAX_AGE } from "@secretary/meta";
import type { Db } from "./db.ts";

const ROWS_MAX = 60_000;

/** What TMDB and TheTVDB answered, in the database: a restart does not ask for everything again. */
export function createDbCache(db: Db, now: () => number = Date.now): Cache & { prune(): void } {
  return {
    get(key) {
      const r = db.get<{ at: number; value: string }>("SELECT at, value FROM cache WHERE key = ?", key);
      return r && { at: r.at, value: JSON.parse(r.value) as unknown };
    },
    set: (key, value) => void db.run("INSERT INTO cache (key, at, value) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET at = excluded.at, value = excluded.value", key, now(), JSON.stringify(value) ?? "null"),
    prune() {
      db.run("DELETE FROM cache WHERE at < ?", now() - MAX_AGE);
      db.run("DELETE FROM cache WHERE key IN (SELECT key FROM cache ORDER BY at DESC LIMIT -1 OFFSET ?)", ROWS_MAX);
    },
  };
}
