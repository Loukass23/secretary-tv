// The hand on the sound itself (lib/picture.ts `voices`, `softer`): the player's Sound and Settings press it here. The Android
// shell does the work (Voices.kt); a player that cannot has no `soundChanged`, and shows none of this.
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import type { MenuRow } from "./playermenu.ts";
import { type DashboardSettings, loadSettings, saveSettings, SETTING_ITEMS, VOICES_LABEL } from "./settings.ts";

/** The two lines under the tracks in the player's Sound. */
export function soundLines({ picture: p }: DashboardSettings = loadSettings()): MenuRow[] {
  const note = tr("Dolby and DTS go out as plain 5.1 or 7.1 while this is on");
  return [
    { id: "voices", label: tr("Louder voices"), cycles: true, value: tr(VOICES_LABEL[p.voices]), note },
    { id: "softer", label: tr("Softer loud scenes"), cycles: true, value: p.softer ? tr("On") : tr("Off"), note },
  ];
}

/** A press on one of them, as on its line in Settings; false when the line is another's. */
export function pressSound(id: string, dir: 1 | -1): boolean {
  const line = id === "voices" || id === "softer" ? SETTING_ITEMS.find((i) => i.id === `picture.${id}`) : undefined;
  if (line) saveSettings(line.cycle(loadSettings(), dir));
  return Boolean(line);
}
