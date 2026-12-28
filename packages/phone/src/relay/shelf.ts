// One of these for each profile that has lists of its own (a Durable Object): it keeps the lists and answers as an addon, at
// an address nobody can guess. It does not know whose they are. The profile's settings on Nuvio have the original.
import type { Env, ObjectState } from "./cf.ts";
import { hashOf } from "./link.ts";
import { isKey } from "./protocol.ts";
import { BODY_MAX, LIST_TYPES, type ListType, manifestOf, metasOf, readShelf, type Shelf as Lists } from "./shelf-format.ts";

/** Lists no TV and no phone asked for in this time are forgotten; the phone puts them back when it is used again. */
const UNUSED_MS = 400 * 86_400_000;
const DAY = 86_400_000;

const open = { "access-control-allow-origin": "*", "cache-control": "no-cache" };
const no = (status: number, error: string) => Response.json({ error }, { status, headers: { ...open, "cache-control": "no-store" } });

export class Shelf {
  private readonly state: Pick<ObjectState, "storage">;
  private readonly env: Pick<Env, "CODES">;
  private readonly now: () => number;

  constructor(state: Pick<ObjectState, "storage">, env: Pick<Env, "CODES">, now: () => number = Date.now) {
    this.state = state;
    this.env = env;
    this.now = now;
  }

  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (req.method === "POST") return path === "/" ? this.keep(req) : no(404, "not-found");
    if (req.method !== "GET") return no(405, "not-found");
    const lists = await this.state.storage.get<Lists>("lists");
    if (!lists) return no(404, "not-found");
    await this.seen();
    if (path === "/manifest.json") return Response.json(manifestOf(lists), { headers: open });
    const m = /^\/catalog\/([a-z]+)\/([a-z2-9]{8})(?:\/[^/]*)?\.json$/.exec(path);
    const list = m && (LIST_TYPES as readonly string[]).includes(m[1]) ? lists.lists.find((l) => l.id === m[2]) : undefined;
    // A list that is gone is an empty one: a collection may still name it.
    return m ? Response.json({ metas: list ? metasOf(list, m[1] as ListType) : [] }, { headers: open }) : no(404, "not-found");
  }

  /** The first to come with this address owns it: the address is random, so nobody else can know it. */
  private async keep(req: Request): Promise<Response> {
    const key = req.headers.get("x-lists-key");
    if (!isKey(key)) return no(403, "no-key");
    const hash = await hashOf(key);
    const owner = await this.state.storage.get<string>("owner");
    if (owner && owner !== hash) return no(403, "no-key");
    const text = await req.text();
    if (text.length > BODY_MAX) return no(413, "too-much");
    let lists: Lists | null = null;
    try {
      lists = readShelf(JSON.parse(text));
    } catch {
      // Nonsense is refused as anything else that is no list.
    }
    if (!lists) return no(400, "not-lists");
    if (!owner) {
      const room = await this.env.CODES.get(this.env.CODES.idFromName("codes")).fetch(new Request("https://codes/room", { method: "POST", body: "{}" }));
      if (!room.ok) return no(429, "busy");
      await this.state.storage.put("owner", hash);
    }
    await this.state.storage.put("lists", lists);
    await this.seen();
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  }

  /** Once a day is enough to know that somebody still uses it. */
  private async seen(): Promise<void> {
    const last = (await this.state.storage.get<number>("seen")) ?? 0;
    if (this.now() - last < DAY) return;
    await this.state.storage.put("seen", this.now());
    await this.state.storage.setAlarm(this.now() + UNUSED_MS);
  }

  async alarm(): Promise<void> {
    const seen = (await this.state.storage.get<number>("seen")) ?? 0;
    if (this.now() - seen < UNUSED_MS) return this.state.storage.setAlarm(seen + UNUSED_MS);
    await this.state.storage.deleteAll();
  }
}
