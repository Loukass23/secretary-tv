import { createClient, exchangeQrLogin, listProfiles, nuvioConfig, pollQrLogin, pullProgress, pullWatched, pushProgress, pushWatched, type QrLogin, readState, startQrLogin, type WatchedRow } from "@secretary/nuvio";
import { type Activities, checkPin, createSimkl, listsMoved, type PinCode, startPin, syncWatched } from "@secretary/simkl";
import { createCached, TTL } from "@secretary/meta/src/http.ts";
import { createTmdb } from "@secretary/meta/src/tmdb.ts";
import { fromMdblist, fromNuvio, fromSimkl, gap } from "./compare.ts";
import { createIds, type Ids, type IdRow } from "./ids.ts";
import { type Page, readPage } from "./lists.ts";
import { createMdblist, type Mdblist } from "./mdblist.ts";
import { removeEpisodes } from "./remove.ts";
import { type Row, rowById } from "./rows.ts";
import { apply, type Saved, type Shape, shapeOf } from "./apply.ts";
import { addSimkl, type SimklLists } from "./simklside.ts";
import { type Base, type Entry, type MdbSide, mdbSide, type NuvioSide, nuvioSide, type Plan, plan, remember, type Resume, resumeOfMdblist, resumeOfNuvio, type SimklSide } from "./sync.ts";
import { chunks, historyBody, nuvioRows, pauseBody, progressRows, tickRows } from "./writes.ts";
import { addTick, addTicks, removeTick, type Tick, type TickLog } from "./ticks.ts";

export interface Env {
  HOME: { idFromName(n: string): unknown; get(id: unknown): { fetch(r: Request): Promise<Response> } };
  ASSETS: { fetch(r: Request | string): Promise<Response> };
  ADMIN_KEY: string;
  ADDON_TOKEN: string;
  SIMKL_CLIENT_ID?: string;
  SIMKL_CLIENT_SECRET?: string;
  MDBLIST_KEY?: string;
  TMDB_API_KEY: string;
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
  private readonly nuvio;
  private readonly simkl;

  constructor(state: { storage: { sql: Sql } }, env: Env) {
    this.sql = state.storage.sql;
    this.env = env;
    this.sql.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS pages (key TEXT PRIMARY KEY, at INTEGER NOT NULL, value TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS sent (run INTEGER NOT NULL, part TEXT NOT NULL, entries TEXT NOT NULL, answer TEXT)");
    // Workers refuses a bare `fetch` called as another object's method.
    const f: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(25_000) });
    this.nuvio = createClient({ config: nuvioConfig(), kv: this.kv, fetch: f });
    this.cached = createCached({
      get: (key) => {
        const row = this.sql.exec("SELECT at, value FROM pages WHERE key = ?", key).toArray()[0];
        return row && { at: Number(row.at), value: JSON.parse(String(row.value)) };
      },
      set: (key, value) => void this.sql.exec("INSERT INTO pages (key, at, value) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET at = excluded.at, value = excluded.value", key, Date.now(), JSON.stringify(value)),
    }, Date.now);
    this.tmdb = createTmdb({ key: env.TMDB_API_KEY, cached: this.cached, fetch: f });
    this.simkl = createSimkl({ clientId: env.SIMKL_CLIENT_ID ?? "", clientSecret: env.SIMKL_CLIENT_SECRET ?? "", kv: this.kv, fetch: f });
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

  /** Fresh from the cache, else asked once; the old answer when the service is down. */
  private async page(row: Row, n: number): Promise<Page> {
    const a = row.ask;
    if (a.kind === "watchlist") return this.cached(row.id, OWN_TTL, () => this.mdblist().watchlist());
    const ids = await this.table();
    if (a.kind === "watching") return this.cached(row.id, OWN_TTL, () => this.mdblist().watching(ids.isAnime));
    return this.cached(`page2:${row.id}#${n}`, TTL.list, () => readPage(a, n, { tmdb: this.tmdb, ids, language: this.env.LANGUAGE ?? "en-US", today: new Date().toISOString().slice(0, 10), region: this.env.REGION ?? "FR" }));
  }

  /** Reads the three services and says how they differ. Writes to none of them. */
  private async snapshot(profile: number) {
    const state = await readState(this.nuvio, profile);
    const stored = state.keys.mdblist;
    const key = stored && Object.values(stored).find((v): v is string => typeof v === "string" && v.length > 8);
    if (key) this.kv.set("mdblist.key", key);
    const ids = await this.table();
    const [rows, progress, mdb, playback, simkl] = await Promise.all([
      pullWatched(this.nuvio, profile), pullProgress(this.nuvio, profile), this.mdblist().watched(), this.mdblist().playback(), syncWatched(this.simkl, null),
    ]);
    const n = fromNuvio(rows, ids);
    const m = fromMdblist(mdb);
    const s = simkl.watched ? fromSimkl(simkl.watched, ids) : null;
    const { keys: _keys, ...safe } = state;
    return {
      report: {
        name: state.look.name,
        nuvio: { rows: rows.length, placed: n.keys.size, seriesTicks: n.series.size, kitsuRows: n.kitsu, unplaced: { count: n.unplaced.length, sample: n.unplaced.slice(0, 20) }, progress: progress.length },
        mdblist: { movies: mdb.movies.length, episodes: mdb.episodes.length, placed: m.keys.size, finishedShows: m.series.size, renumbered: m.renumbered, unplaced: { count: m.unplaced.length, sample: m.unplaced.slice(0, 20) }, playback: playback.length },
        simkl: s && { placed: s.keys.size, caughtUp: s.series.size, unplaced: { count: s.unplaced.length, sample: s.unplaced.slice(0, 20) } },
        gaps: {
          nuvioLacksFromMdblist: gap(m.keys.keys(), n.keys),
          nuvioLacksSeriesTicks: gap(m.series, n.series),
          mdblistLacksFromNuvio: gap(n.keys.keys(), m.keys),
          ...(s && { nuvioLacksFromSimkl: gap(s.keys.keys(), n.keys), mdblistLacksFromSimkl: gap(s.keys.keys(), m.keys), simklLacksFromMdblist: gap(m.keys.keys(), s.keys) }),
        },
      },
      raw: { state: safe, watched: rows, progress, mdblist: mdb, playback, simkl: simkl.watched },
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
      case "simkl": {
        // The library once, then only what changed since: Simkl's rule for reading it.
        const known = this.kv.get<{ snapshot: Activities; side: SimklSide }>("simkl.known.2");
        const snapshot = (await this.simkl.call<Activities | null>("/sync/activities")) ?? {};
        let side: SimklSide = known?.side ?? { films: {}, episodes: {}, whole: [] };
        const flags = (kind: string) => `extended=${kind === "anime" ? "full_anime_seasons" : "full"}&episode_watched_at=yes&include_all_episodes=original`;
        if (!known || listsMoved(known.snapshot, snapshot)) {
          for (const kind of ["shows", "movies", "anime"]) {
            const since = known?.snapshot.all ? `date_from=${encodeURIComponent(known.snapshot.all)}&` : "";
            side = addSimkl(side, (await this.simkl.call<SimklLists | null>(`/sync/all-items/${kind}?${since}${flags(kind)}`)) ?? {});
          }
          this.kv.set("simkl.known.2", { snapshot, side });
        }
        put("simkl", side);
        return { films: Object.keys(side.films).length, episodes: Object.keys(side.episodes).length, whole: side.whole.length };
      }
      case "plan": {
        const ours = Object.fromEntries(this.sql.exec("SELECT value FROM kv WHERE key LIKE ?", `tick:${profile}:%`).toArray().map((r) => JSON.parse(String(r.value)) as Tick).map((t) => [t.imdb, t.at]));
        // Simkl files some films inside a series, and never shows them as films again: what it has accepted is not sent twice.
        const asked = new Set(this.sql.exec("SELECT entries FROM sent WHERE part LIKE 'simkl-%' AND answer IS NOT NULL").toArray().flatMap((r) => (JSON.parse(String(r.entries)) as [string, number][]).map(([k]) => k)));
        const made: Plan = plan({
          asked,
          nuvio: get<NuvioSide>("nuvio"), mdblist: get<MdbSide>("mdblist"), simkl: get<SimklSide>("simkl"),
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
      case "write/mdblist":
      case "write/simkl": {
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
        if (part === "simkl") {
          const { isAnime } = await this.table();
          // Shows stay whole inside a call as far as they can: the entries come show by show.
          for (const [i, c] of chunks(p.simkl, 300).entries()) {
            out[`call-${i}`] = await send(`simkl-${i}`, c, () => this.simkl.call("/sync/history", { method: "POST", body: historyBody(c, isAnime) }));
            // Simkl takes one write a second.
            await new Promise((r) => setTimeout(r, 1200));
          }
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
          simkl: this.simkl.signedIn() && this.kv.get("simkl.writes") === true,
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
      case "simkl/start": {
        // A session from before the sign-in asked for it can only read.
        if (this.simkl.signedIn() && this.kv.get("simkl.writes")) return { done: true };
        const code = await startPin(this.simkl);
        this.kv.set("login.simkl", code);
        return { url: code.urlWithCode, code: code.userCode };
      }
      case "simkl/check": {
        const code = this.kv.get<PinCode>("login.simkl");
        if (!code) return { done: this.simkl.signedIn() && this.kv.get("simkl.writes") === true };
        const status = await checkPin(this.simkl, code);
        if (status === "done") {
          this.kv.set("login.simkl", null);
          this.kv.set("simkl.writes", true);
        }
        return { done: status === "done", status };
      }
      case "snapshot":
        return this.snapshot(Number(url.searchParams.get("profile") ?? 1));
      case "sent":
        return this.sql.exec("SELECT run, part, entries, answer FROM sent ORDER BY run DESC, rowid LIMIT 60").toArray().map((r) => ({ run: r.run, part: r.part, entries: (JSON.parse(String(r.entries)) as unknown[]).length, answer: String(r.answer ?? "none").slice(0, 600) }));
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
      if (row) return Response.json(await this.page(row, Number(m[2])), { headers });
      const out = await this.admin(url.pathname.slice(7), url, req);
      return out === null ? Response.json({ error: "not found" }, { status: 404, headers }) : Response.json(out, { headers });
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "failed" }, { status: 502, headers });
    }
  }
}
