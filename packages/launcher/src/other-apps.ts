// What was left halfway in the device's other apps (Android TV's own list, WatchNext.kt), among Secretary's Continue
// watching. The merging is pure, so it is unit tested.
import { askAndroid, isAndroid } from "@secretary/tv-kit";
import type { UnifiedResumeEntry } from "./apps.ts";

export interface OtherTitle {
  /** What the shell opens it by. */
  key: string;
  app: string;
  kind: "movie" | "series";
  title: string;
  season?: string;
  episode?: string;
  episodeTitle?: string;
  posMs: number;
  durMs: number;
  /** When it was last watched, epoch ms. */
  at: number;
  picture?: string;
}

export const listOthers = (): Promise<OtherTitle[]> => (isAndroid() ? askAndroid<OtherTitle[]>("watching") : Promise.resolve([]));
export const openOther = (o: OtherTitle): Promise<void> => askAndroid("resume", { key: o.key }).then(() => undefined);

export type Going = { own: UnifiedResumeEntry; other?: undefined } | { other: OtherTitle; own?: undefined };

/** A name in another alphabet keeps its own letters: with none left, all of them would be one title. */
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "") || s.trim().toLowerCase();

/** What the viewer took off Continue watching, by name, and when. The app that has it is not told. */
export type OthersOff = Readonly<Record<string, number>>;
export const OTHERS_OFF_KEY = "nest.otherApps.off";
const OFF_MAX = 200;

export function loadOthersOff(store: { getItem(k: string): string | null }): OthersOff {
  try {
    const raw = JSON.parse(store.getItem(OTHERS_OFF_KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === "number")) : {};
  } catch {
    return {};
  }
}
export const saveOthersOff = (store: { setItem(k: string, v: string): void }, off: OthersOff): void => store.setItem(OTHERS_OFF_KEY, JSON.stringify(off));

/** `name` off the list, in every app that has it; the oldest go when there are too many. */
export const othersWithout = (off: OthersOff, name: string, now = Date.now()): OthersOff =>
  Object.fromEntries([...Object.entries(off).filter(([k]) => k !== plain(name)), [plain(name), now] as const].sort((a, b) => b[1] - a[1]).slice(0, OFF_MAX));

/** Without what was taken off: a title comes back once it is watched again. */
export const othersShown = (others: readonly OtherTitle[], off: OthersOff): OtherTitle[] => others.filter((o) => o.at > (off[plain(o.title)] ?? -Infinity));

/**
 * One row of what is in progress, the last watched first. A title Secretary has itself is shown once, as its own: the
 * other app's is most likely the same account's.
 */
export function mergeGoing(own: readonly UnifiedResumeEntry[], others: readonly OtherTitle[], max: number): Going[] {
  const names = new Set(own.map((e) => plain(e.title.name)));
  const rest = others.filter((o) => {
    const n = plain(o.title);
    if (names.has(n)) return false;
    names.add(n);
    return true;
  });
  // Secretary's own keep the order they came in: that is by when they were watched, for the profile.
  const out: Going[] = own.map((e) => ({ own: e }));
  for (const o of [...rest].sort((a, b) => b.at - a.at)) {
    const at = out.findIndex((g) => (g.own ? g.own.updated : g.other.at) < o.at);
    out.splice(at < 0 ? out.length : at, 0, { other: o });
  }
  return out.slice(0, max);
}

/** "S2 · E5 · its name", with what the app gave. */
export function otherEpisode(o: OtherTitle): string | undefined {
  const code = [o.season && `S${o.season}`, o.episode && `E${o.episode}`].filter(Boolean).join(" · ");
  const name = o.episodeTitle && o.episodeTitle !== o.title ? o.episodeTitle : "";
  return [code, name].filter(Boolean).join(" · ") || undefined;
}
