// The phone's end of a notification (docs/phone.md, "Notifications"): its address with the browser's pusher, and what the
// service worker needs to fetch and word one while the app is closed. That is kept in the browser's file storage, the only
// place both can read (public/sw.js).
import { randomKey } from "../relay/protocol.ts";

const BOX = "secretary-alerts";
const AT = "/kept";
/** One for each profile on this phone that hears of episodes. */
export interface BellKey {
  owner: string;
  id: string;
  key: string;
}
export interface Rung {
  bells: BellKey[];
  /** Shows as this phone calls them, by id. */
  names: Record<string, { name: string; poster?: string }>;
  /** For when the site cannot be reached: something has to be shown. */
  words: string;
}
const NAMES_MAX = 400;

const box = () => ("caches" in globalThis ? caches.open(BOX) : Promise.reject(new Error("no storage")));
async function read(): Promise<Rung> {
  const kept = (await (await (await box()).match(AT))?.json().catch(() => null)) as Partial<Rung> | null | undefined;
  return { bells: kept?.bells ?? [], names: kept?.names ?? {}, words: kept?.words ?? "" };
}
let last: Promise<unknown> = Promise.resolve();
/** One change after the other: two at once would each lose what the other wrote. */
function change(f: (r: Rung) => Rung): Promise<Rung> {
  const next = last.then(async () => {
    const r = f(await read());
    await (await box()).put(AT, Response.json(r));
    return r;
  });
  last = next.catch(() => {});
  return next;
}

export const bellOf = async (owner: string): Promise<BellKey | undefined> => (await read()).bells.find((b) => b.owner === owner);
export async function makeBell(owner: string): Promise<BellKey> {
  const r = await change((r) => (r.bells.some((b) => b.owner === owner) ? r : { ...r, bells: [...r.bells, { owner, id: randomKey(), key: randomKey() }] }));
  return r.bells.find((b) => b.owner === owner)!;
}
export const keepNames = (names: Rung["names"], words: string): Promise<unknown> =>
  change((r) => ({ ...r, words, names: Object.fromEntries(Object.entries({ ...r.names, ...names }).slice(-NAMES_MAX)) }));

export const askBell = (b: BellKey, what: "" | "/test" | "/off", body = ""): Promise<Response> =>
  fetch(`/alerts/${b.id}${what}`, { method: "POST", headers: { "x-alerts-key": b.key, "content-type": "application/json" }, body });

/** Takes bells away, here and on the site; with the last one the phone's address goes too. */
export async function dropBells(which: (b: BellKey) => boolean): Promise<void> {
  const gone = (await read()).bells.filter(which);
  if (!gone.length) return;
  const { bells } = await change((r) => ({ ...r, bells: r.bells.filter((b) => !which(b)) }));
  await Promise.allSettled(gone.map((b) => askBell(b, "/off")));
  if (!bells.length) await (await here())?.pushManager.getSubscription().then((s) => s?.unsubscribe());
}

/** The app's service worker, once it runs; null where there is none. */
const here = (): Promise<ServiceWorkerRegistration | null> => ("serviceWorker" in navigator ? Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(r, 8000, null))]) : Promise.resolve(null));

const same = (a: ArrayBuffer | null | undefined, b: Uint8Array): boolean => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
export const bytesOf = (b64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** The address it has now, if any: nobody is asked for it. */
export const addressNow = async (): Promise<string | null> => (await (await here())?.pushManager.getSubscription())?.endpoint ?? null;

/** The address this phone is woken at, made for the site's own key. Browsers drop one now and then: a new one is made. */
export async function pushAddress(): Promise<string> {
  const reg = await here();
  if (!reg) throw new Error("no service worker");
  const open = ((await (await fetch("/alerts/key", { cache: "no-store" })).json()) as { key: string }).key;
  const key = bytesOf(open);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  return sub.endpoint;
}
