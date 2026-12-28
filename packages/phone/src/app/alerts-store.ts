// New episodes this phone tells of (docs/phone.md, "Notifications"): whether, when, and of which shows. Kept on the phone,
// for each profile: another phone has its own.
import { loadAllResume } from "@secretary/catalog-kit/src/lib/resume.ts";
import { currentLang, tr } from "@secretary/tv-kit/src/i18n.ts";
import { type Episode, episodesOf } from "../relay/airing.ts";
import { addressNow, askBell, bellOf, dropBells, keepNames, makeBell, pushAddress } from "./bells.ts";
import { type CatalogType, details, known, mayEdit, ownStore, readOwn, saved, type Title, version } from "./data.ts";
import { installFirst } from "./install.tsx";
import { owner } from "./session.ts";
import { createStore } from "./store.ts";
import { posterOf } from "./ui.tsx";

export interface Alerts {
  on: boolean;
  /** On this phone's clock, 0 to 23. */
  hour: number;
  /** Shows switched off, by id. All others count, so one started later is there by itself. */
  off: readonly string[];
}
const KEPT = "phone.alerts";
const FIRST: Alerts = { on: false, hour: 19, off: [] };
export const alerts = createStore<Alerts>({ ...FIRST, ...readOwn<Partial<Alerts>>(KEPT) });
const keep = (part: Partial<Alerts>): void => {
  const next = { ...alerts.get(), ...part };
  ownStore.setItem(KEPT, JSON.stringify(next));
  alerts.set(next);
};
/** The hour or the shows: the site hears of it a moment after the last change. */
export function setAlerts(part: Partial<Pick<Alerts, "hour" | "off">>): void {
  keep(part);
  soon(900);
}

/** Whether this phone can be told anything: an iPhone tells only installed apps, and a phone may have said no. */
export type Way = "child" | "install" | "none" | "blocked" | "ready";
export function way(): Way {
  if (!mayEdit()) return "child";
  if (installFirst()) return "install";
  if (!("Notification" in globalThis) || !("PushManager" in globalThis) || !("serviceWorker" in navigator)) return "none";
  return Notification.permission === "denied" ? "blocked" : "ready";
}

export interface Show {
  type: CatalogType;
  id: string;
  title: Title;
  /** Put in My List, and not watched lately. */
  listed: boolean;
}
/** Watched since then, a show still counts: a season is a year away at most, mostly. */
const LATELY_MS = 400 * 86_400_000;
const MOST = 100;

/** The shows it is about: those watched lately, also when nothing of them is left to watch, then those of My List. */
export function shows(now = Date.now()): Show[] {
  const seen = new Set<string>();
  const fits = (type: CatalogType, id: string) => type !== "movie" && /^tt\d+$/.test(id) && !seen.has(id) && Boolean(seen.add(id));
  return [
    ...loadAllResume(undefined, Infinity).filter((e) => now - (e.updated ?? 0) < LATELY_MS && fits(e.type, e.title.id)).map((e) => ({ type: e.type, id: e.title.id, title: e.title, listed: false })),
    ...saved().filter((e) => fits(e.type, e.title.id)).map((e) => ({ type: e.type, id: e.title.id, title: e.title, listed: true })),
  ].slice(0, MOST);
}

export interface Dated extends Show {
  episodes: Episode[];
}
const AT_ONCE = 6;
/** The same with their names, pictures and dates, a few at a time. One that nobody describes now has no dates. */
export async function withDates(list: readonly Show[]): Promise<Dated[]> {
  const out: Dated[] = [];
  const todo = [...list.entries()];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let next = todo.shift(); next; next = todo.shift()) {
        const [i, s] = next;
        const t = await details(s.type, s.id, s.title).catch(() => null);
        out[i] = { ...s, title: t ?? s.title, episodes: episodesOf(t?.videos) };
      }
    }),
  );
  return out;
}

// --- The site's part ---------------------------------------------------------------------------------------------------

/** What the site was told last: told again when it differs, and once a week anyway, since it forgets a phone nobody uses. */
const SENT = "phone.alertsSent";
const AGAIN_MS = 7 * 86_400_000;

const titled = (list: readonly Show[]) =>
  Object.fromEntries(list.filter((s) => s.title.name).map((s) => { const poster = posterOf(s.title); return [s.id, { name: s.title.name, ...(poster?.startsWith("https://") && { poster }) }]; }));
/** Names as the notification has them, in this phone's language. */
export const learnNames = (list: readonly Show[]): void => void keepNames(titled(list), tr("New episodes of your shows")).catch(() => {});

let timer: ReturnType<typeof setTimeout> | undefined;
function soon(ms: number): void {
  clearTimeout(timer);
  timer = setTimeout(() => ((timer = undefined), void tell().catch(() => {})), ms);
}

let telling: Promise<void> = Promise.resolve();
/** Tells the site what this phone wants to hear of, when that is not what it knows. Throws when it does not take it. */
export function tell(force = false): Promise<void> {
  const next = telling.catch(() => {}).then(() => tellNow(force));
  telling = next;
  return next;
}
async function tellNow(force: boolean): Promise<void> {
  const a = alerts.get();
  if (!owner || !a.on || way() !== "ready") return;
  const list = shows().filter((s) => !a.off.includes(s.id));
  const wanted = { shows: list.map((s) => s.id).sort(), hour: a.hour, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, lang: currentLang() === "fr" ? "fr" : "en" };
  const bell = await makeBell(owner);
  const said = (push: string | null) => JSON.stringify({ push, ...wanted });
  const last = readOwn<{ body: string; at: number }>(SENT);
  if (!force && last?.body === `${bell.id} ${said(await addressNow())}` && Date.now() - last.at < AGAIN_MS) return;
  const body = said(await pushAddress());
  const res = await askBell(bell, "", body);
  if (!res.ok) throw new Error(`the site did not take it: ${res.status}`);
  ownStore.setItem(SENT, JSON.stringify({ body: `${bell.id} ${body}`, at: Date.now() }));
  learnNames(list);
}

/** After the phone said yes. */
export async function turnOn(): Promise<void> {
  keep({ on: true });
  try {
    await tell(true);
  } catch (e) {
    keep({ on: false });
    throw e;
  }
}
export async function turnOff(): Promise<void> {
  keep({ on: false });
  await dropBells((b) => b.owner === owner).catch(() => {});
}
/** One right now, to see that it arrives. */
export async function tryOut(): Promise<"ok" | "busy"> {
  await tell();
  const send = async () => askBell((await bellOf(owner!))!, "/test");
  let res = await send();
  if (res.status === 404 || res.status === 502) {
    // The site has forgotten this phone, or the address it had is no longer good: it gets the one of now.
    await tell(true);
    res = await send();
  }
  if (!res.ok && res.status !== 429) throw new Error(`nothing was sent: ${res.status}`);
  return res.ok ? "ok" : "busy";
}

/** Follows what is watched and listed, for as long as the app is open. A profile that became a child's hears of nothing. */
export function watchAlerts(): void {
  if (!owner) return;
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && timer && (clearTimeout(timer), (timer = undefined), void tell().catch(() => {})));
  version.subscribe(() => {
    if (!alerts.get().on || !known()) return;
    if (mayEdit()) soon(4000);
    else void turnOff();
  });
}
