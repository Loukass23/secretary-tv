// One of these for each TV (a Durable Object): it knows the TV's key and its phones' keys, as hashes, and passes what a
// phone asks to the TV and what the TV tells to its phones. It keeps nothing of what is said. It sleeps between messages,
// so what it must remember is in the storage or on the sockets.
import { type Env, type ObjectState, pingPong, type Socket, socketPair, upgraded } from "./cf.ts";
import { CLOSE, type FromTv, isKey, MESSAGE_MAX, OFFER_MS, type PhoneInfo, PHONES_MAX, randomKey, readAsked, type ToPhone, type ToTv } from "./protocol.ts";

interface Phone {
  hash: string;
  name: string;
  at: number;
}
/** On a socket: whose it is, once it said hello. */
type Who = { role: "new"; tv?: string } | { role: "tv"; tv: string } | { role: "phone"; id: string };

/** A TV nobody used for this long is forgotten; its phones pair again. */
const UNUSED_MS = 200 * 86_400_000;
/** Messages a socket may send at once, and how many more each second. */
const BURST = 60;
const PER_SECOND = 20;
const SOCKETS_MAX = 24;
/** Wrong codes, in a row, before the offer is withdrawn. */
const TRIES = 5;

export async function hashOf(key: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const cleanName = (v: unknown, or: string) => (typeof v === "string" && v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 40)) || or;
const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export class TvLink {
  private readonly state: ObjectState;
  private readonly env: Pick<Env, "CODES">;
  private readonly now: () => number;
  private readonly spent = new WeakMap<Socket, { left: number; at: number }>();

  constructor(state: ObjectState, env: Pick<Env, "CODES">, now: () => number = Date.now) {
    this.state = state;
    this.env = env;
    this.now = now;
    try {
      state.setWebSocketAutoResponse(pingPong());
    } catch {
      // Not on Workers (the tests).
    }
  }

  async fetch(req: Request): Promise<Response> {
    const { pathname: path, searchParams } = new URL(req.url);
    if (path === "/pair" && req.method === "POST") return this.pair(await req.json().catch(() => null));
    if (path !== "/ws" || req.headers.get("upgrade")?.toLowerCase() !== "websocket") return json(404, { error: "not-found" });
    if (this.state.getWebSockets().length >= SOCKETS_MAX) return json(429, { error: "busy" });
    const [client, server] = socketPair();
    this.accept(server, searchParams.get("tv") ?? "");
    return upgraded(client);
  }

  accept(ws: Socket, tv: string): void {
    this.state.acceptWebSocket(ws);
    ws.serializeAttachment({ role: "new", tv } satisfies Who);
  }

  /** A phone with the code the TV shows gets a key of its own. The code is spent, whoever used it. */
  private async pair(raw: unknown): Promise<Response> {
    const { code, name } = (raw ?? {}) as { code?: unknown; name?: unknown };
    const offer = await this.state.storage.get<{ hash: string; until: number; tries: number }>("offer");
    if (!offer || offer.until <= this.now()) return json(410, { error: "expired" });
    if (!isKey(code) || (await hashOf(code)) !== offer.hash) {
      if (offer.tries + 1 >= TRIES) await this.state.storage.delete("offer");
      else await this.state.storage.put("offer", { ...offer, tries: offer.tries + 1 });
      return json(403, { error: "expired" });
    }
    const phones = await this.phones();
    if (Object.keys(phones).length >= PHONES_MAX) return json(409, { error: "full" });
    await this.state.storage.delete("offer");
    const [id, key] = [randomKey(), randomKey()];
    phones[id] = { hash: await hashOf(key), name: cleanName(name, "Phone"), at: this.now() };
    await this.state.storage.put("phones", phones);
    await this.tellPhones(phones);
    return json(200, { phone: id, key, tv: (await this.state.storage.get<{ name: string }>("tv"))?.name ?? "TV" });
  }

  async webSocketMessage(ws: Socket, data: string | ArrayBuffer): Promise<void> {
    if (typeof data !== "string" || data.length > MESSAGE_MAX) return ws.close(CLOSE.bad, "too long");
    if (!this.mayTalk(ws)) return ws.close(CLOSE.busy, "too much at once");
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(data) as Record<string, unknown>;
      if (!m || typeof m !== "object") throw 0;
    } catch {
      return ws.close(CLOSE.bad, "not understood");
    }
    const who = ws.deserializeAttachment() as Who;
    if (who.role === "new") return this.hello(ws, m, who.tv ?? "");
    if (who.role === "tv") return this.fromTv(ws, m as unknown as FromTv, who.tv);
    const asked = readAsked(m.m);
    if (!asked) return;
    const tv = this.tv();
    if (tv) this.send(tv, { from: who.id, m: asked } satisfies ToTv);
    else this.send(ws, { m: { say: "done", n: asked.n, ok: false, why: "away" } } satisfies ToPhone);
  }

  async webSocketClose(ws: Socket): Promise<void> {
    await this.left(ws);
  }
  async webSocketError(ws: Socket): Promise<void> {
    await this.left(ws);
  }

  async alarm(): Promise<void> {
    const seen = (await this.state.storage.get<number>("seen")) ?? 0;
    if (this.now() - seen < UNUSED_MS) return this.state.storage.setAlarm(seen + UNUSED_MS);
    await this.state.storage.deleteAll();
  }

  private async hello(ws: Socket, m: Record<string, unknown>, id: string): Promise<void> {
    if (!isKey(m.key)) return ws.close(CLOSE.bad, "no key");
    const hash = await hashOf(m.key);
    if (m.hello === "tv") {
      const known = await this.state.storage.get<{ hash: string; name: string }>("tv");
      // The first to come with this id is its TV: the id is random, so nobody else can know it.
      if (known && known.hash !== hash) return ws.close(CLOSE.unknown, "another TV");
      const name = cleanName(m.name, "TV");
      if (known?.name !== name) await this.state.storage.put("tv", { hash, name });
      const before = this.tv();
      ws.serializeAttachment({ role: "tv", tv: id } satisfies Who);
      before?.close(CLOSE.replaced, "connected again");
      await this.seen();
      await this.tellPhones(await this.phones());
      this.toPhones({ tv: { name, here: true } });
      return;
    }
    const mine = m.phone;
    const phone = typeof mine === "string" ? (await this.phones())[mine] : undefined;
    if (m.hello !== "phone" || !phone || phone.hash !== hash) return ws.close(CLOSE.unknown, "not paired");
    for (const old of this.sockets((w) => w.role === "phone" && w.id === mine)) old.close(CLOSE.replaced, "connected again");
    ws.serializeAttachment({ role: "phone", id: mine as string } satisfies Who);
    const tv = await this.state.storage.get<{ name: string }>("tv");
    this.send(ws, { tv: { name: tv?.name ?? "TV", here: Boolean(this.tv()) } } satisfies ToPhone);
    // The TV answers a phone that has come with what it shows.
    await this.tellPhones(await this.phones());
  }

  private async fromTv(ws: Socket, m: FromTv, tv: string): Promise<void> {
    if ("offer" in m) {
      const code = randomKey();
      const until = this.now() + OFFER_MS;
      await this.state.storage.put("offer", { hash: await hashOf(code), until, tries: 0 });
      const codes = this.env.CODES.get(this.env.CODES.idFromName("codes"));
      const { short } = (await (await codes.fetch(new Request("https://codes/keep", { method: "POST", body: JSON.stringify({ tv, code, until }) }))).json()) as { short: string };
      return this.send(ws, { offer: code, short, until } satisfies ToTv);
    }
    if ("drop" in m) {
      const phones = await this.phones();
      delete phones[String(m.drop)];
      await this.state.storage.put("phones", phones);
      for (const s of this.sockets((w) => w.role === "phone" && w.id === m.drop)) s.close(CLOSE.unknown, "removed");
      return this.tellPhones(phones);
    }
    if (!("m" in m)) return;
    this.toPhones({ m: m.m }, typeof m.to === "string" ? m.to : undefined);
  }

  private async left(ws: Socket): Promise<void> {
    const who = ws.deserializeAttachment() as Who | null;
    ws.serializeAttachment({ role: "new" } satisfies Who);
    if (who?.role === "tv" && !this.tv()) {
      const tv = await this.state.storage.get<{ name: string }>("tv");
      this.toPhones({ tv: { name: tv?.name ?? "TV", here: false } });
    }
    if (who?.role === "phone") await this.tellPhones(await this.phones());
  }

  private readonly phones = async () => (await this.state.storage.get<Record<string, Phone>>("phones")) ?? {};

  /** Once a day is enough to know that somebody still uses it. */
  private async seen(): Promise<void> {
    const last = (await this.state.storage.get<number>("seen")) ?? 0;
    if (this.now() - last < 86_400_000) return;
    await this.state.storage.put("seen", this.now());
    await this.state.storage.setAlarm(this.now() + UNUSED_MS);
  }

  private sockets(pick: (w: Who) => boolean): Socket[] {
    return this.state.getWebSockets().filter((s) => pick((s.deserializeAttachment() as Who | null) ?? { role: "new" }));
  }
  private tv = (): Socket | undefined => this.sockets((w) => w.role === "tv")[0];

  private async tellPhones(phones: Record<string, Phone>): Promise<void> {
    const tv = this.tv();
    if (!tv) return;
    const here = new Set(this.sockets((w) => w.role === "phone").map((s) => (s.deserializeAttachment() as { id: string }).id));
    const list = Object.entries(phones).map(([id, p]): PhoneInfo => ({ id, name: p.name, at: p.at, here: here.has(id) }));
    this.send(tv, { phones: list } satisfies ToTv);
  }

  private toPhones(m: ToPhone, only?: string): void {
    for (const s of this.sockets((w) => w.role === "phone" && (!only || w.id === only))) this.send(s, m);
  }

  private send(ws: Socket, m: unknown): void {
    try {
      ws.send(JSON.stringify(m));
    } catch {
      // Closed meanwhile.
    }
  }

  private mayTalk(ws: Socket): boolean {
    const t = this.now();
    const was = this.spent.get(ws) ?? { left: BURST, at: t };
    const left = Math.min(BURST, was.left + ((t - was.at) / 1000) * PER_SECOND) - 1;
    this.spent.set(ws, { left, at: t });
    return left >= 0;
  }
}
