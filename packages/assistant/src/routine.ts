// Multi-effect routines ("goodnight", "movie night", "good morning"): one prompt runs a light scene, checks open
// reminders, and pulls tomorrow's (or today's) forecast or film picks together. Each effect runs under allSettled so
// a missing SmartThings setup or offline forecast never blocks the rest of the answer. Goodnight and movie night set the
// viewer's Off and Cinema moods when the caller has moods (`fx.mood`, Secretary's moods.ts), so a mood changed in
// Settings › SmartThings changes the routine too; morning has no mood and brings the warm lights up.
import { tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import { type Answer, describeIntent, type Effects, moodOrLights, sayTomorrowWeather, sayWeather } from "./route.ts";
import { firstOf, type Heard, hearEnglish, vocabulary } from "./vocabulary.ts";

export type RoutineKind = "goodnight" | "movie_night" | "morning";

export interface RoutineWords {
  hear(prompt: string): Heard;
  goodnight: RegExp;
  movieNight: RegExp;
  morning: RegExp;
  /** A greeting said all day long ("bonjour"): the morning's routine before noon, and only a hello after. */
  hello?: RegExp;
}

export const ROUTINE_EN: RoutineWords = {
  hear: hearEnglish,
  goodnight: /^(?:good\s*night|bedtime|(?:i(?:'m| am)\s+)?going\s+to\s+(?:bed|sleep)|time\s+for\s+bed)$/,
  movieNight: /^(?:movie\s+night|film\s+night|(?:it(?:'s| is)\s+)?movie\s+time)$/,
  morning: /^(?:good\s+morning|morning\s+routine)$/,
};

export const parseRoutine = (prompt: string, now = new Date()): RoutineKind | null =>
  firstOf(vocabulary("routine", ROUTINE_EN, prompt), (w) => {
    const p = w.hear(prompt).flat;
    if (w.goodnight.test(p)) return "goodnight";
    if (w.movieNight.test(p)) return "movie_night";
    return w.morning.test(p) || (now.getHours() < 12 && w.hello?.test(p)) ? "morning" : null;
  });

function reminderBrief(open: readonly string[]): string {
  if (open.length === 0) return tr("No open reminders.");
  if (open.length === 1) return tr("1 reminder open: “{what}”.", { what: open[0] });
  return tr("{n} reminders open, first “{what}”.", { n: open.length, what: open[0] });
}

export async function runRoutine(kind: RoutineKind, fx: Effects): Promise<Answer> {
  const open = fx.openReminders();

  if (kind === "goodnight") {
    const [lightsRes, weatherRes] = await Promise.allSettled([
      moodOrLights(fx, "off", { scene: "off" }),
      fx.weather ? fx.weather() : Promise.resolve(null),
    ]);
    const lightsOk = lightsRes.status === "fulfilled";
    const w = weatherRes.status === "fulfilled" ? weatherRes.value : null;
    const wx = w ? (sayTomorrowWeather(w) ?? sayWeather(w)) : "";
    const reply = [lightsOk ? tr("🌙 Lights off.") : tr("🌙 Goodnight."), wx, reminderBrief(open)].filter(Boolean).join(" ");
    return {
      reply,
      action: lightsOk ? "domotics_updated" : w ? "weather" : "briefing",
    };
  }

  if (kind === "movie_night") {
    const [lightsRes, findRes] = await Promise.allSettled([
      moodOrLights(fx, "cinema", { scene: "cinema" }),
      fx.find ? fx.find({ kind: "movie" }) : Promise.resolve([]),
    ]);
    const lightsOk = lightsRes.status === "fulfilled";
    const results = findRes.status === "fulfilled" ? findRes.value : [];
    const reminders = open.length ? trn(open.length, " ({n} reminder open)", " ({n} reminders open)") : "";
    if (results.length) {
      const reply = lightsOk
        ? tr("🎬 Cinema lights set{reminders} — here are tonight's films.", { reminders })
        : tr("🎬 Here are tonight's films{reminders}.", { reminders });
      return { reply, action: "watch", query: describeIntent({ kind: "movie" }), results };
    }
    return {
      reply: lightsOk ? tr("🎬 Cinema lights set{reminders}.", { reminders }) : tr("🎬 Movie night{reminders}: couldn't reach the catalog.", { reminders }),
      action: lightsOk ? "domotics_updated" : "briefing",
    };
  }

  // "morning"
  const [lightsRes, weatherRes] = await Promise.allSettled([
    fx.lights({ scene: "warm" }),
    fx.weather ? fx.weather() : Promise.resolve(null),
  ]);
  const lightsOk = lightsRes.status === "fulfilled";
  const w = weatherRes.status === "fulfilled" ? weatherRes.value : null;
  const wx = w ? sayWeather(w) : "";
  const reply = [lightsOk ? tr("☀️ Warm lights on.") : tr("☀️ Good morning."), wx, reminderBrief(open)].filter(Boolean).join(" ");
  return {
    reply,
    action: w ? "weather" : lightsOk ? "domotics_updated" : "briefing",
  };
}
