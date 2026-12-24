// The language of what the viewer reads (docs/language.md). The English text is the key: `tr("Continue watching")` gives
// the French one when the page is in French and has it, else the English, so a text nobody translated yet still shows.
// Call it while drawing, never for a constant of a module: the language can change under it.
import { useEffect, useState } from "preact/hooks";

export type Lang = "en" | "fr";
export const isLang = (v: unknown): v is Lang => v === "en" || v === "fr";
export type Texts = Readonly<Record<string, string>>;
type Values = Readonly<Record<string, string | number>>;

const ENGLISH: Texts = {};
let lang: Lang = "en";
let texts: Texts = ENGLISH;
const listeners = new Set<() => void>();

export const currentLang = () => lang;
/** For dates and numbers. */
export const localeTag = () => (lang === "fr" ? "fr-FR" : "en-GB");

/** `next` with its texts (none for English); everything drawn with `useLanguage` is drawn again. */
export function setLanguage(next: Lang, its: Texts = ENGLISH): void {
  if (next === lang && its === texts) return;
  lang = next;
  texts = its;
  if (typeof document !== "undefined") document.documentElement.lang = next;
  for (const l of [...listeners]) l();
}

export function onLanguage(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** The language, for a component whose texts have to change with it. */
export function useLanguage(): Lang {
  const [, draw] = useState(0);
  useEffect(() => onLanguage(() => draw((n) => n + 1)), []);
  return lang;
}

/** Tells apart two uses of one English word: "None [size]" is "None", and has a French of its own. */
const USE = / \[[a-z]+\]$/;
const fill = (s: string, values?: Values) => (values ? s.replace(/\{(\w+)\}/g, (hole, k: string) => (k in values ? String(values[k]) : hole)) : s);

/** `text` in the page's language, its `{blanks}` filled from `values`. */
export function tr(text: string, values?: Values): string {
  const plain = text.replace(USE, "");
  return fill(texts[text] ?? texts[plain] ?? plain, values);
}

/** One or many, `{n}` being the count. French counts 0 and 1.5 as one. */
export function trn(n: number, one: string, many: string, values?: Values): string {
  return tr((lang === "fr" ? Math.abs(n) < 2 : n === 1) ? one : many, { n, ...values });
}
