// The ranking rules (rules.ts) of who is watching, on this TV: Settings › Playback, › Picture and sound and › Sources in one
// place, for a title page's Play and for the player's next episode alike.
import { pictureRules, type PictureSettings } from "./picture.ts";
import { compilePattern, type Rules } from "./rules.ts";
import { audioLangsOf, type DashboardSettings, subLangsOf } from "./settings.ts";

/** What Settings says of a source, as far as the ranking looks at it. */
export type Limits = Partial<Pick<DashboardSettings["playback"], "maxSizeGb" | "minSizeGb" | "require" | "prefer" | "audioLangs" | "subLangs">>;

const pattern = (src?: string) => {
  const p = compilePattern(src);
  return p === "invalid" ? null : p;
};

export function viewerRules(limits: Limits | undefined, picture: PictureSettings | undefined, more: Pick<Rules, "title" | "isDead" | "providerOrder" | "load">): Rules {
  // Automatic languages: the TV's for audio, and subtitles in the audio language.
  const langs = { audioLangs: limits?.audioLangs ?? [], subLangs: limits?.subLangs ?? [] };
  return {
    maxSizeGb: limits?.maxSizeGb,
    minSizeGb: limits?.minSizeGb,
    require: pattern(limits?.require),
    prefer: pattern(limits?.prefer),
    ...pictureRules(picture),
    langs: { audio: audioLangsOf(langs), subs: subLangsOf(langs) },
    ...more,
  };
}
