// What the TV can play, as the DEVICE_CAPS list providers also read: "avc,hevc,hdr10,hdr10+,4k,aac,ac3,eac3,atmos".
// catalog-kit/lib/device.ts probes it on the TV; everything else falls back to the reference TV's.

export type DeviceCaps = ReadonlySet<string>;

/**
 * The reference TV (a 2021 Samsung, docs/lessons.md): H.264 and HEVC, HDR10 and HDR10+, 4K, AAC, Dolby Digital (Plus)
 * and Atmos. No AV1 (AVPlay never leaves prepare), no Dolby Vision, no DTS or TrueHD passthrough.
 */
export const DEFAULT_CAPS = "avc,hevc,hdr10,hdr10+,4k,aac,ac3,eac3,atmos";

/** Commas or spaces between tokens, as providers accept either. */
export const parseCaps = (list: string): DeviceCaps =>
  new Set(
    list
      .split(/[\s,]+/)
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean),
  );

export const defaultCaps: DeviceCaps = parseCaps(DEFAULT_CAPS);

/** True when the device decodes a video codec ("hevc", "av1", "h264"; any case); H.264 and an unknown one always pass. */
export function playsCodec(codec: string | null | undefined, caps: DeviceCaps = defaultCaps): boolean {
  const c = codec?.toLowerCase();
  return !(c === "av1" || c === "hevc") || caps.has(c);
}

/** How release names write each sound format that a device may lack; AAC and the like play everywhere. */
const SOUNDS: readonly (readonly [cap: string | null, name: RegExp])[] = [
  ["eac3", /\bddpa?(?![a-z])|\bdd\+|\be-?ac-?3\b|\bdolby[ .]digital[ .]?(?:plus\b|\+)/i],
  ["ac3", /\bac-?3\b|\bdd(?=[ .]?[1-7]\.[01])|\bdolby[ .]digital\b(?![ .]?(?:plus|\+))/i],
  ["truehd", /\btrue-?hd(?![a-z])/i],
  ["dts", /\bdts(?:-?(?:hd|x|es))?(?![a-z])/i],
  [null, /\b(?:he-?)?aac(?![a-z])|\b(?:flac|opus|mp3)\b/i],
];

const soundsIn = (text: string) => SOUNDS.filter(([, name]) => name.test(text));

/** True when a text names a sound format the device plays. One that names none may hold any: false. */
export const namesSound = (text: string, caps: DeviceCaps): boolean => soundsIn(text).some(([cap]) => cap === null || caps.has(cap));

/** False when a text names sound formats and the device plays none of them; a text that names none passes. */
export const playsSound = (text: string, caps: DeviceCaps): boolean => !soundsIn(text).length || namesSound(text, caps);
