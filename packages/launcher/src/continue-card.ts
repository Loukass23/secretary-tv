// The Continue watching card on the home (docs/launcher.md): everything left halfway, whatever it is played with: the
// profile's films, shows and anime, the titles of the device's other apps and the videos of Secretary's YouTube, the last
// watched first. Pure, so it is unit tested; app.tsx draws the tiles and runs OK.
import type { UnifiedResumeEntry } from "./apps.ts";
import { sameTitle } from "./card-rows.ts";
import type { RowColumn } from "./cards.tsx";
import type { Focus } from "./nest-nav.ts";
import { type Going, mergeGoing, type OtherTitle } from "./other-apps.ts";
import { isGoing, type Seen } from "./youtube/library.ts";

export const CONTINUE_KEY = "continue";
/** Titles a tab holds at most. */
export const CONTINUE_MAX = 16;

export type Halfway = (Going & { video?: undefined }) | { video: Seen; own?: undefined; other?: undefined };

const watchedAt = (h: Halfway): number => (h.own ? h.own.updated : (h.video ?? h.other).at);

/** The opened card's tabs, where it holds more than one kind of title. An anime is a show, or a movie when it is one. */
export const CONTINUE_TABS = ["all", "movies", "shows", "youtube"] as const;
export type ContinueTab = (typeof CONTINUE_TABS)[number];
const kindOf = ({ own, other, video }: Halfway): ContinueTab =>
  video ? "youtube" : (own ? own.episode || own.type === "series" : other.kind === "series") ? "shows" : "movies";

/** The tabs with something in them, none when all of it is of one kind; the one that shows (`tab`, else all), and its titles. */
export function tabbed(all: readonly Halfway[], tab: ContinueTab, max = CONTINUE_MAX): { tabs: ContinueTab[]; at: number; list: Halfway[] } {
  const found = CONTINUE_TABS.filter((t) => all.some((h) => kindOf(h) === t));
  const tabs: ContinueTab[] = found.length > 1 ? ["all", ...found] : [];
  const at = Math.max(0, tabs.indexOf(tab));
  return { tabs, at, list: all.filter((h) => !at || kindOf(h) === tab).slice(0, max) };
}

/** One row of all of it. `own` holds each title once already; another app's copy of one of them is left out (mergeGoing). */
export function allHalfway(own: readonly UnifiedResumeEntry[], others: readonly OtherTitle[], videos: readonly Seen[]): Halfway[] {
  return [...mergeGoing(own, others, Infinity), ...videos.filter(isGoing).map((video) => ({ video }))]
    .sort((a, b) => watchedAt(b) - watchedAt(a));
}

/**
 * The remote on the row once its cards are `now` instead of `was`: on the same card, and inside an opened one on the same
 * title. A card that comes or goes before it (this one, when the first film is left halfway) would otherwise put its
 * neighbour under the remote. Closed cards that only changed places are being moved, and the mover says where the remote
 * goes. A card that is gone, with its last title or by the viewer's hand, leaves the remote on the next one, not inside it.
 */
export function follow(was: readonly RowColumn[], now: readonly RowColumn[], at: Focus): Focus {
  const from = at.col ?? 0;
  const keys = now.map((c) => c.key);
  const a = was[from];
  const col = a && (at.inside || was.length !== now.length || !was.every((c) => keys.includes(c.key))) ? keys.indexOf(a.key) : from;
  if (col < 0) return { area: "row", col: from, i: 0 };
  const b = now[col];
  const i = at.inside && a?.kind === "media" && b?.kind === "media" ? sameTitle(a, b, at.i) : at.i;
  return col === from && i === at.i ? at : { ...at, col, i };
}
