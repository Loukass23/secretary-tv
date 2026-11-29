// Friends (docs/watch-party.md, "Friends"): each Nuvio profile has a friend code, derived from the profile with the
// Worker's secret, so it never changes and nothing about the account shows in it. One FriendBox Durable Object per code
// keeps the profile's card (name, colour, what it is watching), its friends' codes and the party invites sent to it.
// Adding a friend by code links both boxes; friends see each other's card and can invite each other to a party.
import type { DurableObjectStateLike } from "./cf.ts";
import { CODE_ALPHABET, cleanTitle, normalizeCode } from "./protocol.ts";

export const FRIEND_CODE_LENGTH = 8;
export const FRIENDS_MAX = 50;
export const INVITES_MAX = 5;
/** An invite older than this is dropped: the party it names has most likely ended. */
export const INVITE_TTL_MS = 6 * 3600_000;
/** A card synced within this long counts as online; its "watching" line is shown only then. */
export const ONLINE_MS = 3 * 60_000;

/** What a person typed, as a friend code (8 characters, shown as ABCD-EFGH), or null. */
export function normalizeFriendCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const c = raw.toUpperCase().replace(/[\s-]/g, "");
  return c.length === FRIEND_CODE_LENGTH && [...c].every((ch) => CODE_ALPHABET.includes(ch)) ? c : null;
}

export const showFriendCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

const enc = new TextEncoder();

/** The member's (`<account>:<profile>`) friend code: HMAC-SHA256 with the Worker's secret, read as code letters. */
export async function friendCode(secret: string, member: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`friend:${member}`)));
  const n = CODE_ALPHABET.length;
  let out = "";
  for (const b of bytes) {
    if (b >= 256 - (256 % n)) continue;
    out += CODE_ALPHABET[b % n];
    if (out.length === FRIEND_CODE_LENGTH) break;
  }
  return out;
}

export interface Watching {
  title: string;
  contentId?: string;
}

/** What friends see of a profile. */
export interface Card {
  name: string;
  color?: string;
  watching?: Watching;
  /** A party this profile is in (its room code), so a friend can join it. */
  room?: string;
  /** When the profile's TV last synced. */
  seen: number;
}

export interface Invite {
  from: string;
  name: string;
  room: string;
  title: string;
  at: number;
}

/** A friend as the TV lists them. */
export interface FriendView extends Card {
  code: string;
  online: boolean;
}

export interface FriendsAnswer {
  /** This profile's own friend code. */
  code: string;
  friends: FriendView[];
  invites: Invite[];
}

interface Box {
  card?: Card;
  friends: string[];
  invites: Invite[];
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

const cleanWatching = (v: unknown): Watching | undefined => {
  if (!v || typeof v !== "object") return undefined;
  const w = v as Record<string, unknown>;
  const title = cleanTitle(w.title);
  if (!title) return undefined;
  const contentId = typeof w.contentId === "string" && /^[\w:.-]{1,64}$/.test(w.contentId) ? w.contentId : undefined;
  return contentId ? { title, contentId } : { title };
};

const cleanColor = (v: unknown) => (typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : undefined);

/** A card as a friend sees it: "watching" and the room only while it is online. Pure. */
export function publicCard(card: Card | undefined, now: number): (Card & { online: boolean }) | null {
  if (!card) return null;
  const online = now - card.seen < ONLINE_MS;
  return { name: card.name, color: card.color, seen: card.seen, online, ...(online && card.watching ? { watching: card.watching } : {}), ...(online && card.room ? { room: card.room } : {}) };
}

export class FriendBox {
  private readonly state: DurableObjectStateLike;
  private readonly now: () => number;

  constructor(state: DurableObjectStateLike, _env?: unknown, now: () => number = Date.now) {
    this.state = state;
    this.now = now;
  }

  private async load(): Promise<Box> {
    const b = await this.state.storage.get<Box>("box");
    const now = this.now();
    return { card: b?.card, friends: b?.friends ?? [], invites: (b?.invites ?? []).filter((i) => now - i.at < INVITE_TTL_MS) };
  }

  private save(b: Box) {
    return this.state.storage.put("box", b);
  }

  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    const body = req.method === "POST" ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};
    const b = await this.load();
    const now = this.now();
    switch (path) {
      // The profile's own TV: its card now, and what it has (friends' codes, invites).
      case "/me": {
        const name = cleanTitle(body.name).slice(0, 40) || "Friend";
        const room = typeof body.room === "string" ? normalizeCode(body.room) ?? undefined : undefined;
        b.card = { name, color: cleanColor(body.color), watching: cleanWatching(body.watching), room, seen: now };
        const before = typeof body.seenInvites === "number" ? body.seenInvites : 0;
        b.invites = b.invites.filter((i) => i.at > before);
        await this.save(b);
        return json(200, { friends: b.friends, invites: b.invites });
      }
      case "/card":
        return b.card ? json(200, publicCard(b.card, now)) : json(404, { error: "no such friend" });
      case "/link": {
        const code = normalizeFriendCode(body.code);
        if (!code) return json(400, { error: "code" });
        if (!b.friends.includes(code)) {
          if (b.friends.length >= FRIENDS_MAX) return json(409, { error: "too many friends" });
          b.friends.push(code);
          await this.save(b);
        }
        return json(200, { ok: true });
      }
      case "/unlink": {
        const code = normalizeFriendCode(body.code);
        b.friends = b.friends.filter((f) => f !== code);
        b.invites = b.invites.filter((i) => i.from !== code);
        await this.save(b);
        return json(200, { ok: true });
      }
      case "/has":
        return json(200, { friend: b.friends.includes(String(body.code)) });
      case "/invite": {
        const from = normalizeFriendCode(body.from);
        const room = typeof body.room === "string" ? normalizeCode(body.room) : null;
        if (!from || !room || !b.friends.includes(from)) return json(403, { error: "not a friend" });
        const invite: Invite = { from, name: cleanTitle(body.name).slice(0, 40) || "A friend", room, title: cleanTitle(body.title), at: now };
        b.invites = [invite, ...b.invites.filter((i) => i.from !== from)].slice(0, INVITES_MAX);
        await this.save(b);
        return json(200, { ok: true });
      }
    }
    return json(404, { error: "not found" });
  }
}
