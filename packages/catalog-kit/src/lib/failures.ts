import { tr } from "@secretary/tv-kit/src/i18n.ts";
import type { Check } from "./verify.ts";

/** What a raw text means, the first that fits. In English, as the TV keeps it: `failureLabel` says it. */
const REASONS: readonly [RegExp, string][] = [
  [/^refused/, "server refused"],
  [/^warning clip/, "a placeholder clip, not the film"],
  [/^not video/, "not a video (a web page or an error)"],
  [/^no answer/, "the server did not answer"],
  [/prepare timed out/, "took too long to prepare"],
  [/no playable audio/, "its audio cannot play on this TV"],
  [/no first frame/, "never showed a picture"],
  [/BAD_HTTP_STATUS/, "server refused"],
  [/CONNECTION|NETWORK/i, "the connection failed"],
  [/NOT_SUPPORTED|UNSUPPORTED|INVALID_URI|INVALID_OPERATION|DECOD|PARSING|EXCEEDS_CAPABILITIES/i, "a format this TV cannot play"],
  [/no playable file/, "no video file in the torrent"],
];
const [PLAYER_ERROR, UNSAID] = ["player error", "it would not play"];
/** lib/playable.ts says which service it had no key for. */
const NO_KEY = /no (.+) key in Settings/;

/**
 * Why a source did not play, in words for the sources sheet ("failed 12 min ago · server refused (403)"). The raw
 * text is a check's verdict (lib/verify.ts) or the player's error (player/avplay.ts, with AVPlay's error name, or
 * player/android.ts, with ExoPlayer's).
 */
export function failureReason(raw: string): string {
  const why = REASONS.find(([is]) => is.test(raw))?.[1];
  const status = /^refused.*\((\d{3})\)/.exec(raw)?.[1];
  if (why) return status ? `${why} (${status})` : why;
  if (NO_KEY.test(raw)) return raw;
  const name = /PLAYER_ERROR_\w+/.exec(raw)?.[0];
  return name ? `${PLAYER_ERROR} (${name.replace("PLAYER_ERROR_", "").toLowerCase().replace(/_/g, " ")})` : UNSAID;
}

/** A failure kept on the TV (lib/deadlinks.ts), in the viewer's language; the code after it stays as it is. */
export function failureLabel(reason: string): string {
  const service = NO_KEY.exec(reason)?.[1];
  if (service) return tr("no {service} key in Settings", { service });
  const [, why, code] = /^(server refused|player error)( \(.+\))$/.exec(reason) ?? [, reason, ""];
  return tr(why) + code;
}

/** What a check found, as the raw text failureReason reads: the verdict, with the HTTP status when refused. */
export const checkFailure = (c: Pick<Check, "verdict" | "status">) =>
  c.verdict === "refused" && c.status ? `refused (${c.status})` : c.verdict;

/** A connection failure tells nothing about whose fault it was: a check of the link afterwards may say more. */
export const worthProbing = (raw: string) => /CONNECTION|NETWORK|BAD_HTTP_STATUS|prepare timed out/i.test(raw);

/** "just now", "12 min ago", "3 h ago". */
export function ago(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return tr("just now");
  return min < 60 ? tr("{n} min ago", { n: min }) : tr("{n} h ago", { n: Math.floor(min / 60) });
}
