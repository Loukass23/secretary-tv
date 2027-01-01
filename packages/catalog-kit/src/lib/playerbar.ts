// The player's bar at the bottom of the screen (ui/PlayerBar.tsx): the timeline, and under it one row of buttons, the same
// whether the film plays or is paused. Pure, so it is tested. The remote is on the timeline until it goes to the buttons:
// there Left and Right move through the film, on the buttons they go along the row.

export type BarAction = "play" | "restart" | "next" | "subs" | "audio" | "picture" | "sources" | "more" | "info";

export interface BarOffer {
  /** The episode after this one, when there is one. */
  next: boolean;
  /** Something about the picture can be changed: its fit, night mode. */
  picture: boolean;
  /** Another source can be picked from inside the player. */
  sources: boolean;
  /** The room's lights or scenes can be set from here: they go under More, with the film's facts. */
  room: boolean;
  /** Watching together: the room plays, pauses and moves on, so only what is this TV's own is left. */
  together: boolean;
}

/** The buttons, left to right. */
export function barActions(o: BarOffer): BarAction[] {
  return [
    ...(o.together ? [] : (["play", "restart"] as const)),
    ...(o.next && !o.together ? (["next"] as const) : []),
    "subs",
    "audio",
    ...(o.picture ? (["picture"] as const) : []),
    ...(o.sources && !o.together ? (["sources"] as const) : []),
    o.room ? "more" : "info",
  ];
}

export interface BarFocus {
  area: "timeline" | "buttons";
  /** The button under the remote. */
  i: number;
}
export const ON_TIMELINE: BarFocus = { area: "timeline", i: 0 };

/** Where a key takes the remote, the button OK runs, or that the bar goes away. */
export type BarStep = { focus: BarFocus } | { run: number } | { hide: true };

/**
 * One key on the bar, of `count` buttons; null for a key that is not the bar's: on the timeline that is all of them but the
 * way to the buttons (Down, and Up as well while the film plays: nothing is above the bar then).
 */
export function stepBar(f: BarFocus, key: string, count: number, playing: boolean): BarStep | null {
  if (f.area === "timeline") {
    return count && (key === "Down" || (key === "Up" && playing)) ? { focus: { area: "buttons", i: 0 } } : null;
  }
  if (key === "Left") return { focus: { ...f, i: Math.max(0, f.i - 1) } };
  if (key === "Right") return { focus: { ...f, i: Math.min(count - 1, f.i + 1) } };
  if (key === "Down") return { focus: f };
  if (key === "Up") return { focus: ON_TIMELINE };
  if (key === "Enter") return { run: Math.min(count - 1, f.i) };
  if (key === "Back") return playing ? { hide: true } : { focus: ON_TIMELINE };
  return null;
}

/** How far one press goes, in seconds; a held key goes further after its 8th repeat, and further still after its 20th. */
export const seekStep = (repeats: number): number => (repeats < 8 ? 10 : repeats < 20 ? 30 : 60);

/** The bar goes by itself after this long; with the buttons there is something to read. */
export const BAR_MS = 4_000;
export const BUTTONS_MS = 15_000;

/** "23:14", "1:02:03". */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ""}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
}
