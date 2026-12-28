// New episodes this phone tells of (docs/phone.md, "Notifications"): whether, when, and of which shows. Kept on the phone,
// for each profile: another phone has its own.
import { loadAllResume } from "@secretary/catalog-kit/src/lib/resume.ts";
import { type Episode, episodesOf } from "../relay/airing.ts";
import { type CatalogType, details, mayEdit, ownStore, readOwn, saved, type Title } from "./data.ts";
import { installFirst } from "./install.tsx";
import { createStore } from "./store.ts";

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
export function setAlerts(part: Partial<Alerts>): void {
  const next = { ...alerts.get(), ...part };
  ownStore.setItem(KEPT, JSON.stringify(next));
  alerts.set(next);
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
