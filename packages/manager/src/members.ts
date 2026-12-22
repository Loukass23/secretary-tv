import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type { Db } from "./db.ts";

export type Role = "admin" | "member";
export type Lang = "en" | "fr";

export interface Member {
  id: string;
  username: string;
  name: string;
  role: Role;
  lang: Lang;
}

export interface Invite {
  id: string;
  name: string;
  role: Role;
  lang: Lang;
  /** Set when this is a new password for someone who already has a login. */
  memberId: string | null;
  expiresAt: number;
}

const DAY = 86_400_000;
export const SESSION_MS = 30 * DAY;
export const INVITE_MS = 7 * DAY;
export const PASSWORD_MIN = 10;
const PASSWORD_MAX = 200;
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** A mistake of the person asking; `code` is what the web app translates. */
export class Refused extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 502;
  readonly code: string;
  constructor(status: Refused["status"], code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) => scrypt(password.normalize("NFKC"), salt, 32, COST, (e, key) => (e ? fail(e) : ok(key))));

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await derive(password, salt)).toString("base64")}`;
}

async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(".").map((s) => Buffer.from(s, "base64"));
  return timingSafeEqual(await derive(password, salt), key);
}

/** Checked when the name is unknown, so both answers take as long and names cannot be guessed by the clock. */
const NOBODY = `${Buffer.alloc(16).toString("base64")}.${Buffer.alloc(32).toString("base64")}`;

/** Tokens are stored hashed: the database alone signs nobody in. */
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

const COLUMNS = "id, username, name, role, lang";
export const cleanName = (raw: unknown) => {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.length > 40) throw new Refused(400, "bad-name");
  return name;
};
const cleanPassword = (raw: unknown) => {
  if (typeof raw !== "string" || raw.length < PASSWORD_MIN || raw.length > PASSWORD_MAX) throw new Refused(400, "bad-password");
  return raw;
};
export const cleanLang = (raw: unknown): Lang => (raw === "fr" ? "fr" : "en");
const cleanRole = (raw: unknown): Role => {
  if (raw !== "admin" && raw !== "member") throw new Refused(400, "bad-role");
  return raw;
};

export function createMembers(db: Db, now: () => number = Date.now) {
  const byId = (id: string) => db.get<Member>(`SELECT ${COLUMNS} FROM members WHERE id = ?`, id);
  const admins = () => Number(db.get<{ n: number }>("SELECT count(*) n FROM members WHERE role = 'admin'")!.n);

  function openSession(memberId: string): string {
    const token = newToken();
    db.run("DELETE FROM sessions WHERE expires_at < ?", now());
    db.run("INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, ?)", hashToken(token), memberId, now() + SESSION_MS);
    return token;
  }

  function addInvite(i: { memberId: string | null; name: string; role: Role; lang: Lang }): { id: string; token: string } {
    const id = randomUUID();
    const token = newToken();
    db.run(
      "INSERT INTO invites (id, token_hash, member_id, name, role, lang, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, hashToken(token), i.memberId, i.name, i.role, i.lang, now() + INVITE_MS,
    );
    return { id, token };
  }

  const findInvite = (token: string) =>
    db.get<Invite>(
      "SELECT id, name, role, lang, member_id memberId, expires_at expiresAt FROM invites WHERE token_hash = ? AND expires_at > ?",
      hashToken(token), now(),
    );

  return {
    byId,
    list: () => db.all<Member>(`SELECT ${COLUMNS} FROM members ORDER BY created_at`),

    /** The link that makes the first admin, new at every start until someone uses it; null once there is one. */
    setupToken(): string | null {
      if (admins()) return null;
      return db.tx(() => {
        db.run("DELETE FROM invites WHERE member_id IS NULL");
        return addInvite({ memberId: null, name: "Admin", role: "admin", lang: "en" }).token;
      });
    },

    invite: (raw: { name?: unknown; role?: unknown; lang?: unknown }) =>
      addInvite({ memberId: null, name: cleanName(raw.name), role: cleanRole(raw.role), lang: cleanLang(raw.lang) }),
    invites: () =>
      db.all<Invite>("SELECT id, name, role, lang, member_id memberId, expires_at expiresAt FROM invites WHERE expires_at > ? ORDER BY expires_at", now()),
    cancelInvite: (id: string) => db.run("DELETE FROM invites WHERE id = ?", id) > 0,
    /** A link that lets a member choose a new password; an older one stops working. */
    resetLink(id: string): string {
      const m = byId(id);
      if (!m) throw new Refused(404, "not-found");
      return db.tx(() => {
        db.run("DELETE FROM invites WHERE member_id = ?", id);
        return addInvite({ memberId: id, name: m.name, role: m.role, lang: m.lang }).token;
      });
    },

    readInvite(token: string): { name: string; lang: Lang; username: string | null } {
      const i = findInvite(token);
      if (!i) throw new Refused(404, "invite-gone");
      return { name: i.name, lang: i.lang, username: i.memberId ? (byId(i.memberId)?.username ?? null) : null };
    },

    /** Uses an invite once: makes the login (or changes its password) and signs in. */
    async accept(token: string, raw: { name?: unknown; username?: unknown; password?: unknown; lang?: unknown }): Promise<{ member: Member; session: string }> {
      if (!findInvite(token)) throw new Refused(404, "invite-gone");
      const password = await hashPassword(cleanPassword(raw.password));
      return db.tx(() => {
        // Read again: another tab may have used it while the password was hashed.
        const i = findInvite(token);
        if (!i) throw new Refused(404, "invite-gone");
        let id = i.memberId;
        if (id) {
          db.run("UPDATE members SET password = ? WHERE id = ?", password, id);
          db.run("DELETE FROM sessions WHERE member_id = ?", id);
        } else {
          const username = typeof raw.username === "string" ? raw.username.trim().toLowerCase() : "";
          if (!/^[a-z0-9][a-z0-9._-]{1,29}$/.test(username)) throw new Refused(400, "bad-username");
          if (db.get("SELECT 1 FROM members WHERE username = ?", username)) throw new Refused(409, "username-taken");
          id = randomUUID();
          db.run(
            "INSERT INTO members (id, username, name, role, lang, password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            id, username, cleanName(raw.name ?? i.name), i.role, cleanLang(raw.lang ?? i.lang), password, now(),
          );
        }
        db.run("DELETE FROM invites WHERE id = ?", i.id);
        return { member: byId(id)!, session: openSession(id) };
      });
    },

    async signIn(username: unknown, password: unknown): Promise<{ member: Member; session: string }> {
      const name = typeof username === "string" ? username.trim().toLowerCase() : "";
      const row = db.get<{ id: string; password: string }>("SELECT id, password FROM members WHERE username = ?", name);
      const ok = await passwordMatches(typeof password === "string" ? password.slice(0, PASSWORD_MAX) : "", row?.password ?? NOBODY);
      const member = row && ok ? byId(row.id) : undefined;
      if (!member) throw new Refused(401, "wrong-login");
      return { member, session: openSession(member.id) };
    },

    signedIn: (token: string): Member | undefined =>
      db.get<Member>(
        `SELECT ${COLUMNS.split(", ").map((c) => `m.${c}`).join(", ")} FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ? AND s.expires_at > ?`,
        hashToken(token), now(),
      ),
    signOut: (token: string) => void db.run("DELETE FROM sessions WHERE token_hash = ?", hashToken(token)),

    /** Changes the member's own name or language. */
    update(id: string, raw: { name?: unknown; lang?: unknown }): Member {
      if (raw.name !== undefined) db.run("UPDATE members SET name = ? WHERE id = ?", cleanName(raw.name), id);
      if (raw.lang !== undefined) db.run("UPDATE members SET lang = ? WHERE id = ?", cleanLang(raw.lang), id);
      return byId(id)!;
    },
    /** A new password signs every device out; the answer is a session for the one that asked. */
    async changePassword(id: string, current: unknown, next: unknown): Promise<string> {
      const row = db.get<{ password: string }>("SELECT password FROM members WHERE id = ?", id);
      if (!row || !(await passwordMatches(typeof current === "string" ? current.slice(0, PASSWORD_MAX) : "", row.password))) throw new Refused(400, "wrong-password");
      const password = await hashPassword(cleanPassword(next));
      return db.tx(() => {
        db.run("UPDATE members SET password = ? WHERE id = ?", password, id);
        db.run("DELETE FROM sessions WHERE member_id = ?", id);
        return openSession(id);
      });
    },

    remove(id: string): Member {
      return db.tx(() => {
        const m = byId(id);
        if (!m) throw new Refused(404, "not-found");
        if (m.role === "admin" && admins() === 1) throw new Refused(409, "last-admin");
        db.run("DELETE FROM members WHERE id = ?", id);
        return m;
      });
    },
  };
}

export type Members = ReturnType<typeof createMembers>;
