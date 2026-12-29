// What the assistant listens for in each language (docs/launcher.md, "In French"). Every parser has its English words
// beside it. French ones are all in french.ts, which is read only where French is spoken, and hands them over here. On a
// French page a prompt is tried with them first, then with the English ones when it has English in it, so "play Dune" still works.
import { currentLang } from "@secretary/tv-kit/src/i18n.ts";
import type { HomeWords } from "@secretary/smartthings/src/home.ts";
import type { FollowUpWords } from "./followup.ts";
import type { WatchWords } from "./intent.ts";
import type { LibraryWords } from "./library-intent.ts";
import type { ReminderWords } from "./reminder.ts";
import type { AskWords } from "./route.ts";
import type { RoutineWords } from "./routine.ts";
import type { TitleWords } from "./title-qa.ts";

export interface Vocabulary {
  watch: WatchWords;
  library: LibraryWords;
  reminder: ReminderWords;
  routine: RoutineWords;
  title: TitleWords;
  followUp: FollowUpWords;
  ask: AskWords;
  home: HomeWords;
  theme: ThemeWords;
}

/** Secretary's own look by voice (launcher assistant.ts, `themePrompt`). */
export interface ThemeWords {
  named: RegExp;
  auto: RegExp;
  day: RegExp;
  night: RegExp;
}

let french: { words: Vocabulary; english: RegExp } | undefined;

/** Hands over the French words, with what tells that a prompt has English in it. */
export function understand(words: Vocabulary, english: RegExp): void {
  french = { words, english };
}

/**
 * One prompt in the two shapes the parsers need: `flat` to match on (lower case, and for French without accents, hyphens
 * or curly quotes), and `said`, the same length, letter for letter as it was typed.
 */
export interface Heard {
  flat: string;
  said: string;
}

/** One sign for each sign of `s`, so that a place in one is the same place in the other. */
const plain = (s: string): string =>
  Array.from(s, (c) => (/[\u2019\u02bc]/.test(c) ? "'" : /[-\u00a0\u202f\u2010-\u2013]/.test(c) ? " " : c.length > 1 ? "  " : (c.normalize("NFD")[0] ?? c))).join("").toLowerCase();

/** `s` with single spaces, without the marks around it, ready to be read as French. */
export function hear(s: string): Heard {
  const said = s.normalize("NFC").replace(/[\s\u00a0\u202f]+/g, " ").replace(/[“”"«»]/g, "").replace(/\s+/g, " ").trim().replace(/[\s?!.…]+$/, "");
  return { said, flat: plain(said) };
}

/** An English prompt, for the parsers: lower case, without "hey nest" or "please" before it. */
export function hearEnglish(prompt: string, before = /^(?:hey\s+nest,?\s+|nest,?\s+|please\s+)/): Heard {
  const p = prompt.trim().toLowerCase().replace(/[?!.]+$/, "").replace(before, "").replace(/\s+/g, " ").trim();
  return { flat: p, said: p };
}

/** Takes what `re` finds out of both, leaving a space. */
export function without(h: Heard, re: RegExp): Heard {
  const all = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
  let [flat, said, from] = ["", "", 0];
  for (let m = all.exec(h.flat); m; m = all.exec(h.flat)) {
    if (!m[0]) {
      all.lastIndex++;
      continue;
    }
    flat += `${h.flat.slice(from, m.index)} `;
    said += `${h.said.slice(from, m.index)} `;
    from = m.index + m[0].length;
  }
  return { flat: flat + h.flat.slice(from), said: said + h.said.slice(from) };
}

/** The end of `h`, as long as `tail`: a group that closes a match, as it was typed. */
export const ending = (h: Heard, tail: string): Heard => ({ flat: tail, said: h.said.slice(h.said.length - tail.length) });

export const tidy = (s: string): string => s.replace(/\s+/g, " ").trim();

/** The words of one parser to try on `prompt`, in order. Without a prompt, all there are. */
export function vocabulary<K extends keyof Vocabulary>(part: K, english: Vocabulary[K], prompt?: string): Vocabulary[K][] {
  if (!french || currentLang() !== "fr") return [english];
  return prompt === undefined || french.english.test(prompt) ? [french.words[part], english] : [french.words[part]];
}

/** What the first of `words` that knows `prompt` makes of it. */
export function firstOf<W, T>(words: readonly W[], read: (w: W) => T | null | undefined): T | null {
  for (const w of words) {
    const got = read(w);
    if (got !== null && got !== undefined) return got;
  }
  return null;
}
