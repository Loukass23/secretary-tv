// One of these for each phone and profile that wants to hear of new episodes (a Durable Object): it has the shows' ids, the
// hour and how to wake the phone, looks once a day at the public air dates, and wakes the phone when something came out. It
// does not know whose it is, nor what was watched.
import { episodesOf, freshOnes, isZone, type Mark, type News, nextAt, noteOf, type NoteLang } from "./airing.ts";
import type { Env, ObjectState } from "./cf.ts";
import { hashOf } from "./link.ts";
import { isKey } from "./protocol.ts";
import { isPusher, push } from "./push.ts";

export const SHOWS_MAX = 100;
/** Not renewed in this time, it is forgotten: an app that is opened renews it. */
const UNUSED_MS = 200 * 86_400_000;
/** Shows looked at in one go: a Worker may ask only so many addresses each time it wakes. */
const BATCH = 40;
const AT_ONCE = 6;
const AGAIN_MS = 10 * 60_000;
const TRIES = 3;
const TEST_MS = 10_000;
const DATES = "https://v3-cinemeta.strem.io";

export interface Wanted {
  push: string;
  shows: string[];
  hour: number;
  zone: string;
  lang: NoteLang;
}
interface Kept extends Wanted {
  /** Whom a pusher can turn to: the site itself. */
  site: string;
}
/** What the phone shows. `{tt…}` stands for a show's name: the phone has it in its own language, `names` as the catalog does. */
export interface Note {
  title: string;
  body: string;
  /** Where a tap goes, after the #. */
  to: string;
  show?: string;
  names: Record<string, string>;
}
interface Run {
  left: string[];
  news: (News & { id: string; known: string })[];
}

/** What a phone wants, checked part by part; null when it is not that. */
export function readWanted(raw: unknown, pusher = isPusher): Wanted | null {
  const w = raw as Partial<Record<keyof Wanted, unknown>> | null;
  if (!w || typeof w !== "object" || !pusher(w.push) || !Array.isArray(w.shows) || w.shows.length > SHOWS_MAX) return null;
  if (!Number.isInteger(w.hour) || (w.hour as number) < 0 || (w.hour as number) > 23 || !isZone(w.zone) || (w.lang !== "fr" && w.lang !== "en")) return null;
  if (!w.shows.every((s): s is string => typeof s === "string" && /^tt\d{5,12}$/.test(s))) return null;
  return { push: w.push, shows: [...new Set(w.shows as string[])], hour: w.hour as number, zone: w.zone, lang: w.lang };
}

/** One entry for each show, with each of its episodes once. */
function together(list: Run["news"]): Run["news"] {
  const by = new Map<string, Run["news"][number]>();
  for (const n of list) {
    const have = by.get(n.id);
    by.set(n.id, have ? { ...n, episodes: [...have.episodes, ...n.episodes.filter((e) => !have.episodes.some((h) => h.season === e.season && h.episode === e.episode))] } : n);
  }
  return [...by.values()];
}

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const no = (status: number, error: string) => answer({ error }, status);

export class Bell {
  private readonly state: Pick<ObjectState, "storage">;
  private readonly env: Pick<Env, "CODES" | "SIGNER" | "TRIAL">;
  private readonly now: () => number;
  private readonly net: typeof fetch;

  constructor(state: Pick<ObjectState, "storage">, env: Pick<Env, "CODES" | "SIGNER" | "TRIAL">, now: () => number = Date.now, net: typeof fetch = (...a) => fetch(...a)) {
    this.state = state;
    this.env = env;
    this.now = now;
    this.net = net;
  }

  async fetch(req: Request): Promise<Response> {
    const store = this.state.storage;
    const { pathname, searchParams } = new URL(req.url);
    const key = req.headers.get("x-alerts-key");
    if (req.method !== "POST" || !isKey(key)) return no(403, "no-key");
    const [hash, owner] = [await hashOf(key), await store.get<string>("owner")];
    // The first to come with this address owns it: the address is random, so nobody else can know it.
    if (owner ? owner !== hash : pathname !== "/") return no(owner ? 403 : 404, owner ? "no-key" : "not-found");
    if (pathname === "/") return this.keep(await req.text(), hash, !owner, searchParams.get("site") ?? "");
    if (pathname === "/off") return await store.deleteAll(), answer({ ok: true });
    if (pathname === "/note") {
      // Each is given once: another profile's bell on the same phone would show it again.
      const trial = await store.get<Note>("trial");
      if (trial) return await store.delete("trial"), answer(trial);
      const note = await store.get<Note>("note");
      await store.delete("note");
      await store.delete("untold");
      return answer(note ?? {});
    }
    if (pathname === "/test") return this.test();
    return no(404, "not-found");
  }

  private async keep(text: string, hash: string, fresh: boolean, site: string): Promise<Response> {
    let wanted: Wanted | null = null;
    try {
      // Tried out on this computer, a phone is reached there too.
      wanted = readWanted(JSON.parse(text), this.env.TRIAL ? (a): a is string => isPusher(a) || String(a).startsWith("http://localhost:") : isPusher);
    } catch {
      // Nonsense is refused below.
    }
    if (!wanted) return no(400, "not-alerts");
    const store = this.state.storage;
    if (fresh) {
      const room = await this.env.CODES.get(this.env.CODES.idFromName("codes")).fetch(new Request("https://codes/room", { method: "POST", body: "{}" }));
      if (!room.ok) return no(429, "busy");
      await store.put("owner", hash);
    }
    const [was, marks] = [await store.get<Kept>("kept"), (await store.get<Record<string, Mark>>("marks")) ?? {}];
    await store.put("kept", { ...wanted, site } satisfies Kept);
    // A show that is new here is told of from now on; one that was taken out starts anew when it comes back.
    await store.put("marks", Object.fromEntries(wanted.shows.map((id) => [id, marks[id] ?? { since: this.now() }])));
    await store.put("seen", this.now());
    // While it looks through the shows its alarm is its own.
    if (!(await store.get<Run>("run")) || was?.hour !== wanted.hour || was?.zone !== wanted.zone) await this.tomorrow(wanted);
    return answer({ ok: true });
  }

  private async tomorrow({ hour, zone }: Pick<Wanted, "hour" | "zone">): Promise<void> {
    await this.state.storage.delete("run");
    await this.state.storage.delete("tries");
    await this.state.storage.setAlarm(nextAt(hour, zone, this.now()));
  }

  private async test(): Promise<Response> {
    const store = this.state.storage;
    const kept = await store.get<Kept>("kept");
    if (!kept) return no(404, "not-found");
    if (this.now() - ((await store.get<number>("tested")) ?? 0) < TEST_MS) return no(429, "busy");
    await store.put("tested", this.now());
    await store.put("trial", { title: "Secretary", body: kept.lang === "fr" ? "Les notifications arrivent bien sur ce téléphone." : "Notifications reach this phone.", to: "#/alerts", names: {} } satisfies Note);
    // Whether the air dates can be read from here is seen at the same time.
    const [did, dates] = await Promise.all([this.wake(kept), kept.shows.length ? this.look(kept.shows[0], { since: this.now() }).then(Boolean) : null]);
    return did === "ok" ? answer({ ok: true, dates }) : no(502, did);
  }

  private async wake(kept: Kept): Promise<"ok" | "gone" | "later"> {
    const res = await this.env.SIGNER.get(this.env.SIGNER.idFromName("signer")).fetch(new Request("https://signer/token", { method: "POST", body: JSON.stringify({ aud: new URL(kept.push).origin, sub: kept.site }) }));
    return push(kept.push, ((await res.json()) as { authorization: string }).authorization, this.net);
  }

  /** A show's news, or null when the dates did not come: they are asked for again the next day. */
  private async look(id: string, mark: Mark): Promise<{ mark: Mark; news: Run["news"] } | null> {
    try {
      const res = await this.net(`${this.env.TRIAL || DATES}/meta/series/${id}.json`, { signal: AbortSignal.timeout(15_000) });
      const meta = res.ok ? ((await res.json()) as { meta?: { name?: unknown; videos?: [] } }).meta : null;
      if (!meta) return null;
      const got = freshOnes(episodesOf(Array.isArray(meta.videos) ? meta.videos : []), mark, this.now());
      const known = typeof meta.name === "string" ? meta.name.slice(0, 120) : "";
      return { mark: got.mark, news: got.news.length ? [{ id, name: `{${id}}`, known, episodes: got.news.map(({ season, episode }) => ({ season, episode })) }] : [] };
    } catch {
      return null;
    }
  }

  async alarm(): Promise<void> {
    const store = this.state.storage;
    const kept = await store.get<Kept>("kept");
    if (!kept || this.now() - ((await store.get<number>("seen")) ?? 0) > UNUSED_MS) return store.deleteAll();
    const run: Run = (await store.get<Run>("run")) ?? { left: [...kept.shows], news: [] };
    if (run.left.length) {
      const batch = run.left.slice(0, BATCH);
      const marks = (await store.get<Record<string, Mark>>("marks")) ?? {};
      const todo = [...batch];
      const found = new Map<string, NonNullable<Awaited<ReturnType<Bell["look"]>>>>();
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (let id = todo.shift(); id; id = todo.shift()) {
            const got = marks[id] && (await this.look(id, marks[id]));
            if (got) found.set(id, got);
          }
        }),
      );
      // Read again: the phone may have changed its shows meanwhile.
      const now = (await store.get<Record<string, Mark>>("marks")) ?? {};
      for (const [id, got] of found) if (now[id]) now[id] = got.mark;
      const next: Run = { left: run.left.slice(BATCH), news: [...run.news, ...batch.flatMap((id) => (now[id] ? (found.get(id)?.news ?? []) : []))] };
      await store.put("marks", now);
      await store.put("run", next);
      if (next.left.length) return store.setAlarm(this.now() + 1000);
      run.news = next.news;
    }
    if (!run.news.length) return this.tomorrow(kept);
    // The phone was off since the last one: what it said is said again with this.
    const news = together([...((await store.get<Run["news"]>("untold")) ?? []), ...run.news]);
    const said = noteOf(news, kept.lang)!;
    const one = news.length === 1 ? news[0].id : undefined;
    await store.put("untold", news);
    await store.put("note", { ...said, to: one ? `#/t/series/${one}` : "#/alerts", ...(one && { show: one }), names: Object.fromEntries(news.map((n) => [n.id, n.known])) } satisfies Note);
    const did = await this.wake(kept);
    if (did === "gone") return store.deleteAll();
    const tries = ((await store.get<number>("tries")) ?? 0) + 1;
    if (did === "ok" || tries >= TRIES) return this.tomorrow(kept);
    await store.put("run", { left: [], news: run.news } satisfies Run);
    await store.put("tries", tries);
    await store.setAlarm(this.now() + AGAIN_MS);
  }
}
