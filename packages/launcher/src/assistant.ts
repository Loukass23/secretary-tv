// Ask Nest on the TV: types, wave status, greeting and theme/ripple helpers (docs/launcher.md).
import type { WaveState } from "@secretary/tv-kit/src/glass/index.ts";
import { dueLabel, firstOf, hear, type ThemeWords, vocabulary } from "@secretary/assistant";
import { tr, trn } from "@secretary/tv-kit";
import type { SearchResult } from "./apps.ts";

export interface AssistantTurn {
  id: number;
  prompt: string;
  reply: string;
  action: string;
  source: "tv";
  at: number;
  query?: string;
  results?: SearchResult[];
}

export interface AssistantState {
  rev: number;
  turns: AssistantTurn[];
}

/** Why a clip gave no words: no assistant connected, nobody spoke, or transcription failed. */
export class VoiceError extends Error {
  readonly reason: "no-assistant" | "no-speech" | "failed";
  constructor(reason: VoiceError["reason"]) {
    super(reason);
    this.reason = reason;
  }
}

export type { Weather } from "@secretary/assistant";

export interface WaveInputs {
  /** The microphone or TV keyboard is open for a prompt. */
  listening: boolean;
  /** A prompt from this TV is waiting for its answer. */
  asking: boolean;
  /** An answer arrived in the last few seconds (or is being read aloud). */
  answered: boolean;
}

export function waveState({ listening, asking, answered }: WaveInputs): WaveState {
  if (listening) return "listening";
  if (asking) return "thinking";
  return answered ? "speaking" : "idle";
}

/** What the panel's status line says for each state, through `tr`. */
export const WAVE_STATUS: Record<WaveState, string> = {
  idle: "",
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "",
};

/** What the assistant says beside its orb while it is not focused: a greeting, then the open reminders. */
export interface Briefing {
  greeting: string;
  /** "2 reminders", then the first three with their time when they have one. */
  lines: string[];
}

export function briefing(now: Date, name: string | undefined, open: readonly { text: string; due?: string; dueAt?: number }[]): Briefing {
  const h = now.getHours();
  const hello = h < 12 ? tr("Good morning") : h < 18 ? tr("Good afternoon") : tr("Good evening");
  const who = name?.trim();
  return {
    greeting: `${hello}${who ? `, ${who}` : ""}`,
    lines: [
      open.length === 0 ? tr("No reminders") : trn(open.length, "{n} reminder", "{n} reminders"),
      ...open.slice(0, 3).map((r) => [r.text, dueLabel(r, now)].filter(Boolean).join(" · ")),
    ],
  };
}

export type ThemePref = "auto" | "day" | "night";
export const THEME_PREFS: readonly ThemePref[] = ["auto", "day", "night"];

/** Room light (lux, from the TV's sensor through SmartThings) above which auto picks Daylight, and below which Night. */
const LUX_DAY = 150;
const LUX_NIGHT = 60;

/**
 * Auto follows the room when the TV's light sensor reads clearly bright or dark (about 35 lux with lamps on at night),
 * and the clock otherwise: Daylight from 07:00 to 18:59.
 */
export function themeFor(pref: ThemePref, hour: number, lux: number | null = null): "day" | "night" {
  if (pref !== "auto") return pref;
  if (lux !== null && lux >= LUX_DAY) return "day";
  if (lux !== null && lux < LUX_NIGHT) return "night";
  return hour >= 7 && hour < 19 ? "day" : "night";
}

/**
 * The Theme item and the Green key: every press flips what the screen shows, Night to Daylight or back. A flip that
 * lands on what automatic would show now goes back to automatic, so automatic is never more than a press away and no
 * press leaves the look as it was.
 */
export function flipTheme(pref: ThemePref, hour: number, lux: number | null = null): ThemePref {
  const next = themeFor(pref, hour, lux) === "day" ? "night" : "day";
  return themeFor("auto", hour, lux) === next ? "auto" : next;
}

const THEME_EN: ThemeWords = {
  named: /\b(?:theme|mode|look)\b|^(?:daylight|night ?mode)$/,
  auto: /\b(?:auto|automatic)\b/,
  day: /\b(?:light|day|daylight|bright)\b/,
  night: /\b(?:dark|night)\b/,
};

/** Theme prompts Nest answers itself: "light theme", "dark mode", "auto theme". */
export const themePrompt = (prompt: string): ThemePref | null =>
  firstOf(vocabulary("theme", THEME_EN, prompt), (w) => {
    const p = hear(prompt).flat;
    return w.named.test(p) ? THEME_PREFS.find((t) => w[t].test(p)) : null;
  });

/**
 * The lights' ripple on request, to try it without reopening Nest or another app: "ripple test", "test the launch
 * ripple". The quick one is for "launch" (or app, quick), the slow one otherwise.
 */
export function ripplePrompt(prompt: string): "open" | "launch" | null {
  const p = prompt.trim().toLowerCase();
  if (!/\bripple\b/.test(p)) return null;
  return /\b(?:launch|apps?|quick|fast)\b/.test(p) ? "launch" : "open";
}
