// Settings › Picture and sound (docs/launcher.md): how the viewer wants sources picked by their picture and sound, on top of
// what the TV can play (device.ts). Kept for the TV, not the profile: the screen and the speakers are the same for everyone.
// All of it only orders sources; nothing is ever hidden. But for the voices and the loud scenes: those are the sound itself, which
// the Android shell changes as it plays, from here or from the player's Sound.
import type { DeviceCaps } from "@secretary/core";
import { deviceCapSet, playsUhd, soundCaps } from "./device.ts";
import type { Rules } from "./rules.ts";
import { parseStreamInfo, type Stream } from "./streams.ts";

export const HDR_CHOICES = ["auto", "prefer", "avoid"] as const;
export const DV_CHOICES = ["auto", "avoid"] as const;
export const QUALITIES = ["auto", "4k", "1080p"] as const;
export const SOUND_CHOICES = ["auto", "surround", "stereo"] as const;
/** Louder voices: its place in the list is what the Android shell is told (Voices.kt). */
export const VOICES = ["off", "on", "strong"] as const;

export interface PictureSettings {
  hdr: (typeof HDR_CHOICES)[number];
  dolbyVision: (typeof DV_CHOICES)[number];
  /** Automatic is what the TV shows; 4K counts it as shown whatever the TV says; 1080p keeps 4K for last. */
  quality: (typeof QUALITIES)[number];
  sound: (typeof SOUND_CHOICES)[number];
  /** On Android: the screen takes the film's own rate (Player.kt), where Android's own setting allows it. */
  matchFrameRate: boolean;
  /** On Android: the voices against the music and the noise (Voices.kt). */
  voices: (typeof VOICES)[number];
  /** On Android: loud scenes brought down and quiet ones up. */
  softer: boolean;
}

export const DEFAULT_PICTURE: PictureSettings = { hdr: "auto", dolbyVision: "auto", quality: "auto", sound: "auto", matchFrameRate: true, voices: "off", softer: false };

/** What was saved, each field that makes no sense back at its default. */
export function pictureOf(v: unknown): PictureSettings {
  const p = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const one = <T extends string>(list: readonly T[], x: unknown): T => (list.includes(x as T) ? (x as T) : list[0]);
  return {
    hdr: one(HDR_CHOICES, p.hdr),
    dolbyVision: one(DV_CHOICES, p.dolbyVision),
    quality: one(QUALITIES, p.quality),
    sound: one(SOUND_CHOICES, p.sound),
    matchFrameRate: p.matchFrameRate !== false,
    voices: one(VOICES, p.voices),
    softer: p.softer === true,
  };
}

/** What the TV can do, as its settings line names it, by its word in core/src/caps.ts. */
export const ABILITIES: readonly (readonly [name: string, cap: string])[] = [
  ["4K", "4k"],
  ["HDR10", "hdr10"],
  ["HDR10+", "hdr10+"],
  ["Dolby Vision", "dv"],
  ["Dolby Atmos", "atmos"],
  ["DTS", "dts"],
];
export const abilities = (caps: DeviceCaps = deviceCapSet()) => ABILITIES.map(([name, cap]) => ({ name, has: caps.has(cap) }));

export interface TvAbilities {
  caps: DeviceCaps;
  uhd: boolean;
  /** Undefined where the order does not look at sound (device.ts soundCaps). */
  sound?: DeviceCaps;
}
export const tvAbilities = (): TvAbilities => ({ caps: deviceCapSet(), uhd: playsUhd(), sound: soundCaps() });

/** The part of the ranking rules that comes from the TV and these settings (rules.ts). */
export function pictureRules(p: PictureSettings = DEFAULT_PICTURE, tv: TvAbilities = tvAbilities()): Pick<Rules, "caps" | "uhd" | "sound" | "hdr" | "dolbyVision" | "channels"> {
  return {
    caps: tv.caps,
    sound: tv.sound,
    uhd: p.quality === "auto" ? tv.uhd : p.quality === "4k",
    ...(p.hdr !== "auto" ? { hdr: p.hdr } : {}),
    ...(p.dolbyVision === "avoid" ? { dolbyVision: "avoid" } : {}),
    ...(p.sound !== "auto" ? { channels: p.sound } : {}),
  };
}

/** The viewer asked to keep sources like this one for last: autoplay does not take it up again from an earlier title. */
export function keptForLast(s: Stream, p: PictureSettings): boolean {
  const { hdr, resolution } = parseStreamInfo(s);
  return (p.hdr === "avoid" && hdr !== undefined) || (p.dolbyVision === "avoid" && hdr === "DV") || (p.quality === "1080p" && resolution === "4K");
}
