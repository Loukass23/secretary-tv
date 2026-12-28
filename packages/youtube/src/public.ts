// YouTube without an account: search, a channel's page, the videos beside a video, and what a link or an @name stands
// for. InnerTube with the phone site's client: the same videos as the desktop site's in a third of the size (130-190 KB
// against 440-860, 2026-12-24), which counts on a TV. Unofficial, as innertube.ts is: YouTube can change it at any time, so
// the parsers look for the items anywhere in an answer and leave out what they cannot read.
import { isChannelId, isVideoId, uniqueVideos, type Video } from "./feed.ts";
import { biggest, findAll, first, INNERTUBE, isObj, type Obj, textOf } from "./innertube.ts";

const CLIENT = { clientName: "MWEB", clientVersion: "2.20251201.01.00" };
/** YouTube's own filters: a search for videos only, for channels only, and a channel's Videos tab, newest first. */
const ONLY_VIDEOS = "EgIQAQ==";
const VIDEOS_THIS_MONTH = "EgQIBBAB";
const ONLY_CHANNELS = "EgIQAg==";
const VIDEOS_TAB = "EgZ2aWRlb3PyBgQKAjoA";
/** A channel's own search, with nothing asked: who it is in 28 KB, where its videos come with 150. */
const SEARCH_TAB = "EgZzZWFyY2jyBgQKAloA";
const TIMEOUT_MS = 10_000;

export interface Ask {
  /** The language of YouTube's own words, and the country its results are for. */
  hl?: string;
  gl?: string;
  signal?: AbortSignal;
  fetch?: typeof fetch;
}

export interface Channel {
  id: string;
  name: string;
  /** "@name". */
  handle?: string;
  avatar?: string;
  /** As YouTube words it: "23,1 M d'abonnés". */
  subscribers?: string;
}

/** Some items and, when there are more, what to ask for them with. */
export interface Page<T> {
  items: T[];
  more?: string;
}

/** An answer that is not one: `status` 0 when nothing came back. */
export class YoutubeError extends Error {
  readonly status: number;
  constructor(what: string, status: number) {
    super(`YouTube ${what} ${status || "did not answer"}`);
    this.status = status;
  }
}

async function ask(path: string, body: Obj, { hl = "en", gl = "US", signal, fetch: f = fetch }: Ask): Promise<unknown> {
  const stop = new AbortController();
  const cancel = () => stop.abort(signal?.reason);
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel);
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await f(`${INNERTUBE}/${path}?prettyPrint=false`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ context: { client: { ...CLIENT, hl, gl } }, ...body }),
      signal: stop.signal,
    });
    if (!res.ok) throw new YoutubeError(path, res.status);
    return await res.json();
  } catch (err) {
    // The caller's own stop stays one: it is not a failure to tell anybody about.
    if (err instanceof YoutubeError || signal?.aborted) throw err;
    throw new YoutubeError(path, 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

/** "1:21:39" or "5:14" in seconds. */
export function secondsOf(length: string): number | undefined {
  if (!/^\d{1,3}(:\d{2}){1,2}$/.test(length)) return undefined;
  return length.split(":").reduce((n, part) => n * 60 + Number(part), 0);
}

/** The same picture no larger than asked: YouTube serves any size, and hands out 900 px faces. */
export const sized = (url: string, px: number): string => url.replace(/=s\d+/, `=s${px}`);

const browseIdOf = (x: unknown): string | undefined => {
  const id = first(x, "browseEndpoint")?.browseId;
  return isChannelId(id) ? id : undefined;
};

/** Leaves out what is not there, so that two videos compare equal and little is stored. */
const known = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && v !== false)) as Partial<T>;

const thumbOf = (id: string, thumbs: unknown): string => biggest(thumbs) || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** An item of the phone site's lists; the desktop site's older ones have the same parts under other names. */
function itemVideo(v: Obj): Video | null {
  const id = v.videoId;
  const title = textOf(v.headline) || textOf(v.title);
  if (!isVideoId(id) || !title) return null;
  const styles = findAll(v.thumbnailOverlays, "thumbnailOverlayTimeStatusRenderer").map((o) => o.style);
  if (styles.includes("SHORTS")) return null;
  const by = v.shortBylineText ?? v.longBylineText ?? v.ownerText;
  return {
    id,
    title,
    channel: textOf(by),
    thumb: thumbOf(id, (v.thumbnail as Obj | undefined)?.thumbnails),
    ...known({
      channelId: browseIdOf(by),
      seconds: secondsOf(textOf(v.lengthText)),
      live: styles.includes("LIVE"),
      views: textOf(v.shortViewCountText),
      when: textOf(v.publishedTimeText),
    }),
  };
}

/** The desktop site's newer item, which YouTube is moving its lists to. */
function lockupVideo(v: Obj): Video | null {
  const id = v.contentId;
  const meta = first(v.metadata, "lockupMetadataViewModel");
  const title = textOf(meta?.title);
  if (v.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO" || !isVideoId(id) || !title) return null;
  const rows = findAll(meta?.metadata, "contentMetadataViewModel")
    .flatMap((m) => (Array.isArray(m.metadataRows) ? m.metadataRows : []))
    .map((r) => (isObj(r) && Array.isArray(r.metadataParts) ? r.metadataParts : []).map((p) => (isObj(p) ? textOf(p.text) : "")).filter(Boolean));
  // The channel has a line to itself, over the views and the age; on the channel's own page it is left out.
  const [by, numbers] = rows.length > 1 ? [rows[0][0], rows[1]] : ["", rows[0] ?? []];
  const badges = findAll(v.contentImage, "thumbnailBadgeViewModel");
  return {
    id,
    title,
    channel: by ?? "",
    thumb: thumbOf(id, first(v.contentImage, "image")?.sources),
    ...known({
      channelId: browseIdOf(meta),
      seconds: badges.map((b) => secondsOf(textOf(b.text))).find((n) => n !== undefined),
      live: badges.some((b) => String(b.badgeStyle).includes("LIVE")),
      views: numbers[0],
      when: numbers[1],
    }),
  };
}

const VIDEO_ITEMS = ["videoWithContextRenderer", "videoRenderer", "compactVideoRenderer", "gridVideoRenderer"];

/** The videos of any answer, in its order, each once. */
export function videosOf(body: unknown): Video[] {
  const kind = VIDEO_ITEMS.find((k) => first(body, k));
  const found = kind ? findAll(body, kind).map(itemVideo) : findAll(body, "lockupViewModel").map(lockupVideo);
  return uniqueVideos(found.filter((v): v is Video => v !== null));
}

/** The channels of a search. YouTube puts the @name where the subscribers were, and them where the videos were. */
export function channelsOf(body: unknown): Channel[] {
  const kind = first(body, "compactChannelRenderer") ? "compactChannelRenderer" : "channelRenderer";
  return findAll(body, kind).flatMap((c) => {
    const name = textOf(c.displayName) || textOf(c.title);
    if (!isChannelId(c.channelId) || !name) return [];
    const said = [textOf(c.subscriberCountText), textOf(c.videoCountText)];
    return [{
      id: c.channelId,
      name,
      ...known({
        handle: said.find((s) => s.startsWith("@")),
        avatar: sized(biggest((c.thumbnail as Obj | undefined)?.thumbnails), 176),
        subscribers: said.find((s) => s && !s.startsWith("@")),
      }),
    }];
  });
}

/** What the next page is asked for with: the first of its kind, as an answer has others for its panels. */
function moreOf(body: unknown): string | undefined {
  const token = first(first(body, "continuationItemRenderer"), "continuationCommand")?.token;
  return typeof token === "string" && token ? token : undefined;
}

const page = <T>(items: T[], body: unknown): Page<T> => {
  const more = moreOf(body);
  // Nothing on this page means nothing after it: YouTube goes on handing out tokens.
  return items.length && more ? { items, more } : { items };
};

export async function searchVideos(query: string, o: Ask = {}, more?: string): Promise<Page<Video>> {
  const body = await ask("search", more ? { continuation: more } : { query, params: ONLY_VIDEOS }, o);
  return page(videosOf(body), body);
}

/** The videos of the last month for some words. */
export async function recentVideos(query: string, o: Ask = {}): Promise<Video[]> {
  return videosOf(await ask("search", { query, params: VIDEOS_THIS_MONTH }, o));
}

export async function searchChannels(query: string, o: Ask = {}, more?: string): Promise<Page<Channel>> {
  const body = await ask("search", more ? { continuation: more } : { query, params: ONLY_CHANNELS }, o);
  return page(channelsOf(body), body);
}

export interface ChannelPage extends Page<Video> {
  channel: Channel;
}

function channelOf(body: unknown, id: string): Channel | null {
  const meta = first(body, "channelMetadataRenderer");
  const name = textOf(meta?.title);
  if (!name) return null;
  const lines = findAll(first(body, "pageHeaderViewModel")?.metadata, "text").map(textOf).filter(Boolean);
  const vanity = typeof meta?.vanityChannelUrl === "string" ? /\/(@[^/?#]+)$/.exec(meta.vanityChannelUrl)?.[1] : undefined;
  return {
    id,
    name,
    ...known({
      handle: lines.find((l) => l.startsWith("@")) ?? vanity,
      avatar: sized(biggest((meta?.avatar as Obj | undefined)?.thumbnails), 176),
      // The line after the @name: subscribers, then the count of videos.
      subscribers: lines.find((l) => !l.startsWith("@")),
    }),
  };
}

/** A channel and its videos, newest first. */
export async function channelPage(id: string, o: Ask = {}): Promise<ChannelPage> {
  if (!isChannelId(id)) throw new YoutubeError("channel", 404);
  const body = await ask("browse", { browseId: id, params: VIDEOS_TAB }, o);
  const channel = channelOf(body, id);
  if (!channel) throw new YoutubeError("channel", 404);
  return { channel, ...withOwner(page(videosOf(body), body), channel) };
}

/** Who a channel is, without its videos; null when there is none. */
export async function channelFace(id: string, o: Ask = {}): Promise<Channel | null> {
  if (!isChannelId(id)) return null;
  return channelOf(await ask("browse", { browseId: id, params: SEARCH_TAB }, o), id);
}

const TIMES: Record<string, number> = { k: 1e3, m: 1e6, md: 1e9, b: 1e9 };
/** How many follow a channel, from YouTube's words ("23,1 M d'abonnés", "1.2M subscribers"); 0 when they do not say. */
export function followersOf(c: Pick<Channel, "subscribers">): number {
  const m = /([\d.,\s\u00a0\u202f]*\d)[\s\u00a0\u202f]*(md|[kmb])?(?![a-zà-ÿ])/i.exec(c.subscribers ?? "");
  if (!m) return 0;
  const times = m[2] && TIMES[m[2].toLowerCase()];
  // With a unit the mark is a decimal one; without, it parts the thousands.
  return times ? Number(m[1].replace(/[\s\u00a0\u202f]/g, "").replace(",", ".")) * times : Number(m[1].replace(/\D/g, ""));
}

/** The items of a channel's page do not say whose they are. */
const withOwner = (p: Page<Video>, c: Pick<Channel, "id" | "name">): Page<Video> => ({ ...p, items: p.items.map((v) => ({ ...v, channel: v.channel || c.name, channelId: v.channelId ?? c.id })) });

export async function moreOfChannel(c: Pick<Channel, "id" | "name">, more: string, o: Ask = {}): Promise<Page<Video>> {
  const body = await ask("browse", { continuation: more }, o);
  return withOwner(page(videosOf(body), body), c);
}

/** What YouTube puts beside a video. */
export async function relatedVideos(id: string, o: Ask = {}, more?: string): Promise<Page<Video>> {
  if (!isVideoId(id)) return { items: [] };
  const body = await ask("next", more ? { continuation: more } : { videoId: id }, o);
  const p = page(videosOf(body), body);
  return { ...p, items: p.items.filter((v) => v.id !== id) };
}

/** Title and channel of one video, from YouTube's public page for embedding it. Null when nobody may see it, or it is gone. */
export async function videoById(id: string, { signal, fetch: f = fetch }: Ask = {}): Promise<Video | null> {
  if (!isVideoId(id)) return null;
  const res = await f(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: signal ?? AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  if (!res) throw new YoutubeError("oembed", 0);
  if (!res.ok) {
    if (res.status >= 500 || res.status === 429) throw new YoutubeError("oembed", res.status);
    return null;
  }
  const d = (await res.json().catch(() => null)) as { title?: unknown; author_name?: unknown } | null;
  if (typeof d?.title !== "string" || !d.title) return null;
  return { id, title: d.title, channel: typeof d.author_name === "string" ? d.author_name : "", thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

export type Link = { channelId: string } | { videoId: string };

const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"]);

/** What a pasted line stands for without asking anybody; `ask`: an address YouTube has to look up. */
export function readLink(text: string): Link | { ask: string } | null {
  const s = text.trim();
  if (isChannelId(s)) return { channelId: s };
  if (/^@[^\s/?#]{1,60}$/.test(s)) return { ask: `https://www.youtube.com/${encodeURI(s)}` };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const video = url.hostname.endsWith("youtu.be") ? parts[0] : parts[0] === "watch" ? url.searchParams.get("v") : ["shorts", "live", "embed"].includes(parts[0]) ? parts[1] : null;
  if (isVideoId(video)) return { videoId: video };
  if (parts[0] === "channel") return isChannelId(parts[1]) ? { channelId: parts[1] } : null;
  if (parts[0]?.startsWith("@")) return { ask: `https://www.youtube.com/${parts[0]}` };
  return ["c", "user"].includes(parts[0]) && parts[1] ? { ask: `https://www.youtube.com/${parts[0]}/${parts[1]}` } : null;
}

/** The channel or video a link, an @name or an id stands for; null when it is none, or nobody has it. */
export async function resolveLink(text: string, o: Ask = {}): Promise<Link | null> {
  const l = readLink(text);
  if (!l || !("ask" in l)) return l;
  try {
    const id = browseIdOf(await ask("navigation/resolve_url", { url: l.ask }, o));
    return id ? { channelId: id } : null;
  } catch (err) {
    if (err instanceof YoutubeError && err.status === 404) return null;
    throw err;
  }
}
