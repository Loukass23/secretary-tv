import { tr } from "@secretary/tv-kit/src/i18n.ts";
import type { AvplayTrack } from "./webapis.ts";

/** One audio track as the player's Sound lists it. */
export interface AudioTrackInfo {
  /** AVPlay's track index, what selectAudio takes. */
  index: number;
  /** "English · AC3 5.1", or "Track 2" when the file says nothing. */
  label: string;
  /** ISO 639-1 where known ("en"), else the raw code, else "". */
  lang: string;
  /** What the file says of it beyond its language (`kindOf`). */
  kind?: TrackKind;
  /** The more channels the higher, then the better format. */
  sound: number;
}

/** Tracks that are not the film's plain sound, as the menu names them. */
const ASIDE = { described: "Audio description", commented: "Commentary" } as const;
/** France's French or Quebec's, or a track beside the film's plain sound. */
export type TrackKind = "VFF" | "VFQ" | (typeof ASIDE)[keyof typeof ASIDE];

/** How the picture fills the screen: the whole picture inside it, cropped to fill it, or stretched. */
export type AspectMode = "fit" | "fill" | "stretch";
export const ASPECTS: readonly AspectMode[] = ["fit", "fill", "stretch"];
export const ASPECT_LABEL: Record<AspectMode, string> = { fit: "Fit", fill: "Fill", stretch: "Stretch" };

/** ISO 639-2 (and a few 639-1) codes as audio tracks carry them, to the name and two-letter code of the app's languages. */
const LANGS: Record<string, [string, string]> = {
  eng: ["English", "en"], en: ["English", "en"],
  fra: ["French", "fr"], fre: ["French", "fr"], fr: ["French", "fr"],
  spa: ["Spanish", "es"], es: ["Spanish", "es"],
  deu: ["German", "de"], ger: ["German", "de"], de: ["German", "de"],
  ita: ["Italian", "it"], it: ["Italian", "it"],
  por: ["Portuguese", "pt"], pt: ["Portuguese", "pt"],
  jpn: ["Japanese", "ja"], ja: ["Japanese", "ja"],
  kor: ["Korean", "ko"], ko: ["Korean", "ko"],
  hin: ["Hindi", "hi"], hi: ["Hindi", "hi"],
  rus: ["Russian", "ru"], ru: ["Russian", "ru"],
  zho: ["Chinese", "zh"], chi: ["Chinese", "zh"], zh: ["Chinese", "zh"],
  ara: ["Arabic", "ar"], ar: ["Arabic", "ar"],
  nld: ["Dutch", "nl"], dut: ["Dutch", "nl"], nl: ["Dutch", "nl"],
  pol: ["Polish", "pl"], pl: ["Polish", "pl"],
  tur: ["Turkish", "tr"], tr: ["Turkish", "tr"],
};

/** A language's name and two-letter code from the code an audio track or an addon gives; empty strings when unknown. */
export function langName(code: string): { name: string; code: string } {
  const hit = LANGS[code.toLowerCase()];
  return { name: hit?.[0] ?? "", code: hit?.[1] ?? "" };
}

/** Reads a key of a track's extra_info JSON whatever its case; firmware differs. */
function field(extra: string, name: string): string {
  try {
    const o = JSON.parse(extra) as Record<string, unknown>;
    const hit = Object.entries(o).find(([k]) => k.toLowerCase() === name);
    return hit ? String(hit[1]).trim() : "";
  } catch {
    return "";
  }
}

const CODECS: Record<string, string> = { ac3: "AC3", eac3: "E-AC3", "ec-3": "E-AC3", dtsc: "DTS", dtsh: "DTS-HD", truehd: "TrueHD", mp4a: "AAC", aac: "AAC", opus: "Opus", mp3: "MP3", flac: "FLAC" };
/** From the best sound down. */
const BEST = ["TrueHD", "DTS-HD", "FLAC", "E-AC3", "DTS", "AC3", "Opus", "AAC", "MP3"];
const CHANNELS: Record<string, string> = { "1": "mono", "2": "stereo", "6": "5.1", "8": "7.1" };

/** From the track's name in the file and its language's region ("fr-ca"); only the Android shell gives them. */
function kindOf(name: string, region: string | undefined, french: boolean): TrackKind | undefined {
  if (/audio[ -]?descri|\bdescri(?:ptive|bed)\b|\bAD\b|malvoyant/i.test(name)) return ASIDE.described;
  if (/\bcomment(?:ary|aries|aires?)\b/i.test(name)) return ASIDE.commented;
  if (!french) return undefined;
  if (region === "ca" || /\bVFQ\b|qu[eé]b|canad/i.test(name)) return "VFQ";
  return region === "fr" || /\bVFF\b|true ?french|\bfrance\b/i.test(name) ? "VFF" : undefined;
}

const TRACK = "Track {n}";
/** A track's label in the viewer's language; the label itself stays English, and the phone says it its own way. */
export function trackLabel(t: Pick<AudioTrackInfo, "label">): string {
  const [name, ...more] = t.label.split(" · ");
  const n = /^Track (\d+)$/.exec(name)?.[1];
  return [n ? tr(TRACK, { n }) : tr(name), ...more.map((x) => tr(x).replace("stereo", tr("stereo")))].join(" · ");
}

/** The audio tracks of a prepared source, numbered "Track n" in order when a file names none. */
export function audioTracks(tracks: readonly AvplayTrack[]): AudioTrackInfo[] {
  return tracks
    .filter((t) => t.type === "AUDIO")
    .map((t, n) => {
      const [said, region] = field(t.extra_info, "language").toLowerCase().split("-");
      const own = field(t.extra_info, "label");
      // A file that leaves the language out may still name its French track.
      const raw = said && said !== "und" && said !== "unknown" ? said : /\bVF[FQI2]?\b|\bfrench\b|fran[cç]ais/i.test(own) ? "fr" : "";
      const known = LANGS[raw];
      const codec = CODECS[field(t.extra_info, "fourcc").toLowerCase()] ?? "";
      const channels = field(t.extra_info, "channels");
      const kind = kindOf(own, region, known?.[1] === "fr");
      const name = known?.[0] ?? (raw ? raw.toUpperCase() : TRACK.replace("{n}", String(n + 1)));
      return {
        index: t.index,
        label: [name, [codec, CHANNELS[channels]].filter(Boolean).join(" "), kind].filter(Boolean).join(" · "),
        lang: known?.[1] ?? raw,
        ...(kind ? { kind } : {}),
        sound: (Number(channels) || 0) * 10 + (codec ? BEST.length - BEST.indexOf(codec) : 0),
      };
    });
}

/** The film's plain sound before the two others, France's French before Quebec's. */
const place = ({ kind }: AudioTrackInfo) => (kind === ASIDE.described || kind === ASIDE.commented ? 3 : kind === "VFQ" ? 2 : kind === "VFF" ? 0 : 1);
const bestOf = (tracks: readonly AudioTrackInfo[]) => [...tracks].sort((a, b) => place(a) - place(b) || b.sound - a.sound)[0];

/**
 * The track to play: the kind the viewer picked for this title, else the best one in the first language of the list (most
 * wanted first) that the file has. Null when it has none of them: the file's own default then plays.
 */
export function preferredAudio(tracks: readonly AudioTrackInfo[], langs: readonly string[], chosen?: AudioChoice | null): AudioTrackInfo | null {
  const same = chosen && bestOf(tracks.filter((t) => t.lang === chosen.lang && t.kind === chosen.kind));
  if (same) return same;
  for (const l of chosen ? [chosen.lang, ...langs] : langs) {
    const hit = bestOf(tracks.filter((t) => t.lang === l));
    if (hit) return hit;
  }
  return null;
}

/** The track the viewer picked by hand: kept for the title's next episodes, or another source of it, until Secretary closes. */
export type AudioChoice = Pick<AudioTrackInfo, "lang" | "kind">;
let choice: (AudioChoice & { title: string }) | null = null;
export const chosenAudio = (title: string): AudioChoice | null => (choice?.title === title ? choice : null);
/** What the viewer wants to hear of a title: known before the film is open, so that it starts with it. */
export interface SoundWish {
  /** Most wanted first. */
  langs: readonly string[];
  chosen?: AudioChoice | null;
}
export const soundWish = (title: string, langs: readonly string[]): SoundWish => ({ langs, chosen: chosenAudio(title) });
export const rememberAudio = (title: string, t: AudioChoice | undefined): void => void (choice = t?.lang ? { title, lang: t.lang, kind: t.kind } : null);
