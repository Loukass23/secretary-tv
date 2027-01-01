// The pause menu (ui/PauseMenu.tsx): when it shows, and what it says of the time. Its timeline and buttons are the bar's
// (lib/playerbar.ts).
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { leftLabel } from "./say.ts";

/** "42 min left", "1 h 5 min left", or nothing without a duration. */
export function timeLeftLabel(pos: number, dur: number): string {
  if (!(dur > 0)) return "";
  const min = Math.max(0, Math.round((dur - pos) / 60));
  return min < 1 ? tr("Less than a minute left") : leftLabel(min);
}

/**
 * Whether the pause menu shows: paused after playback started, with Settings › Playback › Pause panel on, and not
 * watching together (the room decides). Otherwise a pause shows the bar alone.
 */
export const pauseMenuShown = (s: { enabled: boolean; started: boolean; playing: boolean; together: boolean }) =>
  s.enabled && s.started && !s.playing && !s.together;
