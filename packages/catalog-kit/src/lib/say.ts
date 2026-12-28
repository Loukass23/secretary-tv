// Numbers as the viewer's language writes them (docs/language.md), for the title pages and the player.
import { currentLang, tr } from "@secretary/tv-kit/src/i18n.ts";

/** "7.4", "7,4" in French. */
export const decimal = (n: string): string => (currentLang() === "fr" ? n.replace(".", ",") : n);

/** A source's size as it is shown: lib/streams.ts keeps it as the providers write it ("12.3 GB"), French says "12,3 Go". */
export const sizeLabel = (size: string): string => decimal(size).replace(/[GM]B$/, (unit) => (unit === "GB" ? tr("GB") : tr("MB")));

/** "42 min left", "1 h 5 min left". */
export function leftLabel(min: number): string {
  if (min >= 60) return tr("{h} h {n} min left", { h: Math.floor(min / 60), n: min % 60 });
  return tr(min < 2 ? "{n} min left [one]" : "{n} min left", { n: min });
}
