import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { currentLang, type Lang, setLanguage, tr } from "@secretary/tv-kit";
import { automaticLang, langFor, type LanguageChoice } from "@secretary/catalog-kit/src/lib/language.ts";
import { DEFAULT_SETTINGS, mergeSettings, saveSettings } from "@secretary/catalog-kit/src/lib/settings.ts";
import { setOwner } from "@secretary/catalog-kit/src/lib/owner.ts";
import { MANAGED_KEY } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { applyLanguage } from "../src/language.ts";

const data = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } } });
const speak = (navLang: string) => Object.defineProperty(globalThis, "navigator", { configurable: true, value: { language: navLang } });
const pick = (language: LanguageChoice) => saveSettings({ ...DEFAULT_SETTINGS, general: { ...DEFAULT_SETTINGS.general, language } });
const texts = { en: async () => undefined, fr: async () => ({ Settings: "Réglages" }) };

afterEach(() => {
  setOwner(null);
  data.clear();
  setLanguage("en");
  speak("en-GB");
});

test("the setting is kept, and anything else is Automatic", () => {
  assert.equal(mergeSettings({ general: { ...DEFAULT_SETTINGS.general, language: "fr" } }).general.language, "fr");
  for (const v of ["de", 1, null, undefined]) assert.equal(mergeSettings({ general: { ...DEFAULT_SETTINGS.general, language: v as LanguageChoice } }).general.language, "auto");
});

test("Automatic is the manager's language for the profile, else the TV's", () => {
  speak("fr-FR");
  setOwner("u:1");
  assert.equal(automaticLang(), "fr");
  data.set(`${MANAGED_KEY}@u:1`, JSON.stringify({ lang: "en" }));
  assert.equal(automaticLang(), "en");
  setOwner("u:2");
  assert.equal(automaticLang(), "fr", "another profile's is not this one's");
  speak("frp");
  assert.equal(automaticLang(), "en");
  data.set(`${MANAGED_KEY}@u:2`, "{cut");
  assert.equal(automaticLang(), "en");
});

test("what the viewer picked comes before both", () => {
  speak("fr-FR");
  assert.deepEqual([langFor("en"), langFor("fr"), langFor("auto")], ["en", "fr", "fr"]);
});

test("a profile left on Automatic speaks the manager's French, on a TV in English too", async () => {
  setOwner("u:1");
  data.set(`${MANAGED_KEY}@u:1`, JSON.stringify({ lang: "fr" }));
  await applyLanguage(texts);
  assert.deepEqual([currentLang(), tr("Settings")], ["fr", "Réglages"]);
  setOwner("u:2");
  await applyLanguage(texts);
  assert.equal(currentLang(), "en", "nothing known of it: the TV's");
});

test("the page follows the setting, and each profile has its own", async () => {
  setOwner("u:1");
  pick("fr");
  await applyLanguage(texts);
  assert.deepEqual([currentLang(), tr("Settings")], ["fr", "Réglages"]);
  setOwner("u:2");
  await applyLanguage(texts);
  assert.deepEqual([currentLang(), tr("Settings")], ["en", "Settings"]);
});

test("texts that come late do not undo a newer choice, and texts that never come change nothing", async () => {
  let give = (_: Record<string, string>) => {};
  const slow = { ...texts, fr: () => new Promise<Record<string, string>>((r) => (give = r)) };
  pick("fr");
  const first = applyLanguage(slow);
  pick("en");
  await applyLanguage(slow);
  give({ Settings: "Réglages" });
  await first;
  assert.equal(currentLang() satisfies Lang, "en");
  pick("fr");
  const warn = console.warn;
  console.warn = () => {};
  await applyLanguage({ ...texts, fr: () => Promise.reject(new Error("gone")) });
  console.warn = warn;
  assert.equal(currentLang(), "en");
});
