// The newest videos of the channels a profile follows, from each channel's public feed: no account and no quota. A
// channel's id with "UC" turned to "UULF" names the playlist of its videos without the Shorts and the live streams.
import type { KV } from "./auth.ts";
import { isChannelId, isVideoId, type Video } from "./feed.ts";

const FEED = "https://www.youtube.com/feeds/videos.xml";
/** How long a channel's feed is good for, when it posted lately. */
export const UPLOADS_TTL_MS = 60 * 60 * 1000;
const DAY = 24 * UPLOADS_TTL_MS;
/** Feeds read in one go. Someone who follows hundreds of channels has the rest read later: each is 15 KB, and 50 to read through. */
export const FEEDS_AT_ONCE = 60;
/** With more channels than this, only the newest video of each is kept once it is a month old. */
const MANY = 100;
export const UPLOADS_KEY = "sectv.youtube.uploads";
/** Videos kept of one channel, so that one that posts all day does not take the whole row. */
const PER_CHANNEL = 5;
const TOGETHER = 6;
const TIMEOUT_MS = 8_000;

export const feedUrl = (channelId: string): string => `${FEED}?playlist_id=UULF${channelId.slice(2)}`;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string): string =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name] ?? all;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
const tag = (xml: string, name: string): string => decode(new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? "").trim();

/** The videos of a channel's feed. Read by hand: what counts are five plain fields of 50 KB of descriptions. */
export function parseFeed(xml: string): Video[] {
  return xml.split("<entry>").slice(1).flatMap((e): Video[] => {
    const id = tag(e, "yt:videoId");
    const title = tag(e, "title");
    const at = Date.parse(tag(e, "published"));
    if (!isVideoId(id) || !title || !Number.isFinite(at)) return [];
    const channelId = tag(e, "yt:channelId");
    return [{ id, title, channel: tag(e, "name"), thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, ...(isChannelId(channelId) && { channelId }), at }];
  });
}

/** What a channel is called, for one known by its id alone; null when there is no such channel. */
export async function channelName(id: string, { fetch: f = fetch, signal }: { fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<string | null> {
  if (!isChannelId(id)) return null;
  const res = await f(`${FEED}?channel_id=${id}`, { signal: signal ?? AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`YouTube feed ${res.status}`);
  return tag((await res.text()).split("<entry>")[0], "title") || null;
}

/** What is kept of each channel: when it was read, and its newest videos with nothing that can be worked out. */
type Kept = Record<string, { at: number; videos: [id: string, title: string, at: number][] }>;
type Followed = { id: string; name: string };

export interface Uploads {
  /** What is kept of these channels, newest first: at once, whatever its age. */
  kept(channels: readonly Followed[], count?: number): Video[];
  /**
   * Reads the channels whose feed is due (an hour after the last time, later for one that has not posted for weeks), or all
   * with `force`: 60 at most, those never read first. Says how many did not answer, which keep what they had, and how many
   * are left for the next time. Channels no longer followed are forgotten.
   */
  refresh(channels: readonly Followed[], o?: { signal?: AbortSignal; force?: boolean }): Promise<{ failed: number; left: number }>;
}

/** How long a channel's feed is good for: the longer it has been silent, the longer. */
function goodFor(newest: number | undefined, now: number): number {
  if (newest === undefined) return DAY;
  const silent = now - newest;
  return silent < 14 * DAY ? UPLOADS_TTL_MS : silent < 90 * DAY ? DAY / 2 : 3 * DAY;
}

export function createUploads({ kv, fetch: f = fetch, now = Date.now }: { kv: KV; fetch?: typeof fetch; now?: () => number }): Uploads {
  const load = (): Map<string, Kept[string]> => {
    const raw = kv.get<Kept>(UPLOADS_KEY);
    return new Map(raw && typeof raw === "object" ? Object.entries(raw).filter(([id, k]) => isChannelId(id) && Array.isArray(k?.videos)) : []);
  };

  /** Null when the channel did not answer. */
  async function read(id: string, many: boolean, signal?: AbortSignal): Promise<Kept[string]["videos"] | null> {
    const stop = new AbortController();
    const cancel = () => stop.abort();
    signal?.addEventListener("abort", cancel);
    const timer = setTimeout(cancel, TIMEOUT_MS);
    try {
      const res = await f(feedUrl(id), { signal: stop.signal });
      // A channel with Shorts alone, or none left, has no such playlist: that is an answer.
      if (res.status === 404) return [];
      if (!res.ok) return null;
      const videos = parseFeed(await res.text()).sort((a, b) => b.at! - a.at!);
      return videos.slice(0, PER_CHANNEL).filter((v, i) => !i || !many || now() - v.at! < 30 * DAY).map((v) => [v.id, v.title, v.at!]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }

  return {
    kept(channels, count = 60) {
      const have = load();
      const seen = new Set<string>();
      return channels
        .flatMap((c) => (have.get(c.id)?.videos ?? []).map(([id, title, at]): Video => ({ id, title, channel: c.name, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, channelId: c.id, at })))
        // A premiere has its date before it can be watched.
        .filter((v) => v.at! <= now() && !seen.has(v.id) && seen.add(v.id))
        .sort((a, b) => b.at! - a.at!)
        .slice(0, count);
    },

    async refresh(channels, { signal, force = false } = {}) {
      const before = load();
      const ids = [...new Set(channels.map((c) => c.id))].filter(isChannelId);
      // A clock that was ahead must not keep a channel from being read for years.
      const fresh = (id: string) => {
        const k = before.get(id);
        const age = now() - (k?.at ?? -Infinity);
        return !!k && age >= 0 && age < goodFor(k.videos[0]?.[2], now());
      };
      const all = ids.filter((id) => force || !fresh(id)).sort((a, b) => (before.get(a)?.at ?? 0) - (before.get(b)?.at ?? 0));
      const due = force ? all : all.slice(0, FEEDS_AT_ONCE);
      const got = new Map<string, Kept[string]>();
      let failed = 0;
      let next = 0;
      const worker = async () => {
        while (next < due.length && !signal?.aborted) {
          const id = due[next++];
          const videos = await read(id, ids.length > MANY, signal);
          if (videos) got.set(id, { at: now(), videos });
          else if (!signal?.aborted) failed++;
        }
      };
      await Promise.all(Array.from({ length: Math.min(TOGETHER, due.length) }, worker));
      if (got.size || ids.length !== before.size) {
        // Read again: another refresh may have written meanwhile.
        const have = load();
        for (const [id, k] of got) have.set(id, k);
        kv.set(UPLOADS_KEY, Object.fromEntries(ids.flatMap((id) => (have.has(id) ? [[id, have.get(id)!]] : []))));
      }
      return { failed, left: all.length - due.length };
    },
  };
}
