import { type AppChoices, type NuvioApp, type ProfileState, withChoices } from "@secretary/nuvio";
import { type Lang, Refused } from "./members.ts";
export type { AppSetting, NuvioApp } from "@secretary/nuvio";

// What the Nuvio TV and phone apps are set to for a profile. Pure: nothing here reads or writes Nuvio.

/** French first and all by itself, the same for a child, or English dubs first with sources picked by hand. */
export const APP_PRESETS = ["french", "french-child", "english-dub"] as const;
export type AppPreset = (typeof APP_PRESETS)[number];
export const isAppPreset = (v: unknown): v is AppPreset => (APP_PRESETS as readonly unknown[]).includes(v);

const EVERYONE: AppChoices = { forced: true, next: true, skip: true, tmdb: true, texts: true, artwork: true, comments: false, social: false, polls: false, p2p: false };
const FRENCH: AppChoices = { ...EVERYONE, audio: "fr", audio2: "en", subtitles: "fr", subtitles2: "en", source: "FIRST_STREAM", fallback: true, titles: "fr" };

/** `lang`: the language of the profile's titles, for a preset that does not say. */
export function choicesOf(preset: AppPreset, lang: Lang): AppChoices {
  if (preset === "french") return FRENCH;
  // These lead to titles that nobody checked for a child.
  if (preset === "french-child") return { ...FRENCH, suggestions: false, similar: false, cast: false, studios: false, networks: false, sagas: false };
  return { ...EVERYONE, audio: "en", audio2: "original", subtitles: "en", subtitles2: "fr", source: "MANUAL", titles: lang };
}

export function appsWith(s: ProfileState, preset: AppPreset, on: readonly NuvioApp[], { kids, lang }: { kids: boolean; lang: Lang }): ProfileState {
  if (s.apps === undefined) throw new Refused(409, "no-settings-store");
  if (kids && preset !== "french-child") throw new Refused(409, "apps-kids");
  const choices = choicesOf(preset, lang);
  const next = { ...s.apps };
  for (const app of on) next[app] = withChoices(app, s.apps[app], choices);
  return { ...s, apps: next };
}
