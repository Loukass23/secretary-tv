// The hand on night mode (night.ts): the header's moon, the player's options and the control centre all press it here.
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { brightness, cycleMode, type NightSettings, nightOn, nightTurns, stepNight, switchNight } from "./night.ts";
import { type DashboardSettings, hourLabel, loadSettings, NIGHT_MODE_LABEL, saveSettings } from "./settings.ts";

/** The room's light, from the TV's sensor through SmartThings (Secretary's app.tsx sets it); null without one. */
let lux: number | null = null;
export const setRoomLight = (v: number | null) => void (lux = v);

/** Steps this close together are one walk along the slider: it goes back to the level it left from when it ends on off. */
const WALK_MS = 4000;
let walk = { level: 0, at: 0 };

export const nightNow = (n: NightSettings = loadSettings().night, at = new Date()) => ({ on: nightOn(n, at, lux), level: brightness(n, at, lux), lux });
/** What a film is at: 100 when night mode leaves films alone. */
export const filmLevel = (n: NightSettings = loadSettings().night): number => (n.films ? nightNow(n).level : 100);

/** Saves a change to night mode, for every screen at once. */
const saveNight = (night: NightSettings) => void saveSettings({ ...loadSettings(), night });

/** The next mode. Over a film that is left alone, one that darkens takes films in, or it would do nothing there. */
export function pressMode(dir: -1 | 1, film = false): void {
  const n = cycleMode(loadSettings().night, dir);
  saveNight(film && n.mode !== "off" ? { ...n, films: true } : n);
}

/** The two lines of night mode in the player's options and the control centre: a slider, then the mode. */
export const nightLines = (n: NightSettings, film: boolean) => {
  const level = film ? filmLevel(n) : nightNow(n).level;
  return [
    { id: "night.level", label: tr("Brightness"), value: tr("{n}%", { n: level }), meter: level / 100 },
    { id: "night.mode", label: tr("Night mode"), value: tr(NIGHT_MODE_LABEL[n.mode]) },
  ];
};

/** What the moon was just set to, in one line: automatic by day looks the same as off. */
export function nightSaid(s: DashboardSettings = loadSettings(), at = new Date()): string {
  const n = s.night;
  if (n.mode === "off") return tr("Night mode off");
  if (n.mode === "on") return tr("Night mode on · {n}%", { n: n.level });
  const turns = nightTurns(n, at, lux);
  if (!turns) return tr("Night mode automatic");
  const time = hourLabel(turns.getHours(), s.general.clockFormat);
  return nightOn(n, at, lux) ? tr("Night mode automatic · on until {time}", { time }) : tr("Night mode automatic · off until {time}", { time });
}

/** One press on the brightness: a step darker or brighter, or 0 for OK, on or off. Over a film it takes films in, or it would do nothing there. */
export function pressNight(dir: -1 | 0 | 1, film = false, at = new Date()): void {
  const n = loadSettings().night;
  if (film && !n.films) return dir > 0 ? undefined : saveNight({ ...switchNight(n, true, at, lux), films: true });
  if (at.getTime() - walk.at > WALK_MS) walk.level = n.level;
  if (dir) walk.at = at.getTime();
  saveNight(stepNight(n, dir, at, lux, walk.level));
}
