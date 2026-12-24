// Puts Secretary in the viewer's language: at start before the first frame, then whenever the setting, the profile or
// what the family manager says of it changes. French is a chunk of its own, read only when it is spoken.
import { langFor } from "@secretary/catalog-kit/src/lib/language.ts";
import { loadSettings, onSettings } from "@secretary/catalog-kit/src/lib/settings.ts";
import { type Lang, setLanguage, type Texts } from "@secretary/tv-kit";

const read: Record<Lang, () => Promise<Texts | undefined>> = {
  en: async () => undefined,
  fr: () => import("@secretary/tv-kit/src/texts/fr.ts").then((m) => m.FR),
};

let asked = 0;
/** Reads the choice again and follows it. Should the texts not load, the page keeps the language it has. */
export async function applyLanguage(from: typeof read = read): Promise<void> {
  const mine = ++asked;
  const lang = langFor(loadSettings().general.language);
  try {
    const texts = await from[lang]();
    // Another change may have come while these were read.
    if (mine === asked) setLanguage(lang, texts);
  } catch (err) {
    console.warn("[language] texts not read", err);
  }
}

export function startLanguage(): Promise<void> {
  onSettings(() => void applyLanguage());
  return applyLanguage();
}
