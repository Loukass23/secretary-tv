import { createClient, exchangeQrLogin, listProfiles, nuvioConfig, pollQrLogin, pullProgress, pullWatched, pushProgress, pushWatched, type QrLogin, readState, startQrLogin, type WatchedRow } from "@secretary/nuvio";
import { createMeta, type Media, type Meta } from "@secretary/meta";
import { createCached, TTL } from "@secretary/meta/src/http.ts";
import { createTmdb } from "@secretary/meta/src/tmdb.ts";
import { fromMdblist, fromNuvio, gap } from "./compare.ts";
import { createIds, type Ids, type IdRow } from "./ids.ts";
import { forUnderSeven } from "./kids.ts";
import { type Page, readFixed, readPage, readSearch } from "./lists.ts";
import { createMdblist, type Mdblist } from "./mdblist.ts";
import { removeEpisodes } from "./remove.ts";
import { type Row, rowById } from "./rows.ts";
import { apply, type Saved, type Shape, shapeOf } from "./apply.ts";
import { type Base, type Entry, type MdbSide, mdbSide, type NuvioSide, nuvioSide, type Plan, plan, remember, type Resume, resumeOfMdblist, resumeOfNuvio } from "./sync.ts";
import { withoutAnime } from "./sets.ts";
import { createTenants, type Tenant } from "./tenants.ts";
import { chunks, historyBody, nuvioRows, pauseBody, progressRows, tickRows } from "./writes.ts";
import { addTick, addTicks, removeTick, type Tick, type TickLog } from "./ticks.ts";

export interface Env {
  HOME: { idFromName(n: string): unknown; get(id: unknown): { fetch(r: Request): Promise<Response> } };
  ASSETS: { fetch(r: Request | string): Promise<Response> };
  ADMIN_KEY: string;
  ADDON_TOKEN: string;
  MDBLIST_KEY?: string;
  TMDB_API_KEY: string;
  /** For episode numbers on title pages: TheTVDB's are the ones history goes by. Without it, TMDB's. */
  TVDB_API_KEY?: string;
  TVDB_PIN?: string;
  /** Of titles and descriptions, as TMDB names it. */
  LANGUAGE?: string;
  /** The country whose streaming services count. */
  REGION?: string;
}
interface Sql {
  exec(q: string, ...args: (string | number)[]): { toArray(): Record<string, unknown>[] };
}

const OWN_TTL = 5 * 60_000;

/** Owns the sign-ins and the cache. One object, so a refresh token is never spent twice at once. */
export class Home {
  private readonly sql: Sql;
  private readonly env: Env;
  private ids: Promise<Ids> | null = null;
  private readonly cached: ReturnType<typeof createCached>;
  private readonly tmdb;
  private readonly meta;
  private readonly nuvio;
  private readonly tenants;

  constructor(state: { storage: { sql: Sql } }, env: Env) {
    this.sql = state.storage.sql;
    this.env = env;
    this.sql.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS pages (key TEXT PRIMARY KEY, at INTEGER NOT NULL, value TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS sent (run INTEGER NOT NULL, part TEXT NOT NULL, entries TEXT NOT NULL, answer TEXT)");
    // Workers refuses a bare `fetch` called as another object's method.
    const f: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(25_000) });
    this.nuvio = createClient({ config: nuvioConfig(), kv: this.kv, fetch: f });
    const store = {
      get: (key: string) => {
        const row = this.sql.exec("SELECT at, value FROM pages WHERE key = ?", key).toArray()[0];
        return row && { at: Number(row.at), value: JSON.parse(String(row.value)) };
      },
      set: (key: string, value: unknown) => void this.sql.exec("INSERT INTO pages (key, at, value) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET at = excluded.at, value = excluded.value", key, Date.now(), JSON.stringify(value)),
    };
    this.cached = createCached(store, Date.now);
    this.meta = createMeta({ tmdbKey: env.TMDB_API_KEY, tvdbKey: env.TVDB_API_KEY, tvdbPin: env.TVDB_PIN, cache: store, fetch: f });
    this.tmdb = createTmdb({ key: env.TMDB_API_KEY, cached: this.cached, fetch: f });
    this.tenants = createTenants(this.sql);
    // Simkl is no longer used: its session and copy go.
    this.sql.exec("DELETE FROM kv WHERE key LIKE '%simkl%'");
  }

  private readonly kv = {
    get: <T>(key: string): T | null => {
      const row = this.sql.exec("SELECT value FROM kv WHERE key = ?", key).toArray()[0];
      return row ? (JSON.parse(String(row.value)) as T) : null;
    },
    set: (key: string, value: unknown): void => {
      if (value == null) this.sql.exec("DELETE FROM kv WHERE key = ?", key);
      else this.sql.exec("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value));
    },
  };

  private table(): Promise<Ids> {
    this.ids ??= this.env.ASSETS.fetch("https://assets/idmap.json")
      .then(async (r) => {
        if (!r.ok) throw new Error("no id table");
        return createIds((await r.json()) as IdRow[]);
      })
      .catch((e) => {
        this.ids = null;
        throw e;
      });
    return this.ids;
  }

  private mdblist(): Mdblist {
    const key = this.env.MDBLIST_KEY || this.kv.get<string>("mdblist.key");
    if (!key) throw new Error("no MDBList key");
    return createMdblist({ key, fetch: (i, n) => fetch(i, n) });
  }

  /** Whose address this is: the profile this Worker is signed in to, or one the manager set up. */
  private async tenant(token: string): Promise<Tenant | undefined> {
    if (this.env.ADDON_TOKEN && token === this.env.ADDON_TOKEN) return { id: "own", mdblist: this.env.MDBLIST_KEY || this.kv.get<string>("mdblist.key") || "", language: this.env.LANGUAGE ?? "en-US", region: this.env.REGION ?? "FR", kids: false, kit: "" };
    return this.tenants.byToken(token);
  }

  /** Fresh from the cache, else asked once; the old answer when the service is down. */
  private async page(row: Row, n: number, who: Tenant): Promise<Page> {
    const a = row.ask;
    if ((a.kind === "watchlist" || a.kind === "watching") && !who.mdblist) return { items: [], end: true };
    const own = () => createMdblist({ key: who.mdblist, fetch: (i, x) => fetch(i, x) });
    if (a.kind === "watchlist") return this.cached(`${row.id}@${who.id}`, OWN_TTL, async () => {
      const all = await own().watchlist();
      return a.only ? { ...all, items: all.items.filter((x) => x.type === a.only) } : all;
    });
    const ids = await this.table();
    if (a.kind === "watching") return this.cached(`${row.id}@${who.id}`, OWN_TTL, () => own().watching(ids.isAnime));
    return this.cached(`page2:${who.language}:${who.region}:${row.id}#${n}`, TTL.list, () => {
      const deps = { tmdb: this.tmdb, ids, language: who.language, today: new Date().toISOString().slice(0, 10), region: who.region };
      return a.kind === "tmdb" ? readPage(a, n, deps) : readFixed(a, n, deps);
    });
  }

  /** What a profile finds: a child only what its lists could have, a set of films only films. Kept for a day. */
  private async search(type: Media, query: string, n: number, who: Tenant): Promise<Page | null> {
    const films = who.kit === "films" && !who.kids;
    if (films && type !== "movie") return null;
    this.sql.exec("DELETE FROM pages WHERE key >= 'tmdb:/search/' AND key < 'tmdb:/search0' AND at < ?", Date.now() - 86_400_000);
    return readSearch(type === "movie" ? "movie" : "tv", query, n, { kids: who.kids, noAnime: withoutAnime(who.kit) }, { tmdb: this.tmdb, ids: await this.table(), language: who.language });
  }

  /** A title's page. A child's address has them only for titles its lists could have. */
  private async title(type: Media, imdb: string, who: Tenant): Promise<Meta | null> {
    const lang = who.language.startsWith("fr") ? "fr" : "en";
    if (!who.kids) return this.meta.title(type, imdb, lang);
    const found = await this.tmdb.find(imdb, who.language);
    if (!found || found.kind !== (type === "movie" ? "movie" : "tv")) return null;
    const { ratings } = await this.tmdb.ratingsOf(found.kind, found.item.id);
    return forUnderSeven(found.kind, ratings) ? this.meta.title(type, imdb, lang) : null;
  }

  /** Reads both services and says how they differ. Writes to none of them. */
  private async snapshot(profile: number) {
    const state = await readState(this.nuvio, profile);
    const stored = state.keys.mdblist;
    const key = stored && Object.values(stored).find((v): v is string => typeof v === "string" && v.length > 8);
    if (key) this.kv.set("mdblist.key", key);
    const ids = await this.table();
    const [rows, progress, mdb, playback] = await Promise.all([
      pullWatched(this.nuvio, profile), pullProgress(this.nuvio, profile), this.mdblist().watched(), this.mdblist().playback(),
    ]);
    const n = fromNuvio(rows, ids);
    const m = fromMdblist(mdb);
    const { keys: _keys, ...safe } = state;
    return {
      report: {
        name: state.look.name,
        nuvio: { rows: rows.length, placed: n.keys.size, seriesTicks: n.series.size, kitsuRows: n.kitsu, unplaced: { count: n.unplaced.length, sample: n.unplaced.slice(0, 20) }, progress: progress.length },
        mdblist: { movies: mdb.movies.length, episodes: mdb.episodes.length, placed: m.keys.size, finishedShows: m.series.size, renumbered: m.renumbered, unplaced: { count: m.unplaced.length, sample: m.unplaced.slice(0, 20) }, playback: playback.length },
        gaps: {
          nuvioLacksFromMdblist: gap(m.keys.keys(), n.keys),
          nuvioLacksSeriesTicks: gap(m.series, n.series),
          mdblistLacksFromNuvio: gap(n.keys.keys(), m.keys),
        },
      },
      raw: { state: safe, watched: rows, progress, mdblist: mdb, playback },
    };
  }

  /**
   * The sync, one service to a call: together they would pass the free plan's 50 requests. Only the `write/` steps
   * change anything, each part of a plan once, and every entry is written down before it is sent.
   */
  private async sync(step: string, profile: number, id: number): Promise<unknown> {
    const get = <T>(k: string) => {
      const v = this.kv.get<{ at: number; profile: number; v: T }>(`sync.${k}`);
      // A picture of another moment, or of another profile, is not something to plan on.
      if (!v || v.profile !== profile || Date.now() - v.at > 10 * 60_000) throw new Error(`read ${k} first`);
      return v.v;
    };
    const put = (k: string, v: unknown) => this.kv.set(`sync.${k}`, { at: Date.now(), profile, v });
    switch (step) {
      case "nuvio": {
        const [rows, progress] = [await pullWatched(this.nuvio, profile), await pullProgress(this.nuvio, profile)];
        const side = nuvioSide(rows);
        put("nuvio", side);
        put("rows", rows.length);
        put("resume.nuvio", resumeOfNuvio(progress));
        return { rows: rows.length, episodes: Object.keys(side.episodes).length, titles: Object.keys(side.titles).length, resume: progress.length };
      }
      case "mdblist": {
        const [w, playback] = [await this.mdblist().watched(), await this.mdblist().playback()];
        const side = mdbSide(w);
        put("mdblist", side);
        put("resume.mdblist", resumeOfMdblist(playback));
        return { films: Object.keys(side.films).length, episodes: Object.keys(side.episodes).length, finished: side.finished.length, renumbered: side.renumbered.length, resume: playback.length };
      }
      case "plan": {
        const ours = Object.fromEntries(this.sql.exec("SELECT value FROM kv WHERE key LIKE ?", `tick:${profile}:%`).toArray().map((r) => JSON.parse(String(r.value)) as Tick).map((t) => [t.imdb, t.at]));
        const made: Plan = plan({
          nuvio: get<NuvioSide>("nuvio"), mdblist: get<MdbSide>("mdblist"),
          resume: { nuvio: get<Resume[]>("resume.nuvio"), mdblist: get<Resume[]>("resume.mdblist") },
          base: this.kv.get<Base>(`base:${profile}`), ours, isAnime: (await this.table()).isAnime, now: Date.now(),
        });
        put("plan", { id: Date.now(), done: [], plan: made });
        return { id: this.kv.get<{ v: { id: number } }>("sync.plan")!.v.id, ...made };
      }
      case "base": {
        const sent = (like: string) => this.sql.exec("SELECT entries FROM sent WHERE part LIKE ? AND answer IS NOT NULL", like).toArray().flatMap((r) => (JSON.parse(String(r.entries)) as [string, number][]).map(([k]) => k));
        this.kv.set(`base:${profile}`, remember(this.kv.get<Base>(`base:${profile}`), get<NuvioSide>("nuvio"), get<MdbSide>("mdblist"), { nuvio: [...sent("nuvio-%"), ...sent("ticks")], mdblist: sent("mdblist") }));
        return { kept: true };
      }
      case "write/redate-one":
      case "write/nuvio":
      case "write/mdblist": {
        const held = get<{ id: number; done: string[]; plan: Plan }>("plan");
        const part = step.slice(6);
        if (held.id !== id) throw new Error("another plan has been made since");
        if (held.done.includes(part)) throw new Error("this part was already written");
        const p = held.plan;
        const send = async (name: string, entries: readonly { key: string; at: number }[], f: () => Promise<unknown>) => {
          if (!entries.length) return null;
          this.sql.exec("INSERT INTO sent (run, part, entries) VALUES (?, ?, ?)", id, name, JSON.stringify(entries.map((e) => [e.key, e.at])));
          const answer = (await f()) ?? "ok";
          this.sql.exec("UPDATE sent SET answer = ? WHERE run = ? AND part = ?", JSON.stringify(answer).slice(0, 20_000), id, name);
          return answer;
        };
        // Marked first: a call that dies half-way must not be sent again without a new plan.
        this.kv.set("sync.plan", { at: Date.now(), profile, v: { ...held, done: [...held.done, part] } });
        const out: Record<string, unknown> = {};
        const tick = async (name: string, list: readonly Entry[]) => {
          const films = get<MdbSide>("mdblist").films;
          const rows = tickRows(list, { has: (k) => k in films }, Date.now());
          for (const r of rows) this.ticks.add({ profile, imdb: r.content_id, type: r.content_type, title: r.title ?? "", at: r.watched_at });
          await send(name, rows.map((r) => ({ key: r.content_id, at: r.watched_at })), () => pushWatched(this.nuvio, profile, rows));
          return rows.length;
        };
        if (part === "redate-one") {
          const [first] = p.redate;
          if (!first) return { nothing: true };
          await tick("redate-one", [first]);
          const rows = await pullWatched(this.nuvio, profile);
          const mine = rows.filter((r) => r.content_id === first.key && r.season == null);
          return { title: first.name, rowsBefore: get<number>("rows"), rowsAfter: rows.length, copies: mine.length, date: mine[0] && new Date(mine[0].watched_at).toISOString() };
        }
        if (part === "nuvio") {
          out.ticks = await tick("ticks", [...p.ticks, ...p.redate.slice(held.done.includes("redate-one") ? 1 : 0)]);
          for (const [i, c] of chunks(p.nuvio, 400).entries()) await send(`nuvio-${i}`, c, () => pushWatched(this.nuvio, profile, nuvioRows(c)));
          out.episodes = p.nuvio.length;
          await send("resume-nuvio", p.resumeNuvio, () => pushProgress(this.nuvio, profile, progressRows(p.resumeNuvio)));
          out.resume = p.resumeNuvio.length;
        }
        if (part === "mdblist") {
          out.watched = await send("mdblist", p.mdblist, () => this.mdblist().addWatched(historyBody(p.mdblist)));
          for (const [i, r] of p.resumeMdblist.slice(0, 30).entries()) await send(`pause-${i}`, [r], () => this.mdblist().pause(pauseBody(r)));
          out.resume = Math.min(30, p.resumeMdblist.length);
        }
        return out;
      }
      default:
        return null;
    }
  }

  private async admin(path: string, url: URL, req: Request): Promise<unknown> {
    if (path.startsWith("sync/")) return this.sync(path.slice(5), Number(url.searchParams.get("profile") ?? 1), Number(url.searchParams.get("plan") ?? 0));
    switch (path) {
      case "status":
        return {
          nuvio: this.nuvio.session.signedIn() ? (await listProfiles(this.nuvio)).map((p) => ({ index: p.index, name: p.name })) : null,
          mdblist: Boolean(this.env.MDBLIST_KEY || this.kv.get("mdblist.key")),
        };
      case "nuvio/start": {
        if (this.nuvio.session.signedIn()) return { done: true };
        const login = await startQrLogin(this.nuvio, { deviceName: "Secretary Edge" });
        this.kv.set("login.nuvio", login);
        return { url: login.url };
      }
      case "nuvio/check": {
        const login = this.kv.get<QrLogin>("login.nuvio");
        if (this.nuvio.session.signedIn() || !login) return { done: this.nuvio.session.signedIn() };
        const { status } = await pollQrLogin(this.nuvio, login);
        if (status !== "approved") return { done: false, status };
        await exchangeQrLogin(this.nuvio, login);
        this.kv.set("login.nuvio", null);
        return { done: true };
      }
      case "snapshot":
        return this.snapshot(Number(url.searchParams.get("profile") ?? 1));
      case "sent":
        return this.sql.exec("SELECT run, part, entries, answer FROM sent ORDER BY run DESC, rowid LIMIT 60").toArray().map((r) => ({ run: r.run, part: r.part, entries: (JSON.parse(String(r.entries)) as unknown[]).length, answer: String(r.answer ?? "none").slice(0, 600) }));
      case "tenant":
        return this.tenants.put((await req.json()) as Record<string, never>);
      case "tenant/remove":
        this.tenants.remove(String(((await req.json()) as { id?: unknown }).id));
        return { removed: true };
      case "memory": {
        // What earlier syncs from here know of a profile, for the manager to go on from. Only for that very account.
        const profile = Number(url.searchParams.get("profile"));
        if (!this.nuvio.session.signedIn() || this.nuvio.session.get()?.userId !== url.searchParams.get("user")) return { base: null, ticks: {} };
        const ticks = this.sql.exec("SELECT value FROM kv WHERE key LIKE ?", `tick:${profile}:%`).toArray().map((r) => JSON.parse(String(r.value)) as Tick);
        return { base: this.kv.get<Base>(`base:${profile}`), ticks: Object.fromEntries(ticks.map((t) => [t.imdb, t.at])) };
      }
      case "state":
        return shapeOf(await readState(this.nuvio, Number(url.searchParams.get("profile") ?? 1)));
      case "apply": {
        const b = (await req.json()) as { profile: number; expect: string; to: Shape };
        return apply(this.nuvio, b, (s) => this.kv.set("undo", s));
      }
      case "undo": {
        const s = this.kv.get<Saved>("undo");
        if (!s) throw new Error("nothing to undo");
        return apply(this.nuvio, { profile: s.profile, expect: s.after, to: s.before }, () => this.kv.set("undo", null));
      }
      case "remove": {
        const b = (await req.json()) as { profile: number; keys: string[]; go?: boolean };
        return removeEpisodes(this.nuvio, b.profile, b.keys, b.go === true, (rows) => this.kv.set("removed", { profile: b.profile, rows }));
      }
      case "restore": {
        const kept = this.kv.get<{ profile: number; rows: WatchedRow[] }>("removed");
        if (!kept) throw new Error("nothing to put back");
        await pushWatched(this.nuvio, kept.profile, kept.rows);
        this.kv.set("removed", null);
        return { restored: kept.rows.length };
      }
      case "ticks": {
        const b = (await req.json()) as { profile: number; items: { imdb: string; type: Tick["type"]; title: string }[] };
        return addTicks(this.nuvio, this.ticks, b.profile, b.items, Date.now());
      }
      // One title to a call, on purpose: the way to try one.
      case "tick":
      case "untick": {
        const q = (k: string) => url.searchParams.get(k) ?? "";
        const profile = Number(q("profile"));
        if (!Number.isInteger(profile) || profile < 1 || profile > 6) throw new Error("no such profile");
        if (path === "untick") return removeTick(this.nuvio, this.ticks, profile, q("imdb"));
        const type = q("type");
        if (type !== "movie" && type !== "series") throw new Error("type is movie or series");
        return addTick(this.nuvio, this.ticks, { profile, imdb: q("imdb"), type, title: q("title"), at: Date.now() });
      }
      default:
        return null;
    }
  }

  private readonly ticks: TickLog = {
    get: (profile, imdb) => this.kv.get<Tick>(`tick:${profile}:${imdb}`) ?? undefined,
    add: (t) => this.kv.set(`tick:${t.profile}:${t.imdb}`, t),
    remove: (profile, imdb) => this.kv.set(`tick:${profile}:${imdb}`, null),
  };

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const headers = { "cache-control": "no-store" };
    try {
      // One page to a call: a page can take 43 requests, and the free plan allows 50 to a call.
      const m = /^\/page\/([^/]+)\/(\d+)$/.exec(url.pathname);
      const row = m && rowById.get(m[1]);
      const page = /^\/title\/(movie|series)\/(tt\d+)$/.exec(url.pathname);
      const find = /^\/search\/(movie|series)\/([1-9]\d?)$/.exec(url.pathname);
      if (row || page || find || url.pathname === "/tenant") {
        const who = await this.tenant(url.searchParams.get("t") ?? "");
        // A child's address opens the children's lists only, whatever is asked of it.
        if (!who || (row && who.kids && !row.kids)) return Response.json({ error: "not found" }, { status: 404, headers });
        if (find) {
          const found = await this.search(find[1] as Media, (url.searchParams.get("q") ?? "").slice(0, 100), Number(find[2]), who);
          return found ? Response.json(found, { headers }) : Response.json({ error: "not found" }, { status: 404, headers });
        }
        if (page) {
          const title = await this.title(page[1] as Media, page[2], who);
          return title ? Response.json(title, { headers }) : Response.json({ error: "not found" }, { status: 404, headers });
        }
        return Response.json(row ? await this.page(row, Number(m[2]), who) : { known: true, kids: who.kids, kit: who.kit, language: who.language }, { headers });
      }
      const out = await this.admin(url.pathname.slice(7), url, req);
      return out === null ? Response.json({ error: "not found" }, { status: 404, headers }) : Response.json(out, { headers });
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "failed" }, { status: 502, headers });
    }
  }
}
