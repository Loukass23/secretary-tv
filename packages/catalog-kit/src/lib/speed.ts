// Whether a source is too heavy for the connection. A Shield on Wi-Fi took 73 to 150 Mb/s where the largest files of a
// film want 67 to 94, and those stood first in the list. The Android shell measures how fast each source comes in while its
// buffer fills (Speed.kt); a source's own rate is what its text says, else its size over the title's length. AVPlay tells
// no speed, so on a Samsung TV nothing is ever too heavy, and its package leaves this out. Too heavy only ever means last, never hidden.
import { maybeAndroid, readJson, writeJson } from "@secretary/tv-kit";
import { releaseKey } from "./sourcepref.ts";
import { gbIn, type ParsedStreamInfo, parseStreamInfo, type Stream } from "./streams.ts";

const KEY = "sectv.speed.v1";
/**
 * The last sources measured, one speed each. The lowest but one counts: one slow server says nothing of the connection, but
 * speeds go from one to two between files, and a film that waits for data is worse than a lighter one.
 */
const KEPT = 5;
/** A film's rate is an average, and its busy scenes ask for more. */
const ROOM = 1.3;

let speeds: number[] | null = null;
let lastFrom: number | undefined;
const known = (): number[] => (speeds ??= (readJson<unknown[]>(KEY) ?? []).filter((n): n is number => typeof n === "number" && n > 0));

/** A speed in Mb/s, from the source opened as `from`: measured for longer, it takes the place of that source's first one. */
export function noteSpeed(from: number, mbps: number): void {
  if (!(mbps > 0)) return;
  const before = from === lastFrom ? known().slice(0, -1) : known();
  lastFrom = from;
  speeds = [...before, Math.round(mbps * 10) / 10].slice(-KEPT);
  writeJson(KEY, speeds);
}

/** What this TV's connection gives, in Mb/s; null before the first film it measured. */
export function linkMbps(): number | null {
  if (!maybeAndroid) return null;
  const sorted = [...known()].sort((a, b) => a - b);
  return sorted[Math.min(1, (sorted.length - 1) >> 1)] ?? null;
}

/** For the tests. */
export const forgetSpeeds = (): void => void ((speeds = null), (lastFrom = undefined));

/** What a source's rate is held against (rules.ts `load`). */
export interface Load {
  /** The connection's, in Mb/s. */
  mbps: number;
  /** How long the title runs; without it, only a rate the source itself names counts. */
  minutes?: number | null;
  /** An episode: a source that names none may be a whole season, whose size says nothing. */
  series?: boolean;
}

/** Minutes in "155 min", "2h 35min" or "1h35"; null for anything else. */
export function runtimeMin(text: string | undefined): number | null {
  const [, h, rest = ""] = /^\s*(?:(\d+)\s*h)?(.*)$/i.exec(text ?? "") ?? [];
  const m = /^\D{0,3}(\d+)/.exec(rest)?.[1];
  return Number(h ?? 0) * 60 + Number(m ?? 0) || null;
}

/** The load for a title, or undefined while the connection is not known. */
export function loadFor(minutes: number | null, series: boolean, mbps = linkMbps()): Load | undefined {
  return mbps == null ? undefined : { mbps, minutes, series };
}

/** "88 Mb/s" or "25 Mbps" in a source's text. */
const RATE = /(\d+(?:[.,]\d+)?)\s*(?:mb\/s|mbps|mbit\/s)/i;
/** The most a disc holds of each, and some: above it the size is that of several films or episodes. */
const MOST: Record<ParsedStreamInfo["resolution"], number> = { "4K": 130, "1080p": 50, "720p": 25, SD: 25 };

/** A source's rate in Mb/s, or null when neither its text nor its size tells. */
export function sourceMbps(s: Stream, { minutes, series }: Pick<Load, "minutes" | "series">): number | null {
  const said = RATE.exec(`${s.name} ${s.title}`)?.[1];
  if (said) return Number(said.replace(",", "."));
  const p = parseStreamInfo(s);
  const gb = gbIn(p.size);
  if (gb == null || !minutes || (series && !releaseKey(s))) return null;
  const rate = (gb * 1024 ** 3 * 8) / (minutes * 60) / 1e6;
  return rate > MOST[p.resolution] ? null : rate;
}

/** The rate of a source that is too heavy for the connection, or null for one that is not, or that does not say. */
export function tooHeavy(s: Stream, load: Load | undefined): number | null {
  if (!maybeAndroid || !load || s.notice) return null;
  const rate = sourceMbps(s, load);
  return rate != null && rate * ROOM > load.mbps ? rate : null;
}
