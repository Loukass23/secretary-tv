// The line the assistant's ball opens into (VoiceWave.tsx): where its bars stand and how tall they are.

/** idle: the ball at rest; listening: blue, the viewer's voice; thinking: the ball beats; speaking: warm, Secretary's. */
export type WaveState = "idle" | "listening" | "thinking" | "speaking";

/** Bars on each side of the middle one. */
export const SIDE = 7;
const GAP = 30;
export const BAR = { w: 12, h: 30 } as const;
export const BALL = 40;
/** How much of the voice each bar takes, from the middle out: a line that only tapered would look like an arrow. */
const SHAPE = [1, 0.72, 0.9, 0.6, 0.74, 0.46, 0.5, 0.3] as const;
/** Frames a sound takes to get from one bar to the next. */
export const DELAY = 2;

/**
 * Where bar `i` (0 the middle, negative to the left) stands and how tall: `open` is how far the ball has parted, `loud` the
 * voice as it reaches this bar, `h` the room there is. A silent bar is a dot, as wide as it is high.
 */
export function barAt(i: number, open: number, loud: number, h: number): { x: number; scale: number } {
  const dot = BAR.w / BAR.h;
  const tall = (h * 0.8) / BAR.h;
  return { x: i * GAP * open, scale: dot + (tall - dot) * loud * SHAPE[Math.abs(i)] * open };
}

/** The line's own motion where no voice drives it: a swell that runs outwards, low while it waits for one. */
export const swell = (state: WaveState, i: number, ms: number): number =>
  state === "speaking" ? 0.38 + 0.26 * Math.sin(ms / 130 - Math.abs(i) * 0.8) : 0.05 + 0.05 * Math.sin(ms / 260 - Math.abs(i) * 0.6);
