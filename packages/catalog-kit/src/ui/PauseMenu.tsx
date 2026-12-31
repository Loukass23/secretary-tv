// The pause menu over paused video (PlayerView.tsx, lib/pausemenu.ts): the whole screen, with no box. A smoke layer of
// flat stepped bands (no gradient, its own layer) darkens the frame; the title's logo sits large at the top left, and
// what is playing, the timeline and the row of buttons at the bottom left (PlayerBar.tsx, the same two as over a film that
// plays). It shows while Settings › Playback › Pause panel is on. The video is a plane behind the page, so nothing here
// frosts (GlassRoot "flat"), and the buttons show focus by opacity and transform only (tv-kit Button).
import { tr } from "@secretary/tv-kit";
import { GlassRoot } from "@secretary/tv-kit/src/glass/index.ts";
import { timeLeftLabel } from "../lib/pausemenu.ts";
import { type BarAction, type BarFocus, clock } from "../lib/playerbar.ts";
import { BarButtons, Timeline } from "./PlayerBar.tsx";
import "./player.css";

/** Where a list over the buttons ends: above the timeline. */
export const PAUSE_LIST_BOTTOM = 850;

/** The smoke's bands, top to bottom: a little behind the logo, clear through the middle, darkest under the text. */
const BANDS = [
  { top: 0, h: 380, a: 0.42 },
  { top: 380, h: 140, a: 0.28 },
  { top: 520, h: 120, a: 0.46 },
  { top: 640, h: 120, a: 0.6 },
  { top: 760, h: 320, a: 0.74 },
] as const;

/**
 * The smoke on its own: the player keeps it mounted from the first frame, invisible, and pausing only fades it in, so
 * the full-screen layer is never rasterised at the moment of the pause (measured on the TV: docs/performance.md).
 */
export function PauseSmoke({ on }: { on: boolean }) {
  return (
    <div class={`ply-smoke${on ? " is-on" : ""}`} aria-hidden="true">
      {BANDS.map((b) => (
        <i key={b.top} style={{ top: `${b.top}px`, height: `${b.h}px`, opacity: b.a }} />
      ))}
    </div>
  );
}

export interface PauseMenuProps {
  /** The title's logo once decoded, else its name in the display face. */
  logo?: string | null;
  name: string;
  /** "S1E5 · The Long Night" for an episode. */
  episodeLine?: string;
  /** "2015  ·  ★ 9.0  ·  Crime, Drama" (lib/pausepanel.ts pauseFacts). */
  facts?: string;
  /** "50 min". */
  runtime?: string;
  /** The episode's synopsis, short. */
  synopsis?: string;
  /** "Ends at 21:42" (lib/pausepanel.ts endsAtLabel). */
  endsAt?: string;
  pos: number;
  dur: number;
  actions: readonly BarAction[];
  focus: BarFocus;
  /** The button whose list is open, or -1: the list takes the place of what is said over the timeline. */
  open?: number;
  /** The subtitles have gone to the top, over a list: the title makes room for them. */
  noTitle?: boolean;
  /** What a button says now: the subtitles shown. */
  values?: Partial<Record<BarAction, string>>;
  /** The release's badges (4K, HDR, Atmos), small, beside the time. */
  badges?: readonly string[];
}

export function PauseMenu({
  logo,
  name,
  episodeLine,
  facts,
  runtime,
  synopsis,
  endsAt,
  pos,
  dur,
  actions,
  focus,
  open = -1,
  noTitle,
  values,
  badges = [],
}: PauseMenuProps) {
  const left = timeLeftLabel(pos, dur);
  const line = [facts, runtime].filter(Boolean).join("  ·  ");
  return (
    <GlassRoot mode="flat" class="ply-pause-root">
      {!noTitle && (
        <div class="ply-pf-top">
          <span class="ply-state">{tr("Paused")}</span>
          {logo ? <img class="ply-pause-logo" src={logo} alt={name} /> : <h1 class="ply-pm-name">{name}</h1>}
        </div>
      )}
      <div class="ply-pf-info">
        {open < 0 && (
          <>
            {episodeLine && <span class="ply-pf-ep">{episodeLine}</span>}
            {line && <span class="ply-pf-facts">{line}</span>}
            {synopsis && <p class="ply-pf-plot">{synopsis}</p>}
          </>
        )}
        <Timeline pos={pos} dur={dur} on={focus.area === "timeline"} />
        <div class="ply-pm-time">
          <span>
            <b>{clock(pos)}</b> / {clock(dur)}
          </span>
          {left && <span>{left}</span>}
          {endsAt && <span>{endsAt}</span>}
          {badges.map((b) => (
            <span key={b} class="ply-badge">
              {b}
            </span>
          ))}
        </div>
        <BarButtons actions={actions} at={focus.area === "buttons" ? focus.i : -1} open={open} playing={false} values={values} />
      </div>
    </GlassRoot>
  );
}
