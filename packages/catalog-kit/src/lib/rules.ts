import { tr } from "@secretary/tv-kit";
import { type DeviceCaps, defaultCaps, namesSound, playsCodec, playsSound } from "@secretary/core";
import { type Load, tooHeavy } from "./speed.ts";
import { gbIn, type ParsedStreamInfo, parseStreamInfo, type Stream } from "./streams.ts";
import { titleMatch, type TitleRef } from "./titlematch.ts";

/**
 * What autoplay may pick (Settings › Playback and › Sources). Size limits are preferences, never filters: a source
 * outside them only goes after those inside. Require is the one hard rule, and only for autoplay: the sheet lists
 * everything, and when nothing matches the viewer picks there.
 */
export interface Rules {
  /** Only sources matching this are autoplay's to pick; when none does, the viewer picks in the sheet. */
  require?: RegExp | null;
  /** Sources matching this go before the others. */
  prefer?: RegExp | null;
  /** In GB; null is no limit. */
  maxSizeGb?: number | null;
  minSizeGb?: number | null;
  /** What the connection gives, where it was measured (speed.ts): sources too heavy for it go after the rest. */
  load?: Load;
  /** Provider (scraper) ids, most wanted first; providers not listed come after, in their own order. */
  providerOrder?: readonly string[];
  /** Sources that failed recently (lib/deadlinks.ts) go after the rest. */
  isDead?: (s: Stream) => boolean;
  /** What the TV decodes (lib/device.ts); a codec outside it ranks as no resolution. The reference TV's by default. */
  caps?: DeviceCaps;
  /** False on a device with no 4K output or decoder (lib/device.ts playsUhd): its 4K sources rank as no resolution. */
  uhd?: boolean;
  /**
   * What the device's sound output plays, on Android, where the shell knows it (lib/device.ts soundCaps): a source that
   * names only other formats ranks as no resolution. Left out on a Samsung TV, whose order does not look at sound.
   */
  sound?: DeviceCaps;
  /** With `sound`: a source that names a sound in it goes before one that names none (a party, which has no second try). */
  sureSound?: boolean;
  /** Settings › Picture and sound (picture.ts). Prefer: HDR first among sources of one resolution. Avoid: after all others. */
  hdr?: "prefer" | "avoid";
  /** Any Dolby Vision source after the others. Without it, one with nothing else in it ranks last where the TV has none. */
  dolbyVision?: "avoid";
  /** Which sound goes first among sources of one resolution. */
  channels?: "surround" | "stereo";
  /** Settings › Playback languages: sources whose provider names their languages (`_meta`) are ranked by them. */
  langs?: { audio: readonly string[]; subs: readonly string[] };
  /** The title being watched: a source whose release year is from before it began is another show and goes last. */
  title?: TitleRef;
}

/**
 * How well a source's languages fit, lower first, from its provider's `_meta` only, so a provider that does not say
 * ranks as it always did: a wanted audio language by its place in the list, then subtitles in a wanted language, then
 * a source that names no language (the same place as one without `_meta`), then one in other languages only.
 */
export function langRank(s: Stream, langs: Rules["langs"]): number {
  const l = s.meta?.langs;
  if (!langs?.audio.length && !langs?.subs.length) return 0;
  const audio = langs?.audio ?? [];
  const neutral = audio.length + 1;
  if (!l || (!l.audio.length && !l.subs.length)) return neutral;
  const at = audio.findIndex((a) => l.audio.includes(a));
  if (at >= 0) return at;
  if (langs?.subs.some((x) => l.subs.includes(x))) return audio.length;
  return neutral + 1;
}

/**
 * A pattern typed in Settings, matched case-insensitively against a source's name and title ("MULTI|DUAL", "REMUX").
 * Empty is no pattern; one that is not a valid regular expression is ignored, and Settings says so.
 */
export function compilePattern(src: string | null | undefined): RegExp | null | "invalid" {
  const text = (src ?? "").trim();
  if (!text) return null;
  try {
    return new RegExp(text, "i");
  } catch {
    return "invalid";
  }
}

export const patternLabel = (src: string | null | undefined) => {
  const p = compilePattern(src);
  return p === null ? tr("None") : p === "invalid" ? tr("“{text}” is not a valid pattern, ignored", { text: src ?? "" }) : `“${src}”`;
};

const textOf = (s: Stream) => `${s.name} ${s.title}`;
/** True when autoplay may pick a source: it is no provider notice, and it passes Require (always, without one). */
export const inScope = (s: Stream, rules: Rules = {}) => !s.notice && (!rules.require || rules.require.test(textOf(s)));

export const SIZE_STEPS_GB: readonly (number | null)[] = [null, 2, 4, 8, 15, 30];
export const sizeLabel = (gb: number | null | undefined) => (gb == null ? tr("None [size]") : tr("{n} GB", { n: gb }));

const soundText = (s: Stream) => `${textOf(s)} ${s.meta?.audio ?? ""}`;
/** True unless the rules want a source that names a sound they play, and this one does not. */
export const soundSure = (s: Stream, { sound, sureSound }: Rules = {}): boolean => !sureSound || !sound || namesSound(soundText(s), sound);

/** Whether the device plays a source, as far as its text says: its codec, its colours, its 4K picture and its sound. */
export function devicePlays(s: Stream, { caps = defaultCaps, uhd = true, sound }: Rules = {}): boolean {
  const p = parseStreamInfo(s);
  return playsCodec(p.codec, caps) && (!p.dvOnly || caps.has("dv")) && (uhd || p.resolution !== "4K") && (!sound || playsSound(soundText(s), sound));
}

/** Kept for last by the settings: HDR, or Dolby Vision alone. */
const avoided = ({ hdr }: ParsedStreamInfo, rules: Rules): boolean => (rules.hdr === "avoid" && hdr !== undefined) || (rules.dolbyVision === "avoid" && hdr === "DV");

/** How far a source is from the picture and sound asked for, among those of its resolution: 0 is what was asked. */
const hdrRank = ({ hdr }: ParsedStreamInfo, rules: Rules): number => (rules.hdr === "prefer" && !hdr ? 1 : 0);
const soundRank = ({ channels }: ParsedStreamInfo, rules: Rules): number => (!rules.channels || channels === rules.channels ? 0 : channels ? 2 : 1);
/** Nothing found later could suit the picture and sound settings better. */
export const suits = (s: Stream, rules: Rules): boolean => {
  const p = parseStreamInfo(s);
  return !avoided(p, rules) && !hdrRank(p, rules) && !soundRank(p, rules);
};

const TIER: Record<string, number> = { "4K": 4, "1080p": 3, "720p": 2, SD: 1 };

/** "12.3 GB" or "700 MB" from a source's text, in GB; null when it does not say. */
export const sizeGb = (s: Stream): number | null => gbIn(parseStreamInfo(s).size);

/**
 * The order autoplay tries sources in. Each step only breaks ties left by the one before:
 * 1. real sources that match Require (provider notices never autoplay);
 * 1b. sources whose release year is from before the title began (another show of the same name) go last;
 * 2. sources that have not failed recently;
 * 3. sources that match Prefer;
 * 4. sources their provider verified (the right title and episode, from a trusted source; `_meta`);
 * 5. the viewer's languages (langRank; only for providers that send `_meta`);
 * 5b. in a party, those that name a sound every TV plays (`sureSound`);
 * 5c. HDR, or Dolby Vision, after the rest where Settings avoids it;
 * 5d. what the connection can take (`load`), then the lightest of what it cannot;
 * 6. inside the size limits (a source that does not say its size counts as inside);
 * 7. the best resolution, what the device cannot play last (`devicePlays`): a codec (AVPlay never prepares AV1 on the
 *    reference TV), Dolby Vision with no HDR10 under it where there is none, 4K where there is none (`uhd`), and on
 *    Android a sound format (`sound`);
 * 7b. HDR first, then surround or stereo first, where Settings prefers it;
 * 8. the user's provider order;
 * 9. the list's own order, which is the providers' own ranking.
 * The first source is what autoplay plays; the rest are the failover queue.
 */
export function rankSources<T extends Stream>(list: readonly T[], rules: Rules = {}): T[] {
  const { maxSizeGb, minSizeGb, prefer, providerOrder = [], isDead = () => false, langs, title, load } = rules;
  const keyed = list.map((s, i) => {
    const p = parseStreamInfo(s);
    const inSize = inLimits(s, { maxSizeGb, minSizeGb });
    const pos = s.provider ? providerOrder.indexOf(s.provider) : -1;
    return {
      s,
      keys: [
        inScope(s, rules) ? 0 : 1,
        title && titleMatch(textOf(s), title) === "mismatch" ? 1 : 0,
        isDead(s) ? 1 : 0,
        !prefer || prefer.test(textOf(s)) ? 0 : 1,
        s.meta?.verified ? 0 : 1,
        langRank(s, langs),
        soundSure(s, rules) ? 0 : 1,
        avoided(p, rules) ? 1 : 0,
        tooHeavy(s, load) ?? 0,
        inSize ? 0 : 1,
        -(devicePlays(s, rules) ? TIER[p.resolution] : 0),
        hdrRank(p, rules),
        soundRank(p, rules),
        pos < 0 ? providerOrder.length : pos,
        i,
      ],
    };
  });
  keyed.sort((a, b) => {
    for (let k = 0; k < a.keys.length; k++) if (a.keys[k] !== b.keys[k]) return a.keys[k] - b.keys[k];
    return 0;
  });
  return keyed.map((x) => x.s);
}

/** Index in `list` of the source autoplay would play under `rules`, or -1 for an empty list. */
export function pickIndex(list: readonly Stream[], rules: Rules = {}): number {
  const first = rankSources(list, rules)[0];
  return first ? list.indexOf(first) : -1;
}

/** True when a source is inside the size limits: what lets a 4K source start before the wait is over. */
export function inLimits(s: Stream, rules: Rules = {}): boolean {
  const gb = sizeGb(s);
  return gb == null || ((rules.maxSizeGb == null || gb <= rules.maxSizeGb) && (rules.minSizeGb == null || gb >= rules.minSizeGb));
}
