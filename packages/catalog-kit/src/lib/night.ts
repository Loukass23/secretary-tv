// Night mode (docs/launcher.md, "Night mode"): one flat layer over everything Secretary shows, films included when asked for, that darkens the
// picture and warms it. It is the TV's, not the profile's. It never touches the backlight: no TV lets a page do that.
//
// Three modes, which the header's moon goes through: off, on, and automatic, by the hours or by the room's light. A press on
// the brightness while it is automatic holds until the hours change next.
export const NIGHT_MODES = ["off", "on", "auto"] as const;
export const FOLLOWS = ["hours", "room"] as const;
export const WARMTHS = ["off", "light", "strong"] as const;

export interface NightSettings {
  mode: (typeof NIGHT_MODES)[number];
  /** What automatic goes by. */
  follows: (typeof FOLLOWS)[number];
  /** The brightness while it is on, in percent. */
  level: number;
  warm: (typeof WARMTHS)[number];
  /** Over films and videos too. */
  films: boolean;
  /** Its hours, on the clock: 22 to 7. */
  from: number;
  to: number;
  /** Automatic, switched by hand against what it follows, until this time. */
  hold: { on: boolean; until: number } | null;
}

export const DEFAULT_NIGHT: NightSettings = { mode: "off", follows: "hours", level: 60, warm: "light", films: true, from: 22, to: 7, hold: null };
export const NIGHT_STEP = 10;
/** The levels, darkest first. 100% is night mode off, so it is none of them. */
export const NIGHT_LEVELS: readonly number[] = [20, 30, 40, 50, 60, 70, 80, 90];
/** A room this dark, by the TV's light sensor through SmartThings (lux). */
const LUX_DARK = 20;
const DAY = 86_400_000;

/** What was saved, each field that makes no sense back at its default. */
export function nightOf(v: unknown): NightSettings {
  const n = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const D = DEFAULT_NIGHT;
  const one = <T,>(list: readonly T[], x: unknown, or: T): T => (list.includes(x as T) ? (x as T) : or);
  const hour = (x: unknown, or: number) => (Number.isInteger(x) && (x as number) >= 0 && (x as number) < 24 ? (x as number) : or);
  const h = n.hold as NightSettings["hold"];
  return {
    mode: one(NIGHT_MODES, n.mode, D.mode),
    follows: one(FOLLOWS, n.follows, D.follows),
    level: one(NIGHT_LEVELS, n.level, D.level),
    warm: one(WARMTHS, n.warm, D.warm),
    films: n.films !== false,
    from: hour(n.from, D.from),
    to: hour(n.to, D.to),
    hold: h && typeof h.on === "boolean" && Number.isFinite(h.until) ? { on: h.on, until: h.until } : null,
  };
}

/** The Dim setting from before night mode, the same as it was: never over a film, no colour. Null when it was off. */
export function nightFromDim(dim: unknown): NightSettings | null {
  const level = { low: 80, medium: 60, high: 40, auto: 60 }[String(dim)];
  return level ? { ...DEFAULT_NIGHT, mode: dim === "auto" ? "auto" : "on", follows: "room", level, warm: "off", films: false } : null;
}

/** What the hours or the room say, whatever was switched by hand. Without a sensor (`lux` null), the room is the hours. */
function due(n: NightSettings, at: Date, lux: number | null): boolean {
  if (n.mode !== "auto") return n.mode === "on";
  if (n.follows === "room" && lux !== null) return lux <= LUX_DARK;
  const h = at.getHours();
  return n.from < n.to ? h >= n.from && h < n.to : h >= n.from || h < n.to;
}

export function nightOn(n: NightSettings, at: Date, lux: number | null): boolean {
  const left = n.hold ? n.hold.until - at.getTime() : 0;
  // More than a day left: the TV's clock was wrong when it was set, or is now.
  return n.hold && left > 0 && left <= DAY + 3_600_000 ? n.hold.on : due(n, at, lux);
}

/** What the screen is at, in percent: 100 while it is off. */
export const brightness = (n: NightSettings, at: Date, lux: number | null): number => (nightOn(n, at, lux) ? n.level : 100);

/** The next time the clock reads one of its two hours. */
function nextHour(n: NightSettings, at: Date): Date {
  const next = [n.from, n.to].map((h) => {
    const d = new Date(at);
    d.setHours(h, 0, 0, 0);
    if (d <= at) d.setDate(d.getDate() + 1);
    return d;
  });
  return next[0] < next[1] ? next[0] : next[1];
}

/** When it changes by itself, by the hours; null when nothing will change it, or only the room will. */
export function nightTurns(n: NightSettings, at: Date, lux: number | null): Date | null {
  if (n.mode !== "auto" || (n.follows === "room" && lux !== null)) return null;
  const now = nightOn(n, at, lux);
  let t = at;
  for (let i = 0; i < 4; i++) {
    t = nextHour(n, t);
    if (nightOn(n, t, lux) !== now) return t;
  }
  return null;
}

/** The next mode either way: off, on, automatic, off again. What was held by hand goes with the old one. */
export const cycleMode = (n: NightSettings, dir: -1 | 1): NightSettings => ({ ...n, mode: NIGHT_MODES[(NIGHT_MODES.indexOf(n.mode) + dir + NIGHT_MODES.length) % NIGHT_MODES.length], hold: null });

/** On or off by hand. */
export function switchNight(n: NightSettings, on: boolean, at: Date, lux: number | null): NightSettings {
  if (n.mode !== "auto") return { ...n, mode: on ? "on" : "off", hold: null };
  return { ...n, hold: due(n, at, lux) === on ? null : { on, until: nextHour(n, at).getTime() } };
}

/**
 * One press on a brightness: Left and Right are a step (100% is off), 0 is OK, on or off. `kept` is the level to go back to
 * when the steps end on off, so that walking up to 100% does not lose the night's own level.
 */
export function stepNight(n: NightSettings, dir: -1 | 0 | 1, at: Date, lux: number | null, kept = n.level): NightSettings {
  const cur = brightness(n, at, lux);
  if (!dir) return switchNight(n, cur === 100, at, lux);
  const level = Math.max(NIGHT_LEVELS[0], Math.min(100, cur + dir * NIGHT_STEP));
  return level === 100 ? { ...switchNight(n, false, at, lux), level: kept } : { ...switchNight(n, true, at, lux), level };
}

/** How much of the picture the tint takes. Low, because it lifts black as well: a film's black bars turn a very dark brown. */
const TINT: Record<NightSettings["warm"], number> = { off: 0, light: 0.07, strong: 0.14 };
const WARM = [255, 122, 26] as const;

/** The layer: the tint under the dark, worked out as the one flat colour that looks the same, so the TV blends once. */
export function nightLayer(level: number, warm: NightSettings["warm"]): { background: string; opacity: number } {
  const light = level / 100;
  const tint = TINT[warm];
  const opacity = 1 - light * (1 - tint);
  const c = WARM.map((v) => (opacity ? Math.round((v * light * tint) / opacity) : 0));
  return { background: `rgb(${c.join(", ")})`, opacity: Math.round(opacity * 1000) / 1000 };
}
