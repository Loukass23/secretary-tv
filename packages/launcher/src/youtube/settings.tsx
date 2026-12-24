// Settings › YouTube: how videos play in Secretary, for the profile that is watching.
import type { HostSettingRow, HostSettingsTab } from "@secretary/catalog-kit/src/host.ts";
import { LANG_NAME } from "@secretary/catalog-kit/src/lib/language.ts";
import { currentLang, tr, trn } from "@secretary/tv-kit";
import { type Library, nextOf, SPEEDS, SUBTITLES } from "./library.ts";

export function youtubeTab(lib: Library): HostSettingsTab {
  const by = (key: string) => (key === "Left" ? -1 : 1);
  const rows = (): HostSettingRow[] => {
    const p = lib.prefs();
    const n = lib.history().length;
    return [
      {
        key: "skip",
        title: tr("Skip sponsors"),
        sub: tr("Jumps over paid spots and self-promotion, as marked by the viewers of SponsorBlock (sponsor.ajay.app)"),
        value: p.skip ? tr("On") : tr("Off"),
        on: p.skip,
        act: () => lib.setPrefs({ skip: !p.skip }),
      },
      {
        key: "speed",
        title: tr("Video speed"),
        sub: tr("What each video starts at"),
        value: `${p.speed.toLocaleString(currentLang())}×`,
        act: (key) => lib.setPrefs({ speed: nextOf(SPEEDS, p.speed as (typeof SPEEDS)[number], by(key)) }),
      },
      {
        key: "subtitles",
        title: tr("Video subtitles"),
        sub: tr("Shown when the video has them in this language"),
        value: p.subtitles ? LANG_NAME[p.subtitles] : tr("Off"),
        on: p.subtitles !== "",
        act: (key) => lib.setPrefs({ subtitles: nextOf(SUBTITLES, p.subtitles, by(key)) }),
      },
      {
        key: "history",
        title: tr("Clear the YouTube history"),
        sub: n ? tr("OK forgets what this profile watched on this TV") : tr("Nothing watched yet"),
        value: n ? trn(n, "{n} video", "{n} videos") : "",
        act: (key) => key === "Enter" && lib.clearHistory(),
      },
    ];
  };
  return { name: "YouTube", blurb: tr("How videos play in Secretary. A Google sign-in is under Accounts."), rows };
}
