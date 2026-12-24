// Which language Secretary speaks to the profile that is watching (docs/language.md): the one picked in Settings ›
// Appearance, else, on Automatic, the one the family manager has for the profile, else the TV's.
import { isLang, type Lang } from "@secretary/tv-kit";
import { currentOwner, storeFor } from "./owner.ts";
import { MANAGED_KEY } from "./profilemode.ts";

export type LanguageChoice = "auto" | Lang;
export const LANGUAGE_CHOICES: readonly LanguageChoice[] = ["auto", "fr", "en"];
/** Each in its own words, whatever the page's language. */
export const LANG_NAME: Record<Lang, string> = { fr: "Français", en: "English" };

/**
 * Off until every screen has its French texts: Automatic then stays English, rather than turn a French profile's
 * Secretary half French by itself. Picking Français works either way.
 */
export const AUTOMATIC_FRENCH: boolean = false;

const mine = storeFor(currentOwner);

/** What the manager has for the profile (packages/nuvio settings.ts, `HomeSettings.lang`), as last read. */
function managedLang(): Lang | null {
  try {
    const lang = (JSON.parse(mine.getItem(MANAGED_KEY) ?? "null") as { lang?: unknown } | null)?.lang;
    return isLang(lang) ? lang : null;
  } catch {
    return null;
  }
}

const tvLang = (): Lang => (typeof navigator !== "undefined" && /^fr\b/i.test(navigator.language ?? "") ? "fr" : "en");

/** What Automatic comes to. */
export const automaticLang = (on: boolean = AUTOMATIC_FRENCH): Lang => (on ? (managedLang() ?? tvLang()) : "en");
export const langFor = (choice: LanguageChoice, on?: boolean): Lang => (choice === "auto" ? automaticLang(on) : choice);
