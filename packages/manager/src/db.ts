import { DatabaseSync } from "node:sqlite";
import type { Vault } from "./vault.ts";

/** Each entry runs once, in order; `user_version` says how many have. Never edit one that has shipped: add another. */
const MIGRATIONS = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value BLOB NOT NULL) STRICT;
  CREATE TABLE members (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    lang TEXT NOT NULL CHECK (lang IN ('en', 'fr')),
    password TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_member ON sessions (member_id);
  -- member_id is set on a password reset for someone who already has a login.
  CREATE TABLE invites (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    member_id TEXT REFERENCES members (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    lang TEXT NOT NULL CHECK (lang IN ('en', 'fr')),
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE links (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    backend TEXT NOT NULL,
    user_id TEXT NOT NULL,
    session BLOB,
    created_at INTEGER NOT NULL,
    UNIQUE (backend, user_id)
  ) STRICT;
  CREATE TABLE grants (
    member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL CHECK (profile BETWEEN 1 AND 6),
    PRIMARY KEY (member_id, link_id, profile)
  ) STRICT;
  CREATE TABLE backups (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('manual', 'nightly')),
    counts TEXT NOT NULL,
    data BLOB NOT NULL
  ) STRICT;
  CREATE INDEX backups_link ON backups (link_id, created_at);
  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    who TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL
  ) STRICT;
  `,
  `
  -- Who a profile is for: rules can be given to a group.
  CREATE TABLE tags (
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL CHECK (profile BETWEEN 1 AND 6),
    tag TEXT NOT NULL CHECK (tag IN ('adults', 'kids', 'fr', 'en')),
    PRIMARY KEY (link_id, profile, tag)
  ) STRICT;
  -- One of: a profile (link_id and profile), a group (tag), or the whole family (neither). The body is sealed: it can
  -- hold an addon's address or a service key.
  CREATE TABLE rules (
    id TEXT PRIMARY KEY,
    link_id TEXT REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER CHECK (profile BETWEEN 1 AND 6),
    tag TEXT CHECK (tag IN ('adults', 'kids', 'fr', 'en')),
    mode TEXT NOT NULL CHECK (mode IN ('enforce', 'suggest', 'off')),
    body BLOB NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  -- Every write to a profile, with what it was before. \`lines\` is what people read; \`before\` and \`after\` are sealed.
  CREATE TABLE changes (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    profile_name TEXT NOT NULL,
    at INTEGER NOT NULL,
    who TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('rules', 'enforced', 'copy', 'undo', 'look')),
    status TEXT NOT NULL CHECK (status IN ('started', 'done', 'failed', 'not-kept')),
    sections TEXT NOT NULL,
    lines TEXT NOT NULL,
    before BLOB NOT NULL,
    after BLOB NOT NULL,
    undone_at INTEGER
  ) STRICT;
  CREATE INDEX changes_at ON changes (at);
  CREATE TABLE avatars (
    id TEXT PRIMARY KEY,
    member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('ready', 'waiting')),
    image BLOB NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  `,
  `
  -- The language and country a profile's collections are made for, as "fr-FR".
  CREATE TABLE locales (
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL CHECK (profile BETWEEN 1 AND 6),
    locale TEXT NOT NULL,
    details INTEGER NOT NULL CHECK (details IN (0, 1)),
    PRIMARY KEY (link_id, profile)
  ) STRICT;
  -- The address of each profile's addon: looked up by hash, written into profiles from the sealed copy.
  CREATE TABLE addon_tokens (
    token_hash TEXT PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL CHECK (profile BETWEEN 1 AND 6),
    token BLOB NOT NULL,
    UNIQUE (link_id, profile)
  ) STRICT;
  CREATE TABLE cache (key TEXT PRIMARY KEY, at INTEGER NOT NULL, value TEXT NOT NULL) STRICT;
  CREATE INDEX cache_at ON cache (at);
  -- Changes can now come from the collections page too. SQLite cannot widen a CHECK, so the table is made again.
  CREATE TABLE changes_new (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    profile_name TEXT NOT NULL,
    at INTEGER NOT NULL,
    who TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('rules', 'enforced', 'copy', 'undo', 'look', 'collections')),
    status TEXT NOT NULL CHECK (status IN ('started', 'done', 'failed', 'not-kept')),
    sections TEXT NOT NULL,
    lines TEXT NOT NULL,
    before BLOB NOT NULL,
    after BLOB NOT NULL,
    undone_at INTEGER
  ) STRICT;
  INSERT INTO changes_new SELECT id, link_id, profile, profile_name, at, who, reason, status, sections, lines, before, after, undone_at FROM changes ORDER BY rowid;
  DROP TABLE changes;
  ALTER TABLE changes_new RENAME TO changes;
  CREATE INDEX changes_at ON changes (at);
  `,
  `
  -- Secretary Edge (docs/edge.md): a profile's private address there, sealed.
  CREATE TABLE edge_tokens (
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    token BLOB NOT NULL,
    PRIMARY KEY (link_id, profile)
  ) STRICT;
  -- What each service had after the last history run, and the dates made up for the TV's ticks.
  CREATE TABLE history (
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    base TEXT NOT NULL,
    ticks TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (link_id, profile)
  ) STRICT;
  CREATE TABLE history_sent (
    id INTEGER PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    run INTEGER NOT NULL,
    part TEXT NOT NULL,
    entries TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  `,
  `
  -- A profile's private address for streams, sealed, and the settings its server was last told; none, and it is not open.
  CREATE TABLE stream_tokens (
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL CHECK (profile BETWEEN 1 AND 6),
    token BLOB NOT NULL,
    settings TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (link_id, profile)
  ) STRICT;
  -- Changes can now be about streams.
  CREATE TABLE changes_new (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    profile_name TEXT NOT NULL,
    at INTEGER NOT NULL,
    who TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('rules', 'enforced', 'copy', 'undo', 'look', 'collections', 'streams')),
    status TEXT NOT NULL CHECK (status IN ('started', 'done', 'failed', 'not-kept')),
    sections TEXT NOT NULL,
    lines TEXT NOT NULL,
    before BLOB NOT NULL,
    after BLOB NOT NULL,
    undone_at INTEGER
  ) STRICT;
  INSERT INTO changes_new SELECT id, link_id, profile, profile_name, at, who, reason, status, sections, lines, before, after, undone_at FROM changes ORDER BY rowid;
  DROP TABLE changes;
  ALTER TABLE changes_new RENAME TO changes;
  CREATE INDEX changes_at ON changes (at);
  `,
  `
  -- Changes can now be about the TV home.
  CREATE TABLE changes_new (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    profile_name TEXT NOT NULL,
    at INTEGER NOT NULL,
    who TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('rules', 'enforced', 'copy', 'undo', 'look', 'collections', 'streams', 'home')),
    status TEXT NOT NULL CHECK (status IN ('started', 'done', 'failed', 'not-kept')),
    sections TEXT NOT NULL,
    lines TEXT NOT NULL,
    before BLOB NOT NULL,
    after BLOB NOT NULL,
    undone_at INTEGER
  ) STRICT;
  INSERT INTO changes_new SELECT id, link_id, profile, profile_name, at, who, reason, status, sections, lines, before, after, undone_at FROM changes ORDER BY rowid;
  DROP TABLE changes;
  ALTER TABLE changes_new RENAME TO changes;
  CREATE INDEX changes_at ON changes (at);
  `,
  `
  -- Changes can now be about the Nuvio apps' settings.
  CREATE TABLE changes_new (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    profile_name TEXT NOT NULL,
    at INTEGER NOT NULL,
    who TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('rules', 'enforced', 'copy', 'undo', 'look', 'collections', 'streams', 'home', 'apps')),
    status TEXT NOT NULL CHECK (status IN ('started', 'done', 'failed', 'not-kept')),
    sections TEXT NOT NULL,
    lines TEXT NOT NULL,
    before BLOB NOT NULL,
    after BLOB NOT NULL,
    undone_at INTEGER
  ) STRICT;
  INSERT INTO changes_new SELECT id, link_id, profile, profile_name, at, who, reason, status, sections, lines, before, after, undone_at FROM changes ORDER BY rowid;
  DROP TABLE changes;
  ALTER TABLE changes_new RENAME TO changes;
  CREATE INDEX changes_at ON changes (at);
  `,
  `
  -- Changes can now be about a profile's YouTube channels.
  CREATE TABLE changes_new (
    id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    profile INTEGER NOT NULL,
    profile_name TEXT NOT NULL,
    at INTEGER NOT NULL,
    who TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('rules', 'enforced', 'copy', 'undo', 'look', 'collections', 'streams', 'home', 'apps', 'youtube')),
    status TEXT NOT NULL CHECK (status IN ('started', 'done', 'failed', 'not-kept')),
    sections TEXT NOT NULL,
    lines TEXT NOT NULL,
    before BLOB NOT NULL,
    after BLOB NOT NULL,
    undone_at INTEGER
  ) STRICT;
  INSERT INTO changes_new SELECT id, link_id, profile, profile_name, at, who, reason, status, sections, lines, before, after, undone_at FROM changes ORDER BY rowid;
  DROP TABLE changes;
  ALTER TABLE changes_new RENAME TO changes;
  CREATE INDEX changes_at ON changes (at);
  `,
];

export type Row = Record<string, unknown>;

/** Opens the database and brings it up to date. Throws when it was written with another MANAGER_SECRET. */
export function openDb(path: string, vault: Vault) {
  const raw = new DatabaseSync(path);
  raw.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");

  const db = {
    get: <T = Row>(sql: string, ...args: (string | number | null | Uint8Array)[]) => raw.prepare(sql).get(...args) as T | undefined,
    all: <T = Row>(sql: string, ...args: (string | number | null | Uint8Array)[]) => raw.prepare(sql).all(...args) as T[],
    /** How many rows changed. */
    run: (sql: string, ...args: (string | number | null | Uint8Array)[]) => Number(raw.prepare(sql).run(...args).changes),
    /** All or nothing. `fn` must not await. */
    tx<T>(fn: () => T): T {
      raw.exec("BEGIN IMMEDIATE");
      try {
        const out = fn();
        raw.exec("COMMIT");
        return out;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    },
    close: () => raw.close(),
  };

  const version = Number(db.get<{ user_version: number }>("PRAGMA user_version")?.user_version ?? 0);
  if (version > MIGRATIONS.length) throw new Error("This database was written by a newer version of the manager");
  MIGRATIONS.slice(version).forEach((sql, i) => db.tx(() => raw.exec(`${sql}; PRAGMA user_version = ${version + i + 1};`)));

  const check = db.get<{ value: Uint8Array }>("SELECT value FROM meta WHERE key = 'secret-check'");
  if (!check) db.run("INSERT INTO meta (key, value) VALUES ('secret-check', ?)", vault.seal("ok", "secret-check"));
  else {
    try {
      vault.open(check.value, "secret-check");
    } catch {
      db.close();
      throw new Error("MANAGER_SECRET is not the one this database was made with: put the old one back");
    }
  }
  return db;
}

export type Db = ReturnType<typeof openDb>;
