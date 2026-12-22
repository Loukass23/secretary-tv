import { createHash } from "node:crypto";
import { createIds, type Ids } from "@secretary/edge/src/ids.ts";
import { createMdblist } from "@secretary/edge/src/mdblist.ts";
import { type Base, type Entry, mdbSide, nuvioSide, type Plan, plan, remember, type Resume, resumeOfMdblist, resumeOfNuvio } from "@secretary/edge/src/sync.ts";
import { chunks, historyBody, nuvioRows, pauseBody, progressRows, tickRows } from "@secretary/edge/src/writes.ts";
import { type NuvioClient, pullProgress, pullWatched, pushProgress, pushWatched, readState } from "@secretary/nuvio";
import type { Target } from "./changes.ts";
import type { Db } from "./db.ts";
import type { Links } from "./links.ts";
import { Refused } from "./members.ts";
import type { Tv } from "./tv.ts";

// One profile's watched history, made the same on Nuvio and MDBList, with the ticks the TV needs. The rules are the
// edge package's (`sync.ts`); here they are run by hand, seen before they are applied, and written down.

type Part = Exclude<keyof Plan, "removed" | "unsure" | "stale">;
const PARTS: readonly Part[] = ["nuvio", "ticks", "redate", "mdblist", "resumeNuvio", "resumeMdblist"];
const MOST = 5000;

export interface HistoryView {
  /** Names exactly this plan; null when there is nothing to write. */
  token: string | null;
  /** `more`: titles beyond the ones named. */
  parts: { part: Part | "removed" | "unsure" | "stale"; count: number; names: string[]; more: number }[];
}

export function createHistory({ db, links, tv, fetch: f = fetch, now = Date.now }: { db: Db; links: Links; tv: Tv; fetch?: typeof fetch; now?: () => number }) {
  const busy = new Set<string>();
  let ids: Promise<Ids> | null = null;
  const table = () => (ids ??= tv.idmap().then(createIds, (e) => {
    ids = null;
    throw e;
  }));

  async function sources(c: NuvioClient, profile: number, key: string) {
    const mdb = createMdblist({ key, fetch: f });
    try {
      const [rows, progress] = [await pullWatched(c, profile), await pullProgress(c, profile)];
      const [w, playback] = await Promise.all([mdb.watched(), mdb.playback()]).catch(() => {
        throw new Refused(502, "mdblist");
      });
      return { mdb, titles: new Map(rows.flatMap((r) => (r.title ? [[r.content_id, r.title] as const] : []))), nuvio: nuvioSide(rows), mdblist: mdbSide(w), resume: { nuvio: resumeOfNuvio(progress), mdblist: resumeOfMdblist(playback) } };
    } catch (e) {
      throw e instanceof Refused ? e : new Refused(502, "nuvio");
    }
  }

  /** What is known from before: here, or from the syncs Secretary Edge ran itself. */
  async function memory(t: Target): Promise<{ base: Base | null; ticks: Record<string, number> }> {
    const row = db.get<{ base: string; ticks: string }>("SELECT base, ticks FROM history WHERE link_id = ? AND profile = ?", t.linkId, t.profile);
    return row ? { base: JSON.parse(row.base) as Base, ticks: JSON.parse(row.ticks) as Record<string, number> } : tv.memory(t);
  }

  async function work(t: Target) {
    const c = links.client(t.linkId);
    if (!c.session.signedIn()) throw new Refused(409, "account-signed-out");
    const state = await readState(c, t.profile).catch(() => {
      throw new Refused(502, "nuvio");
    });
    const key = tv.mdblistOf(state);
    if (!key) throw new Refused(409, "no-mdblist");
    const [s, known, { isAnime }] = [await sources(c, t.profile, key), await memory(t), await table()];
    const p = plan({ nuvio: s.nuvio, mdblist: s.mdblist, base: known.base, ours: known.ticks, resume: s.resume, isAnime, now: now() });
    if (PARTS.reduce((n, k) => n + p[k].length, 0) > MOST) throw new Refused(409, "history-too-much");
    return { c, key, s, known, p, name: state.look.name };
  }

  const tokenOf = (t: Target, p: Plan) => createHash("sha256").update(JSON.stringify([t.linkId, t.profile, ...PARTS.map((k) => p[k].map((e) => e.key).sort())])).digest("base64url");
  const view = (t: Target, p: Plan, titles: ReadonlyMap<string, string>): HistoryView => ({
    token: PARTS.some((k) => p[k].length) ? tokenOf(t, p) : null,
    parts: [...PARTS, "removed", "unsure", "stale"].flatMap((part) => {
      const list = p[part as keyof Plan] as readonly (Entry | Resume)[];
      return list.length ? [{ part: part as HistoryView["parts"][number]["part"], count: list.length, ...named(list, titles) }] : [];
    }),
  });

  return {
    async plan(t: Target): Promise<HistoryView> {
      const { p, s } = await work(t);
      return view(t, p, s.titles);
    },

    async apply(t: Target, token: string): Promise<{ written: Partial<Record<Part, number>>; name: string }> {
      const at = `${t.linkId}/${t.profile}`;
      if (busy.has(at)) throw new Refused(409, "history-busy");
      busy.add(at);
      try {
        const { c, key, s, known, p, name } = await work(t);
        if (tokenOf(t, p) !== token) throw new Refused(409, "changed-meanwhile");
        const run = now();
        const ticks = { ...known.ticks };
        const sent: Base = { nuvio: [], mdblist: [] };
        const written: Partial<Record<Part, number>> = {};
        const keep = () => {
          const base = remember(known.base, s.nuvio, s.mdblist, sent);
          db.run("INSERT INTO history (link_id, profile, base, ticks, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (link_id, profile) DO UPDATE SET base = excluded.base, ticks = excluded.ticks, at = excluded.at", t.linkId, t.profile, JSON.stringify(base), JSON.stringify(ticks), now());
        };
        /** Written down before it is sent: an answer that is lost still leaves a trace of what went. */
        const send = async (part: Part, entries: readonly { key: string; at: number }[], f2: () => Promise<unknown>) => {
          if (!entries.length) return;
          const id = db.get<{ id: number }>("INSERT INTO history_sent (link_id, profile, run, part, entries) VALUES (?, ?, ?, ?, ?) RETURNING id", t.linkId, t.profile, run, part, JSON.stringify(entries.map((e) => [e.key, e.at])))!.id;
          await f2();
          db.run("UPDATE history_sent SET done = 1 WHERE id = ?", id);
          written[part] = (written[part] ?? 0) + entries.length;
        };
        try {
          for (const part of ["ticks", "redate"] as const) {
            const rows = tickRows(p[part], { has: (k) => k in s.mdblist.films }, now() - (part === "redate" ? p.ticks.length * 1000 : 0));
            for (const r of rows) ticks[r.content_id] = r.watched_at;
            // Kept first: a date made up here must be known as that whatever happens next.
            keep();
            for (const x of chunks(rows, 400)) await send(part, x.map((r) => ({ key: r.content_id, at: r.watched_at })), () => pushWatched(c, t.profile, x));
          }
          for (const x of chunks(p.nuvio, 400)) await send("nuvio", x, () => pushWatched(c, t.profile, nuvioRows(x)));
          sent.nuvio.push(...p.nuvio.map((e) => e.key), ...p.ticks.map((e) => e.key));
          await send("resumeNuvio", p.resumeNuvio, () => pushProgress(c, t.profile, progressRows(p.resumeNuvio)));
          const mdb = createMdblist({ key, fetch: f });
          for (const x of chunks(p.mdblist, 1000)) {
            await send("mdblist", x, () => mdb.addWatched(historyBody(x)));
            sent.mdblist.push(...x.map((e) => e.key));
          }
          for (const r of p.resumeMdblist.slice(0, 50)) await send("resumeMdblist", [r], () => mdb.pause(pauseBody(r)));
        } catch {
          throw new Refused(502, "history-part");
        } finally {
          keep();
          links.forget(t.linkId);
        }
        return { written, name };
      } finally {
        busy.delete(at);
      }
    },
  };
}
function named(list: readonly { key: string; name: string }[], titles: ReadonlyMap<string, string>): { names: string[]; more: number } {
  const all = [...new Set(list.map((e) => e.name || titles.get(e.key.split(":")[0]) || e.key.split(":")[0]))];
  return { names: all.slice(0, 12), more: Math.max(0, all.length - 12) };
}

export type History = ReturnType<typeof createHistory>;
