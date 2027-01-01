// The assistant's ball, which opens into a line when it listens or speaks: it parts into a row of round dots, the dots rise
// into bars with the voice, from the middle outwards, and close into the ball again. Flat colour and nothing thinner than a
// dot: on a projector the three hairlines and the glossy ball there were before broke up into dashes and a white disc.
// Transform and opacity only, one layer to a bar and none while it is closed (docs/performance.md, "Voice").
import { useEffect, useRef } from "preact/hooks";
import { BALL, BAR, barAt, DELAY, SIDE, swell, type WaveState } from "./wave.ts";

export type { WaveState } from "./wave.ts";

function orbSvg(c0: string, c1: string, c2: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="b" cx=".4" cy=".34" r=".72">` +
    `<stop offset="0" stop-color="${c0}"/><stop offset=".55" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/>` +
    `</radialGradient></defs><circle cx="50" cy="50" r="48" fill="url(#b)"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// No white in them: a bright screen shows the whole ball in it.
export const WAVE_ORB = orbSvg("#ffa63d", "#ff7a1a", "#d9500f");
export const WAVE_ORB_LISTEN = orbSvg("#4db5f7", "#1b8fe0", "#1763b8");

let level: number | null = null;
const listeners = new Set<() => void>();

/** How loud the voice is now, 0..1; null hands the line back to its state's own motion. */
export function setWaveLevel(v: number | null) {
  const next = v === null ? null : Math.max(0, Math.min(1, v));
  if (next === level) return;
  level = next;
  for (const l of listeners) l();
}

const INDEX = Array.from({ length: 2 * SIDE + 1 }, (_, k) => k - SIDE);
const opened = (s: WaveState) => s === "listening" || s === "speaking";

export function VoiceWave({ x, y, w, h, state }: { x: number; y: number; w: number; h: number; state: WaveState }) {
  const root = useRef<HTMLDivElement>(null);
  const now = useRef(state);
  now.current = state;
  const wake = useRef(() => {});

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const bars = Array.from(el.querySelectorAll<HTMLElement>(".sg-wave-bar"));
    /** The voice of the last frames, newest first: what bar `i` shows was said `i` steps ago. */
    const heard = new Array<number>(SIDE * DELAY + 1).fill(0);
    let open = 0;
    let eased = 0;
    let frame = 0;
    let last = 0;
    const tick = (t: number) => {
      frame = 0;
      const calm = document.documentElement.dataset.sgMotion === "reduced";
      // In time, not in frames: a slow TV opens it as fast.
      const dt = last ? Math.min(64, t - last) : 16;
      last = t;
      const to = opened(now.current) ? 1 : 0;
      open = calm || Math.abs(to - open) < 0.004 ? to : open + (to - open) * (1 - Math.exp(-dt / 85));
      const d = (level ?? 0) - eased;
      eased += d * (1 - Math.exp(-dt / (d > 0 ? 28 : 120)));
      heard.unshift(eased);
      heard.pop();
      bars.forEach((b, k) => {
        const i = INDEX[k];
        const own = calm ? 0 : swell(now.current, i, t);
        const at = barAt(i, open, level === null ? own : Math.max(heard[Math.abs(i) * DELAY], Math.min(own, 0.1)), h);
        b.style.transform = `translate3d(${at.x.toFixed(1)}px, 0, 0) scaleY(${at.scale.toFixed(3)})`;
      });
      if (open > 0 || to) frame = requestAnimationFrame(tick);
      else last = 0;
    };
    wake.current = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    listeners.add(wake.current);
    wake.current();
    return () => {
      listeners.delete(wake.current);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [h]);
  useEffect(() => wake.current(), [state]);

  const ball = Math.min(BALL, h * 0.6);
  return (
    <div ref={root} class={`sg-wave is-${state}`} style={{ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }}>
      <span class="sg-wave-bars">
        {INDEX.map((i) => (
          <i
            key={i}
            class="sg-wave-bar"
            style={{ width: `${BAR.w}px`, height: `${BAR.h}px`, left: `calc(50% - ${BAR.w / 2}px)`, top: `${(h - BAR.h) / 2}px`, opacity: 1 - Math.abs(i) * 0.09 }}
          />
        ))}
      </span>
      <span class="sg-wave-orb" style={{ backgroundImage: WAVE_ORB, width: `${ball}px`, height: `${ball}px`, left: `calc(50% - ${ball / 2}px)`, top: `${(h - ball) / 2}px` }} />
    </div>
  );
}
