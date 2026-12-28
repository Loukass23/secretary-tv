// French or English: what was picked on this phone, else what the family manager has for the profile, else the phone's own.
import { currentOwner, storeFor } from "@secretary/catalog-kit/src/lib/owner.ts";
import { MANAGED_KEY } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { isLang, type Lang, setLanguage } from "@secretary/tv-kit/src/i18n.ts";
import { readJson, writeJson } from "@secretary/tv-kit/src/storage.ts";
import { FR } from "./fr.ts";

export type LanguageChoice = "auto" | Lang;
const CHOICE = "phone.language";
const mine = storeFor(currentOwner);

export const languageChoice = (): LanguageChoice => {
  const c = readJson<string>(CHOICE);
  return isLang(c) ? c : "auto";
};

/** The language the profile has in the family manager, as last read. */
export function accountLang(): Lang | null {
  try {
    const lang = (JSON.parse(mine.getItem(MANAGED_KEY) ?? "null") as { lang?: unknown } | null)?.lang;
    return isLang(lang) ? lang : null;
  } catch {
    return null;
  }
}

const phoneLang = (): Lang => (/^fr\b/i.test(navigator.language ?? "") ? "fr" : "en");

export function applyLanguage(): void {
  const c = languageChoice();
  const lang = c === "auto" ? (accountLang() ?? phoneLang()) : c;
  setLanguage(lang, lang === "fr" ? FR : undefined);
  document.documentElement.lang = lang;
  // The names under the icon and of its shortcuts.
  document.querySelector<HTMLLinkElement>("link[rel=manifest]")?.setAttribute("href", lang === "fr" ? "/app.fr.webmanifest" : "/app.webmanifest");
}

export function pickLanguage(c: LanguageChoice): void {
  writeJson(CHOICE, c);
  applyLanguage();
}
