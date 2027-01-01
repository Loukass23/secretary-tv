// The bar at the bottom of the player (lib/playerbar.ts): a timeline with a mark where the film is while the remote is on it,
// and the row of buttons under it. Over a playing film the two sit in a smoked box, slim until the viewer goes to the
// buttons; the pause menu (PauseMenu.tsx) draws the same two over its smoke. The video is a plane behind the page, so nothing
// here frosts, and the mark moves by transform.
import { tr } from "@secretary/tv-kit";
import { ButtonRow, Glass, GlassRoot, Progress } from "@secretary/tv-kit/src/glass/index.ts";
import { type BarAction, type BarFocus, clock } from "../lib/playerbar.ts";
import "./player.css";

const LABEL: Record<Exclude<BarAction, "play">, string> = {
  restart: "Restart",
  next: "Next episode",
  subs: "Subtitles",
  audio: "Sound",
  picture: "Picture",
  sources: "Sources",
  more: "More [player]",
  info: "Info",
};

/** The box's place: slim, and with its buttons. What opens over it (the list, Skip intro, Up next) stays above. */
export const BAR = { x: 80, w: 1760, bottom: 1032, slim: 182, full: 268 } as const;

/** Where the film is, with a mark on it while Left and Right move through it (`on`). */
export function Timeline({ pos, dur, on }: { pos: number; dur: number; on: boolean }) {
  const at = dur > 0 ? Math.max(0, Math.min(1, pos / dur)) : 0;
  return (
    <span class={`ply-line${on ? " is-on" : ""}`}>
      <Progress at={at} />
      <span style={{ transform: `translateX(${at * 100}%)` }}>
        <i />
      </span>
    </span>
  );
}

export interface BarButtonsProps {
  actions: readonly BarAction[];
  /** The button under the remote, or -1. */
  at: number;
  /** The button whose list is open, or -1: raised, as the remote is in its list. */
  open?: number;
  playing: boolean;
  /** What a button says now: the subtitles shown. */
  values?: Partial<Record<BarAction, string>>;
}

export function BarButtons({ actions, at, open = -1, playing, values = {} }: BarButtonsProps) {
  return (
    <div class="ply-btns">
      <ButtonRow
        items={actions.map((a, i) => {
          const label = a === "play" ? (playing ? tr("Pause") : tr("Play")) : tr(LABEL[a]);
          return { id: a, label: values[a] ? `${label} · ${values[a]}` : label, primary: open >= 0 ? i === open : a === "play" };
        })}
        focusIndex={open >= 0 ? -1 : at}
      />
    </div>
  );
}

/** The left edge of a button on the page, for the list that opens over it. One layout read, as the list opens. */
export function buttonLeft(root: HTMLElement | null, i: number): number {
  let el = root?.querySelectorAll<HTMLElement>(".ply-btns .sg-btn")[i] ?? null;
  let x = 0;
  while (el && el !== root) {
    x += el.offsetLeft;
    el = el.offsetParent as HTMLElement | null;
  }
  return x;
}

export interface PlayerBarProps extends Omit<BarButtonsProps, "at"> {
  heading: string;
  /** "Playing", "Buffering…", or what the party does. */
  state: string;
  pos: number;
  dur: number;
  badges: readonly string[];
  focus: BarFocus;
  /** The remote is not on the timeline though not on the buttons either: the Up next card has it. */
  away?: boolean;
}

/** Over a film that plays: what it is and where it is, and the buttons once the remote is on them. */
export function PlayerBar({ heading, state, pos, dur, badges, focus, away, ...buttons }: PlayerBarProps) {
  const full = focus.area === "buttons";
  const h = full ? BAR.full : BAR.slim;
  return (
    <GlassRoot mode="flat" class="ply-osd">
      <Glass x={BAR.x} y={BAR.bottom - h} w={BAR.w} h={h} class="ply-controls">
        <div class="ply-row">
          <span class="ply-title">{heading}</span>
          <span class="ply-state">{state}</span>
        </div>
        <Timeline pos={pos} dur={dur} on={!full && !away} />
        <div class="ply-row">
          <div class="ply-badges">
            {badges.map((b) => (
              <span key={b} class="ply-badge">
                {b}
              </span>
            ))}
          </div>
          <span class="ply-time">
            {!full && <span class="ply-hint">{tr("Down · Options")}</span>}
            <b>{clock(pos)}</b> / {clock(dur)}
          </span>
        </div>
        {full && <BarButtons {...buttons} at={focus.i} />}
      </Glass>
    </GlassRoot>
  );
}
