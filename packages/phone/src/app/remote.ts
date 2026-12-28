// The TVs this phone is paired with, and the line to each (src/relay/socket.ts). A key of the phone's own opens the line;
// it is kept in the phone's storage only.
import { currentOwner } from "@secretary/catalog-kit/src/lib/owner.ts";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { readJson, writeJson } from "@secretary/tv-kit/src/storage.ts";
import { type Line, openLine } from "../relay/socket.ts";
import { type Asked, isKey, ownerMark, type PhoneMessage, readTold, type TitleRef, type TvState, type VideoRow } from "../relay/protocol.ts";
import { type CatalogType, changed, type Title } from "./data.ts";
import { createStore } from "./store.ts";
import { say } from "./ui.tsx";

export interface Paired {
  tv: string;
  phone: string;
  key: string;
  name: string;
  /** It had YouTube for this phone: older versions of Secretary have none. */
  youtube?: boolean;
}
export interface Tv {
  id: string;
  name: string;
  /** Secretary is open on it, and this phone reaches it. */
  here: boolean;
  /** The line to the relay is up: only then does `here` say something about the TV. */
  line: boolean;
  state: TvState | null;
  /** When `state` came, on this phone's clock. */
  at: number;
}

const KEPT = "phone.tvs";
const PICKED = "phone.tv";
const load = (): Paired[] => (readJson<Paired[]>(KEPT) ?? []).filter((p) => p && isKey(p.tv) && isKey(p.phone) && isKey(p.key));

export const tvs = createStore<readonly Tv[]>(load().map((p) => ({ id: p.tv, name: p.name, here: false, line: false, state: null, at: 0 })));
export const picked = createStore<string | null>(readJson<string>(PICKED));

/** The TV that is meant: the one picked while it is on, else one that is on, else the one picked. */
export function current(): Tv | null {
  const list = tvs.get();
  const mine = list.find((t) => t.id === picked.get());
  return (mine?.here ? mine : list.find((t) => t.here)) ?? mine ?? list[0] ?? null;
}
export function pick(id: string): void {
  writeJson(PICKED, id);
  picked.set(id);
}

const lines = new Map<string, Line>();
const update = (id: string, part: Partial<Tv>) => tvs.set(tvs.get().map((t) => (t.id === id ? { ...t, ...part } : t)));

const GRACE_MS = 3000;
const gone = new Map<string, ReturnType<typeof setTimeout>>();

const waiting = new Map<number, (r: Answer) => void>();
let n = Date.now();

function connect(p: Paired): void {
  lines.get(p.tv)?.close();
  lines.set(
    p.tv,
    openLine({
      url: `${location.origin}/tv/${p.tv}`,
      hello: { hello: "phone", phone: p.phone, key: p.key },
      onLine(line) {
        clearTimeout(gone.get(p.tv));
        if (line) return update(p.tv, { line });
        // A phone put down for a moment drops its line: what the TV showed stays until it is clear that it will not come back.
        gone.set(p.tv, setTimeout(() => update(p.tv, { line, here: false, state: null }), GRACE_MS));
      },
      onRefused() {
        forgetTv(p.tv);
        say(tr("{tv} no longer knows this phone", { tv: p.name }));
      },
      onMessage(m) {
        const tv = m.tv as { name?: unknown; here?: unknown } | undefined;
        if (tv) {
          const name = typeof tv.name === "string" && tv.name ? tv.name : p.name;
          if (name !== p.name) {
            p.name = name;
            writeJson(KEPT, load().map((x) => (x.tv === p.tv ? { ...x, name } : x)));
          }
          return update(p.tv, { name, here: tv.here === true, ...(tv.here === true ? {} : { state: null }) });
        }
        const told = readTold(m.m);
        if (told?.say === "state") {
          if (told.state.can.includes("youtube") && !p.youtube) {
            p.youtube = true;
            writeJson(KEPT, load().map((x) => (x.tv === p.tv ? { ...x, youtube: true } : x)));
          }
          update(p.tv, { state: told.state, at: Date.now(), here: true });
        }
        if (told?.say === "done") {
          waiting.get(told.n)?.({ ok: told.ok, why: told.why, rows: told.rows });
          waiting.delete(told.n);
        }
      },
    }),
  );
}

let started = false;
/** Opens the lines, and lets them go while the app is in the background. */
export function startRemote(): void {
  if (started) return;
  started = true;
  load().forEach(connect);
  document.addEventListener("visibilitychange", () => lines.forEach((l) => l.use(document.visibilityState !== "hidden")));
  const mark = ownerMark(currentOwner());
  changed.list = () => tellAll({ do: "changed", mark });
  changed.mark = (m) => tellAll({ do: "changed", mark, watched: m });
}

function tellAll(m: PhoneMessage): void {
  // A title without an id the TV knows (a TMDB one not opened yet) is not sent: the relay would leave it out anyway.
  for (const t of tvs.get()) if (t.here) lines.get(t.id)?.send({ m: { ...m, n: ++n } satisfies Asked });
}

export interface Answer {
  ok: boolean;
  why?: string;
  /** Asked for videos. */
  rows?: VideoRow[];
}

/** Waits a moment for a TV to answer: the app may only just have been opened. */
export const onceHere = (ms = 5000): Promise<void> =>
  new Promise((done) => {
    const ready = () => tvs.get().some((t) => t.here && t.state);
    if (!tvs.get().length || ready()) return done();
    const end = () => (clearTimeout(timer), off(), done());
    const off = tvs.subscribe(() => ready() && end());
    const timer = setTimeout(end, ms);
  });

/** Whether a TV of this phone has YouTube for it, also while that TV is off. */
export const hasYoutube = (): boolean => load().some((p) => p.youtube);

/** Asks something of a TV; the answer says whether it did it. */
export function ask(tv: string, m: PhoneMessage, ms = 8000): Promise<Answer> {
  const mine = ++n;
  if (!lines.get(tv)?.send({ m: { ...m, n: mine } satisfies Asked })) return Promise.resolve({ ok: false, why: "away" });
  return new Promise((resolve) => {
    waiting.set(mine, resolve);
    setTimeout(() => {
      if (waiting.delete(mine)) resolve({ ok: false, why: "away" });
    }, ms);
  });
}

export const refOf = (type: CatalogType, t: Title): TitleRef => ({
  type, id: t.id, name: t.name, ...(t.year && { year: t.year }), ...(t.poster?.startsWith("https://") && { poster: t.poster }), ...(t.background?.startsWith("https://") && { background: t.background }),
});

/** Pairs with the TV whose code was scanned. Throws the relay's reason. */
export async function pair(tv: string, code: string): Promise<Paired> {
  const res = await fetch(`/tv/${tv}/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: phoneName() }) }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { phone?: unknown; key?: unknown; tv?: unknown; error?: string } | null;
  if (!res?.ok || !isKey(body?.phone) || !isKey(body?.key)) throw new Error(body?.error ?? "offline");
  const p: Paired = { tv, phone: body.phone, key: body.key, name: typeof body.tv === "string" && body.tv ? body.tv : "TV" };
  writeJson(KEPT, [...load().filter((x) => x.tv !== tv), p]);
  tvs.set([...tvs.get().filter((t) => t.id !== tv), { id: tv, name: p.name, here: false, line: false, state: null, at: 0 }]);
  pick(tv);
  if (started) connect(p);
  else startRemote();
  return p;
}

/** The TV behind the eight letters it shows. Throws as `pair` does. */
export async function findShort(short: string): Promise<{ tv: string; code: string }> {
  const res = await fetch("/tv/code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ short }) }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { tv?: unknown; code?: unknown; error?: string } | null;
  if (!res?.ok || !isKey(body?.tv) || !isKey(body?.code)) throw new Error(body?.error ?? "offline");
  return { tv: body.tv, code: body.code };
}

/** Forgets a TV here. The TV lists the phone until it is removed there. */
export function forgetTv(id: string): void {
  lines.get(id)?.close();
  lines.delete(id);
  writeJson(KEPT, load().filter((p) => p.tv !== id));
  tvs.set(tvs.get().filter((t) => t.id !== id));
}

/** What the TV lists this phone as. */
export function phoneName(ua = navigator.userAgent): string {
  if (/iPad/.test(ua)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  const model = /Android [\d.]+; ([^;)]+?)(?: Build|\))/.exec(ua)?.[1];
  return model && model !== "K" ? model.slice(0, 40) : /Android/.test(ua) ? "Android" : "Browser";
}
