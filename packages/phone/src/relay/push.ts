// Waking a phone (Web Push, RFC 8030 and 8292). Nothing is said in it: the phone comes and fetches the text itself, so what
// passes through Google, Apple or Mozilla is only that there is something. The key that signs is made here the first time
// and never leaves this object.
import type { ObjectState } from "./cf.ts";

/** The places browsers give out to reach them. No other is ever called. */
const PUSHERS = /^(?:fcm\.googleapis\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*push\.apple\.com|(?:[\w-]+\.)*notify\.windows\.com)$/;
export function isPusher(address: unknown): address is string {
  if (typeof address !== "string" || address.length > 1000) return false;
  try {
    const u = new URL(address);
    return u.protocol === "https:" && !u.port && !u.username && PUSHERS.test(u.hostname);
  } catch {
    return false;
  }
}

export const b64url = (data: ArrayBuffer | Uint8Array | string): string => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data as ArrayBuffer);
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const EC = { name: "ECDSA", namedCurve: "P-256" } as const;
const TOKEN_S = 12 * 3600;
interface Pair {
  secret: JsonWebKey;
  open: string;
}

/** One for the whole site: phones only take messages signed with the key they were given. */
export class Signer {
  private readonly state: Pick<ObjectState, "storage">;
  private readonly now: () => number;
  /** Once, however many ask at the same moment. */
  private pair: Promise<Pair> | null = null;

  constructor(state: Pick<ObjectState, "storage">, _env?: unknown, now: () => number = Date.now) {
    this.state = state;
    this.now = now;
  }

  private keys(): Promise<Pair> {
    this.pair ??= (async () => {
      const kept = await this.state.storage.get<Pair>("pair");
      if (kept) return kept;
      const made = (await crypto.subtle.generateKey(EC, true, ["sign", "verify"])) as CryptoKeyPair;
      const pair = { secret: await crypto.subtle.exportKey("jwk", made.privateKey), open: b64url((await crypto.subtle.exportKey("raw", made.publicKey)) as ArrayBuffer) };
      await this.state.storage.put("pair", pair);
      return pair;
    })();
    this.pair.catch(() => (this.pair = null));
    return this.pair;
  }

  /** `/key` is for phones; `/token` is asked by a bell only (bell.ts), as the Worker has no way to it. */
  async fetch(req: Request): Promise<Response> {
    const { secret, open } = await this.keys();
    if (new URL(req.url).pathname !== "/token") return Response.json({ key: open }, { headers: { "cache-control": "no-store" } });
    const { aud, sub } = (await req.json()) as { aud: string; sub: string };
    const said = `${b64url(JSON.stringify({ typ: "JWT", alg: "ES256" }))}.${b64url(JSON.stringify({ aud, exp: Math.floor(this.now() / 1000) + TOKEN_S, sub }))}`;
    const key = await crypto.subtle.importKey("jwk", secret, EC, false, ["sign"]);
    const signed = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(said));
    return Response.json({ authorization: `vapid t=${said}.${b64url(signed)}, k=${open}` });
  }
}

/** A phone that is off hears of it when it is back within three days, and once: a newer message takes the place of one that waits. */
const TTL_S = String(3 * 86_400);
/** "gone": the phone no longer takes any. "later": try again. */
export type Pushed = "ok" | "gone" | "later";
export async function push(address: string, authorization: string, f: typeof fetch = fetch): Promise<Pushed> {
  const res = await f(address, { method: "POST", headers: { authorization, ttl: TTL_S, topic: "episodes", urgency: "normal", "content-length": "0" }, signal: AbortSignal.timeout(10_000), redirect: "manual" }).catch(() => null);
  if (res?.ok) return "ok";
  // 403: the address was given out for another key.
  return res && [400, 403, 404, 410].includes(res.status) ? "gone" : "later";
}
