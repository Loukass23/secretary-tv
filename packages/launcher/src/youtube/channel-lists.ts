// The channels a profile follows, in the order and the groups the viewer has them in, and the groups there are. Pure, so it
// is unit tested; channels.tsx draws them.
import { tr } from "@secretary/tv-kit";
import type { Subscription, Video } from "@secretary/youtube";
import type { Seen, Sort } from "./library.ts";

/** Groups offered by name. Kept as they are here whatever the language, and shown in the viewer's. */
export const READY_GROUPS = ["News", "Cooking", "Games", "Music", "Science", "Tech", "Sport", "DIY", "Travel", "Comedy", "Documentaries"] as const;
const isReady = (g: string) => (READY_GROUPS as readonly string[]).includes(g);
export const groupLabel = (g: string): string => (isReady(g) ? tr(g) : g);

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;
/** What was typed as a group: one that is there already, whatever its capitals and accents, else as typed with a capital. */
export function groupNamed(text: string, used: readonly string[]): string {
  const name = text.replace(/\s+/g, " ").trim();
  if (!name) return "";
  return [...used, ...READY_GROUPS].find((g) => same(g, name) || same(groupLabel(g), name)) ?? name.charAt(0).toUpperCase() + name.slice(1);
}

type Notes = ReadonlyMap<string, { group: string; quiet: boolean }>;
/** The groups with a channel in them, by name. */
export const groupsIn = (channels: readonly Subscription[], notes: Notes): string[] =>
  [...new Set(channels.map((c) => notes.get(c.id)?.group ?? "").filter(Boolean))].sort((a, b) => groupLabel(a).localeCompare(groupLabel(b)));

/** The newest video of each channel. */
export function newestOf(videos: readonly Video[]): Map<string, Video> {
  const out = new Map<string, Video>();
  for (const v of videos) if (v.channelId && (v.at ?? 0) > (out.get(v.channelId)?.at ?? -1)) out.set(v.channelId, v);
  return out;
}

/** `next` in the order that is on the screen, what is new to it at the end: a list must not move under the remote. */
export function steady<T extends { id: string }>(shown: readonly string[], next: readonly T[]): T[] {
  const place = new Map(shown.map((id, i) => [id, i]));
  return [...next].sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || 0);
}

export function sorted(channels: readonly Subscription[], sort: Sort, newest: ReadonlyMap<string, Video>, history: readonly Seen[]): Subscription[] {
  const watched = new Map<string, number>();
  if (sort === "most") for (const s of history) if (s.video.channelId) watched.set(s.video.channelId, (watched.get(s.video.channelId) ?? 0) + 1);
  const rank = (c: Subscription) => (sort === "new" ? (newest.get(c.id)?.at ?? 0) : sort === "most" ? (watched.get(c.id) ?? 0) : 0);
  return [...channels].sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
}
