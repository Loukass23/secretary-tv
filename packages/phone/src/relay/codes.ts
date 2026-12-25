// The short codes: a TV shows eight letters beside its QR code, for a phone that types them instead of scanning. One
// object holds those of all TVs for their ten minutes. What it gives back is what the QR code holds; the TV's own object
// still decides whether that pairs.
import type { ObjectState } from "./cf.ts";
import { randomKey, readShort, SHORT } from "./protocol.ts";

interface Kept {
  tv: string;
  code: string;
  until: number;
}
/** Tries a minute, by everybody together: there are 10^12 codes. */
const TRIES = 60;

export class Codes {
  private readonly state: Pick<ObjectState, "storage">;
  private readonly now: () => number;
  private tries = { left: TRIES, at: 0 };

  constructor(state: Pick<ObjectState, "storage">, _env?: unknown, now: () => number = Date.now) {
    this.state = state;
    this.now = now;
  }

  async fetch(req: Request): Promise<Response> {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    // Only a TV's object asks for this one: the Worker has no way to it.
    if (new URL(req.url).pathname === "/keep") return Response.json({ short: await this.keep(body as unknown as Kept) });
    const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
    if (this.now() - this.tries.at > 60_000) this.tries = { left: TRIES, at: this.now() };
    if (--this.tries.left < 0) return no(429, "busy");
    const short = readShort(String(body?.short ?? ""));
    const hit = short ? await this.state.storage.get<Kept>(short) : undefined;
    if (!short || !hit || hit.until <= this.now()) return no(404, "expired");
    await this.state.storage.delete(short);
    return Response.json({ tv: hit.tv, code: hit.code }, { headers: { "cache-control": "no-store" } });
  }

  private async keep({ tv, code, until }: Kept): Promise<string> {
    // The TV's last one goes with those that ran out.
    for (const [k, v] of await this.state.storage.list<Kept>()) if (v.until <= this.now() || v.tv === tv) await this.state.storage.delete(k);
    const short = randomKey(SHORT);
    await this.state.storage.put(short, { tv, code, until } satisfies Kept);
    return short;
  }
}
