// Parses reminder prompts and turns spoken due phrases ("in 20 minutes", "tomorrow at 8", "at 18:00", "tonight")
// into both a display label (`due`) and an epoch timestamp (`dueAt`) relative to an injected `now` clock.
import { currentLang, localeTag, tr } from "@secretary/tv-kit/src/i18n.ts";
import { ending, firstOf, type Heard, vocabulary } from "./vocabulary.ts";

export interface ParsedReminder {
  text: string;
  due?: string;
  dueAt?: number;
}

const WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

export function atLocal(base: Date, dayOffset: number, hour: number, minute = 0): number {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hour, minute, 0, 0).getTime();
}

function resolveHour(rawHour: number, meridiem: string | undefined, eveningHint: boolean): number | null {
  const m = meridiem?.toLowerCase();
  if (m === "am") {
    if (rawHour < 1 || rawHour > 12) return null;
    return rawHour === 12 ? 0 : rawHour;
  }
  if (m === "pm") {
    if (rawHour < 1 || rawHour > 12) return null;
    return rawHour === 12 ? 12 : rawHour + 12;
  }
  if (rawHour < 0 || rawHour > 23) return null;
  if (eveningHint && rawHour >= 1 && rawHour <= 11) return rawHour + 12;
  return rawHour;
}

function dueInEnglish(raw: string, now: Date): number | undefined {
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return undefined;

  if (s === "in half an hour" || s === "half an hour") return now.getTime() + 30 * 60_000;

  const rel = s.match(/^(?:in\s+)?(an?|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*(hours?|hrs?|minutes?|mins?)$/);
  if (rel) {
    const n = WORDS[rel[1]] ?? Number(rel[1]);
    if (!Number.isFinite(n) || n <= 0) return undefined;
    const mult = rel[2].startsWith("h") ? 60 * 60_000 : 60_000;
    return now.getTime() + n * mult;
  }

  // "tomorrow at 8", "tomorrow 8:30 pm", "tomorrow evening at 8", "tonight at 9"
  const dayClock =
    s.match(/^(tomorrow(?: morning| evening| night)?|tonight|this evening|today)\s+(?:(?:at|by)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/) ??
    s.match(/^(?:(?:at|by)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(tomorrow|tonight|this evening|today)$/);
  if (dayClock) {
    const dayFirst = /^(?:tomorrow|tonight|this|today)/.test(dayClock[1]);
    const word = dayFirst ? dayClock[1] : dayClock[4];
    const rawH = Number(dayFirst ? dayClock[2] : dayClock[1]);
    const min = Number((dayFirst ? dayClock[3] : dayClock[2]) ?? 0);
    const mer = dayFirst ? dayClock[4] : dayClock[3];
    if (min < 0 || min > 59) return undefined;
    const evening = /tonight|evening|night/.test(word);
    const h = resolveHour(rawH, mer, evening);
    if (h === null) return undefined;
    const offset = word.startsWith("tomorrow") ? 1 : 0;
    const target = atLocal(now, offset, h, min);
    return offset === 0 && target <= now.getTime() ? atLocal(now, 1, h, min) : target;
  }

  // Bare clock: "18:00", "8pm", "9:30 am", "7"
  const clock = s.match(/^(?:(?:at|by)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (clock) {
    const rawH = Number(clock[1]);
    const min = Number(clock[2] ?? 0);
    const mer = clock[3];
    if (min < 0 || min > 59) return undefined;
    const h = resolveHour(rawH, mer, false);
    if (h === null) return undefined;
    const first = atLocal(now, 0, h, min);
    if (first > now.getTime()) return first;
    // Ambiguous 1..11 without am/pm ("at 7" asked in the afternoon): try 19:00 today before 07:00 tomorrow.
    if (!mer && rawH >= 1 && rawH <= 11 && !clock[2]) {
      const pm = atLocal(now, 0, rawH + 12, min);
      if (pm > now.getTime()) return pm;
    }
    return atLocal(now, 1, h, min);
  }

  if (s === "tomorrow" || s === "tomorrow morning") return atLocal(now, 1, 9, 0);
  if (s === "tomorrow evening" || s === "tomorrow night") return atLocal(now, 1, 20, 0);
  if (s === "tonight" || s === "this evening") {
    const t = atLocal(now, 0, 20, 0);
    return t > now.getTime() ? t : now.getTime() + 60 * 60_000;
  }
  if (s === "today") {
    const t = atLocal(now, 0, 18, 0);
    return t > now.getTime() ? t : now.getTime() + 60 * 60_000;
  }
  return undefined;
}

/** How a language asks for a reminder. */
export interface ReminderWords {
  hear(prompt: string): Heard;
  /** "Remind me to", with the rest as its last group. */
  lead: RegExp;
  /** A time that ends the rest, as the last group; the task is what comes before. The first that reads as a time counts. */
  after: readonly RegExp[];
  /** A time said before the task ("at 20:00 to check the oven"): the time, then the task as the last group. */
  before: RegExp;
  /** Between the two, what tells a fact ("that") from something to do: an hour in a fact is the fact's own. */
  fact: RegExp;
  /** Puts an hour behind a day: "tomorrow", "at", "8". */
  at: string;
  due(raw: string, now: Date): number | undefined;
}

const IN_EN = "in\\s+(?:half\\s+an\\s+hour|(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|\\d+)\\s*(?:hours?|hrs?|minutes?|mins?))";
const DAY_EN = "(?:tomorrow(?:\\s+(?:morning|evening|night))?|tonight|this\\s+evening|today)";
const CLOCK_EN = "\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?";

export const REMINDER_EN: ReminderWords = {
  hear: (prompt) => ({ flat: prompt.trim(), said: prompt.trim() }),
  lead: /^(?:remind\s+me\s+to|add\s+(?:a\s+)?reminder(?:\s+to)?|remind\s+me|reminder:?)\s+(.+)$/i,
  after: [
    // "in 20 minutes", "in half an hour", "in 2 hours"
    /\s+(in\s+(?:half\s+an\s+hour|(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*(?:hours?|hrs?|minutes?|mins?)))$/i,
    // "tomorrow at 8", "tonight at 9:30 pm", "on tomorrow at 8"
    /\s+(?:on\s+)?((?:tomorrow(?:\s+(?:morning|evening|night))?|tonight|this\s+evening|today)\s+(?:(?:at|by)\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/i,
    // "at 8 tomorrow", "by 9pm tonight"
    /\s+(?:at|by)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+(?:tomorrow|tonight|this\s+evening|today))$/i,
    // "at 18:00", "at 8pm", "by 9:30 am"
    /\s+(?:at|by|on)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/i,
    // "by tomorrow", "tonight", "tomorrow morning"
    /\s+(?:(?:at|by|on)\s+)?(tomorrow\s+(?:morning|evening|night)|tomorrow|tonight|this\s+evening|today)$/i,
  ],
  before: new RegExp(`^(?:(?:at|by|on|for)\\s+)?(${IN_EN}|${DAY_EN}(?:\\s+(?:(?:at|by)\\s+)?${CLOCK_EN})?|${CLOCK_EN}(?:\\s+${DAY_EN})?)\\s+(?:to|that|about)\\s+(.+)$`, "i"),
  fact: /\bthat\b/i,
  at: "at",
  due: dueInEnglish,
};

/** Parses a standalone due string ("in 20 minutes", "tomorrow at 8", "18:00", "tonight") against `now`. */
export const parseDueTime = (raw: string, now: Date): number | undefined => firstOf(vocabulary("reminder", REMINDER_EN), (w) => w.due(raw, now)) ?? undefined;

/** The task and its time from what follows "remind me to". */
function readTask(rest: Heard, now: Date, w: ReminderWords): ParsedReminder | null {
  if (!rest.said.trim()) return null;
  const timed = (task: string, time: string): ParsedReminder | null => {
    const text = task.trim();
    const due = time.replace(/\s+/g, " ").trim();
    const dueAt = w.due(due, now);
    return text && dueAt !== undefined ? { text, due, dueAt } : null;
  };
  const timeLast = (h: Heard): ParsedReminder | null =>
    firstOf(w.after, (re) => {
      const hit = h.flat.match(re);
      return hit?.index === undefined ? null : timed(h.said.slice(0, hit.index), ending(h, hit[1]).said);
    });
  const first = rest.flat.match(w.before);
  if (first) {
    const from = rest.flat.indexOf(first[1]);
    const to = from + first[1].length;
    const time = rest.said.slice(from, to);
    const task = ending(rest, first[2]);
    // "Tomorrow to call mum at 8": the day before and the hour behind are one time.
    const hour = w.fact.test(rest.flat.slice(to, -first[2].length)) ? null : timeLast(task);
    const got = (hour && timed(hour.text, `${time} ${w.at} ${hour.due}`)) ?? timed(task.said, time);
    if (got) return got;
  }
  return timeLast(rest) ?? { text: rest.said.trim() };
}

export const parseReminder = (prompt: string, now = new Date()): ParsedReminder | null =>
  firstOf(vocabulary("reminder", REMINDER_EN, prompt), (w) => {
    const heard = w.hear(prompt);
    const m = heard.flat.match(w.lead);
    return m && readTask(ending(heard, m[1]), now, w);
  });

/** A reminder typed on its own, without "remind me to" ("call mum tomorrow at 8"). */
export function parseTask(text: string, now = new Date()): ParsedReminder {
  const all = vocabulary("reminder", REMINDER_EN).map((w) => readTask(w.hear(text), now, w));
  return all.find((r) => r?.due) ?? all[0] ?? { text };
}

/**
 * When a reminder is due, in the page's language. English shows the words it was asked with. French, and a reminder kept
 * in the other language, is drawn from the time itself, so that a saved one follows the language.
 */
export function dueLabel({ due, dueAt }: { due?: string; dueAt?: number }, now = new Date()): string | undefined {
  if (dueAt === undefined || (currentLang() === "en" && due && dueInEnglish(due, now) !== undefined)) return due;
  const at = new Date(dueAt);
  const time = at.toLocaleTimeString(localeTag(), { hour: "2-digit", minute: "2-digit" });
  const days = Math.round((atLocal(at, 0, 12) - atLocal(now, 0, 12)) / 86_400_000);
  if (days === 0) return time;
  const day = days === 1 ? tr("tomorrow") : at.toLocaleDateString(localeTag(), days > 1 && days < 7 ? { weekday: "long" } : { day: "numeric", month: "short" });
  return `${day} ${time}`;
}
