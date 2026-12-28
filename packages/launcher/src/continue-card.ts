// The Continue watching card on the home (docs/launcher.md): everything left halfway, whatever it is played with: the
// profile's films, shows and anime, the titles of the device's other apps and the videos of Secretary's YouTube, the last
// watched first. Pure, so it is unit tested; app.tsx draws the tiles and runs OK.
import type { UnifiedResumeEntry } from "./apps.ts";
import { type Going, mergeGoing, type OtherTitle } from "./other-apps.ts";
import { isGoing, type Seen } from "./youtube/library.ts";

export const CONTINUE_KEY = "continue";
/** Titles the card holds at most. */
export const CONTINUE_MAX = 16;

export type Halfway = (Going & { video?: undefined }) | { video: Seen; own?: undefined; other?: undefined };

const watchedAt = (h: Halfway): number => (h.video ? h.video.at : h.own ? h.own.updated : h.other.at);

/** One row of all of it. `own` holds each title once already; another app's copy of one of them is left out (mergeGoing). */
export function allHalfway(own: readonly UnifiedResumeEntry[], others: readonly OtherTitle[], videos: readonly Seen[], max = CONTINUE_MAX): Halfway[] {
  return [...mergeGoing(own, others, Infinity), ...videos.filter(isGoing).map((video) => ({ video }))]
    .sort((a, b) => watchedAt(b) - watchedAt(a))
    .slice(0, max);
}

/**
 * Where the remote is once the row's cards are `now` instead of `was`: on the same card. A card that comes or goes before
 * it (this one, when the first film is left halfway) would otherwise put its neighbour under the remote. Cards that only
 * changed places are being moved, and the mover says where the remote goes; a card that is gone leaves it where it was.
 */
export function sameCard(was: readonly string[], now: readonly string[], col: number): number {
  const key = was[col];
  if (key === undefined || now[col] === key || (was.length === now.length && was.every((k) => now.includes(k)))) return col;
  const at = now.indexOf(key);
  return at < 0 ? col : at;
}
