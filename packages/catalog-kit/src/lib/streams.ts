import { episodeHint } from "@secretary/core";
import type { StreamMeta } from "@secretary/plugins";
import type { FileHint } from "./episodes.ts";
import { tr } from "@secretary/tv-kit/src/i18n.ts";

export interface Stream {
  name: string;
  title: string;
  url: string;
  /** The plugin provider (scraper id) that found it. */
  provider?: string;
  /** A provider's message in a source's place (packages/plugins isNotice): shown in the sheet, never autoplayed. */
  notice?: boolean;
  /** The provider's binge group: the same release across episodes shares it (the source memory follows it). */
  group?: string;
  /** The file's name, when the provider gives it. */
  file?: string;
  /** What the provider worked out about the release (packages/plugins readMeta), read before the text. */
  meta?: StreamMeta;
  /** The torrent of a ready-made link that names it (packages/plugins toItem): what a party shares (lib/party.ts). */
  hash?: string;
}

/** Streams so far for one title; `done` once the search is over (the list then never changes). */
export type StreamWatcher = (streams: Stream[], done: boolean) => void;

export interface StreamClient {
  get(id: string, hint?: FileHint, overrideType?: "movie" | "series"): Promise<Stream[]>;
  /** Like get, with partial results while providers are still answering. Returns a function that stops watching. */
  watch(id: string, hint: FileHint | undefined, overrideType: "movie" | "series" | undefined, cb: StreamWatcher): () => void;
  warm(url: string): Promise<void>;
}

export interface ParsedStreamInfo {
  resolution: "4K" | "1080p" | "720p" | "SD";
  hdr?: "DV" | "HDR10+" | "HDR10";
  /** Dolby Vision and no HDR10 under it: on a TV without Dolby Vision its colours are wrong. */
  dvOnly?: true;
  codec?: "HEVC" | "AVC" | "AV1";
  audio?: "ATMOS" | "TRUEHD" | "DDP 5.1" | "5.1" | "AAC";
  /** Undefined when the text names neither the channels nor a format that tells. */
  channels?: "surround" | "stereo";
  container?: "MP4" | "MKV";
  size?: string;
  badges: string[];
  cleanTitle: string;
}

const resolutionOf = (text: string): ParsedStreamInfo["resolution"] | undefined =>
  /\b(2160p|4k|uhd)\b/i.test(text) ? "4K" : /\b1080p\b/i.test(text) ? "1080p" : /\b720p\b/i.test(text) ? "720p" : undefined;
const hdrOf = (text: string): ParsedStreamInfo["hdr"] =>
  /\b(dovi|dolby\s*vision|dv)\b/i.test(text) ? "DV" : /hdr10\+/i.test(text) ? "HDR10+" : /\bhdr(?:10)?\b/i.test(text) ? "HDR10" : undefined;
const codecOf = (text: string): ParsedStreamInfo["codec"] =>
  /\b(hevc|x265|h\.?265)\b/i.test(text) ? "HEVC" : /\bav1\b/i.test(text) ? "AV1" : /\b(avc|x264|h\.?264)\b/i.test(text) ? "AVC" : undefined;
const audioOf = (text: string): ParsedStreamInfo["audio"] =>
  /\batmos\b/i.test(text)
    ? "ATMOS"
    : /\btruehd\b/i.test(text)
      ? "TRUEHD"
      : /\b(ddp|eac3|dd\+)\b/i.test(text)
        ? "DDP 5.1"
        : /\b(?:(?:dd)?5\.1(?!\s*[GM](?:i?B|i?o\b))|ac3)\b/i.test(text)
          ? "5.1"
          : /\baac\b/i.test(text)
            ? "AAC"
            : undefined;

/** "5.1", and never the 5.1 of "5.1 GB", "5.1 Go" or of "15.1". */
const SURROUND = /(?<!\d)[5-7]\.1(?!\d|\s*[GM](?:i?B|i?o\b))|\b(?:atmos|true-?hd|dts(?:-?(?:hd|x))?)\b/i;
const STEREO = /(?<![\dv])[12]\.0(?!\d|\s*[GM](?:i?B|i?o\b))|\b(?:stereo|mono)\b/i;
/** By the channels where they are named, else by the format: Dolby is surround as a rule, the light ones stereo. */
const channelsOf = (text: string): ParsedStreamInfo["channels"] =>
  SURROUND.test(text) ? "surround" : STEREO.test(text) ? "stereo" : /\b(?:ddpa?|dd\+|e-?ac-?3|ac-?3)\b/i.test(text) ? "surround" : /\b(?:(?:he-?)?aac|opus|mp3)\b/i.test(text) ? "stereo" : undefined;

/** A Dolby Vision release that has HDR10 under it says so, is taken from a disc (they always have), or names its profile. */
const HDR_UNDER = /\bhdr|\b(?:remux|blu-?ray)\b|\b(?:dv|dovi)[ .]?p(?:rofile)?[ .]?[78]\b/i;

/** A file size in a text: "12.3 GB", "14.5 GiB", or the French "102,0 Go". Never a bitrate ("88 Mb/s", "25 Mbps"). */
const SIZE = /(\d+(?:[.,]\d+)?)\s*([GM])i?[Bo](?!\p{L}|\s*\/\s*s)/iu;
/** The first size a text names, as "102.0 GB" whatever its units were called. */
function sizeIn(text: string): string | undefined {
  const [, n, unit] = SIZE.exec(text) ?? [];
  return n && `${n.replace(",", ".")} ${unit.toUpperCase()}B`;
}

/** "12.3 GB" or "700 MB" in GB; null for no size. */
export function gbIn(size: string | undefined): number | null {
  const [, n, unit] = /(\d+(?:\.\d+)?)\s*(GB|MB)/i.exec(size ?? "") ?? [];
  return n ? Number(n) / (unit.toUpperCase() === "MB" ? 1024 : 1) : null;
}

/** "12.3 GB" from a byte count, as the providers' text writes it. */
const sizeOf = (bytes: number) =>
  bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;

/** The HDR format from `_meta`: Dolby Vision first, as the text reading does; `hdr: true` is HDR10. */
function metaHdr(m: StreamMeta): ParsedStreamInfo["hdr"] | null {
  if (m.dv) return "DV";
  if (m.hdr === true) return "HDR10";
  if (typeof m.hdr === "string") return hdrOf(m.hdr) ?? "HDR10";
  return m.hdr === false ? null : undefined;
}

/**
 * Extracts structured technical badges and file size from a Stremio or debrid stream's
 * `name` and `title`, for the detail page's "Will play" line and the sources sheet.
 * A provider's `_meta` (stream.meta) wins field by field; what it leaves out is read from the text.
 */
export function parseStreamInfo(stream: Stream): ParsedStreamInfo {
  const combined = `${stream.name ?? ""} ${stream.title ?? ""}`;
  const m = stream.meta;

  // `_meta` may give the resolution as 2160 or as "2160p".
  const metaRes = m?.resolution != null ? String(m.resolution).replace(/^(\d+)$/, "$1p") : "";
  const resolution: ParsedStreamInfo["resolution"] = resolutionOf(metaRes) ?? resolutionOf(combined) ?? "SD";
  const fromMeta = m ? metaHdr(m) : undefined;
  const hdr: ParsedStreamInfo["hdr"] = fromMeta === null ? undefined : (fromMeta ?? hdrOf(combined));
  const codec = (m?.codec ? codecOf(m.codec) : undefined) ?? codecOf(combined);
  const audio = (m?.audio ? audioOf(m.audio) : undefined) ?? audioOf(combined);
  const dvOnly = hdr === "DV" && !(m?.hdr ?? HDR_UNDER.test(combined));
  const channels = (m?.audio ? channelsOf(m.audio) : undefined) ?? channelsOf(combined);

  let container: ParsedStreamInfo["container"];
  if (/\.mp4\b|\bmp4\b/i.test(combined)) container = "MP4";
  else if (/\.mkv\b|\bmkv\b/i.test(combined)) container = "MKV";

  const size = m?.sizeBytes ? sizeOf(m.sizeBytes) : sizeIn(combined);

  const badges: string[] = [resolution];
  if (hdr) badges.push(hdr);
  if (codec) badges.push(codec);
  if (audio) badges.push(audio);
  if (container === "MP4") badges.push("MP4");

  const firstLine = (stream.title || stream.name || tr("Cached Stream"))
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)[0] ?? tr("Cached Stream");

  return {
    resolution,
    hdr,
    ...(dvOnly ? { dvOnly } : {}),
    codec,
    audio,
    ...(channels ? { channels } : {}),
    container,
    size,
    badges,
    cleanTitle: firstLine,
  };
}

const TTL_MS = 4 * 60_000;

/** Adds the episode numbers to a resolve URL as ?s=&e=&a=, which say which file of a batch to play (lib/playable.ts). */
export function withHint(url: string, hint: FileHint): string {
  const params = [["s", hint.season], ["e", hint.episode], ["a", hint.absolute]]
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  if (!params) return url;
  return url + (url.includes("?") ? "&" : "?") + params;
}

/** What the plugin host answers (packages/plugins); passed in so this file stays free of the Worker build. */
export type FindStreams = (
  id: string,
  type: "movie" | "series",
  hint: FileHint | undefined,
  onPartial: (streams: Stream[]) => void,
  /** Aborted when nobody waits for the answer any more: the providers still running are stopped. */
  signal?: AbortSignal,
) => Promise<{ streams: Stream[] }>;

/**
 * Streams from Nuvio plugins and addons, found on the TV. Results are cached for each title and shared between callers
 * in flight, so a dwell on the page and the Play press make one search between them. Plugin torrents (debrid:…) carry the
 * episode numbers for the file choice; links from a provider are used as they are. Nothing is found while none is `active`.
 */
export function createPluginStreamClient(
  find: FindStreams,
  active: () => boolean,
  playable: (url: string) => Promise<string>,
  defaultType: "movie" | "series",
  now: () => number = Date.now,
): StreamClient {
  // One search per title and episode, shared by every caller; `partial` is the latest snapshot while it runs. A search
  // only watched (a title page) is stopped once its last watcher leaves before it is done; one asked with `get` (the
  // player's failover, a prefetch) is kept to the end (`held`).
  type Entry = {
    at: number;
    p: Promise<Stream[]>;
    partial: Stream[];
    done: boolean;
    watchers: Set<StreamWatcher>;
    held: boolean;
    stop: AbortController;
  };
  const cache = new Map<string, Entry>();
  const keyOf = (type: string, id: string, hint?: FileHint) =>
    `${type}:${id}|${hint?.season ?? ""}|${hint?.episode ?? ""}|${hint?.absolute ?? ""}|${hint?.year ?? ""}|${hint?.anime ?? ""}`;
  // Plugin torrents carry the episode numbers, for the file choice when they are resolved.
  // A plain IMDb episode id ("tt…:1:5") has no hint from the page, yet a season pack must still be told the episode:
  // without it the file choice falls to the provider's index or the largest file, which is some other episode.
  const withHints = (streams: Stream[], hint?: FileHint, id?: string) => {
    const merged = { ...(id ? episodeHint(id) : null), ...hint };
    return Object.keys(merged).length
      ? streams.map((s) => (s.url.startsWith("debrid:") ? { ...s, url: withHint(s.url, merged) } : s))
      : streams;
  };

  function search(id: string, hint: FileHint | undefined, overrideType: "movie" | "series" | undefined): Entry {
    const type = overrideType ?? defaultType;
    const key = keyOf(type, id, hint);
    const hit = cache.get(key);
    if (hit && now() - hit.at < TTL_MS) return hit;
    const entry: Entry = { at: now(), p: Promise.resolve([]), partial: [], done: false, watchers: new Set(), held: false, stop: new AbortController() };
    entry.p = find(
      id,
      type,
      hint,
      (streams) => {
        entry.partial = withHints(streams, hint, id);
        for (const w of entry.watchers) w(entry.partial, false);
      },
      entry.stop.signal,
    ).then(({ streams }) =>
      entry.stop.signal.aborted ? [] : withHints(streams, hint, id),
    );
    // A partial list is never kept as the answer: only the final one is cached.
    cache.set(key, entry);
    entry.p.then(
      () => void (entry.done = true),
      () => cache.delete(key),
    );
    return entry;
  }

  function get(id: string, hint?: FileHint, overrideType?: "movie" | "series"): Promise<Stream[]> {
    if (!active()) return Promise.resolve([]);
    const entry = search(id, hint, overrideType);
    entry.held = true;
    return entry.p;
  }

  function watch(
    id: string,
    hint: FileHint | undefined,
    overrideType: "movie" | "series" | undefined,
    cb: StreamWatcher,
  ): () => void {
    let live = true;
    if (!active()) {
      void Promise.resolve().then(() => live && cb([], true));
      return () => void (live = false);
    }
    const entry = search(id, hint, overrideType);
    const w: StreamWatcher = (s, done) => {
      if (live) cb(s, done);
    };
    entry.watchers.add(w);
    if (entry.partial.length && !entry.done) w(entry.partial, false);
    void entry.p.then(
      (s) => w(s, true),
      () => w([], true),
    );
    return () => {
      live = false;
      entry.watchers.delete(w);
      // Nobody waits for it any more: stop the providers and forget the unfinished search.
      if (!entry.done && !entry.held && !entry.watchers.size) {
        entry.stop.abort();
        if (cache.get(keyOf(overrideType ?? defaultType, id, hint)) === entry) cache.delete(keyOf(overrideType ?? defaultType, id, hint));
      }
    };
  }

  /** Resolves a debrid link now, or asks a provider's redirector to, so the player's open() is fast. Never throws. */
  async function warm(url: string): Promise<void> {
    try {
      if (url.startsWith("debrid:")) await playable(url);
      else await fetch(url, { redirect: "manual" });
    } catch {
      // Best effort.
    }
  }

  return { get, warm, watch };
}
