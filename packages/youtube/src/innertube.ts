// The viewer's real YouTube home feed, read the way YouTube's own TV app reads it: InnerTube's `browse` with the
// TVHTML5 client and the TV sign-in (auth.ts tvProfile). Unofficial: YouTube can change it at any time, so the parser
// walks the reply for shelves and video tiles rather than following one exact path, and the card falls back to the
// official feed or the popular chart when it finds nothing.
import { feedOf, httpsUrl, type Feed, type FeedRow, uniqueVideos, type Video } from "./feed.ts";

export const INNERTUBE = "https://www.youtube.com/youtubei/v1";
/** A TVHTML5 client version InnerTube takes; it answers older ones as long as they are not too old. */
export const TV_CLIENT_VERSION = "7.20251201.10.00";

/** The pages the home card reads. */
export const BROWSE = { home: "FEwhat_to_watch", subscriptions: "FEsubscriptions", history: "FEhistory", channels: "FEchannels" } as const;

export async function browse(
  token: string,
  browseId: string,
  { fetch: f = fetch, base = INNERTUBE, hl = "en", gl = "US", version = TV_CLIENT_VERSION }: { fetch?: typeof fetch; base?: string; hl?: string; gl?: string; version?: string } = {},
): Promise<unknown> {
  const res = await f(`${base}/browse?prettyPrint=false`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ context: { client: { clientName: "TVHTML5", clientVersion: version, hl, gl } }, browseId }),
  });
  if (!res.ok) throw new Error(`InnerTube browse ${browseId} ${res.status}`);
  return res.json();
}

export type Obj = Record<string, unknown>;
export const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null;

/** The text of a `{ simpleText }` or `{ runs: [{ text }] }`. */
export function textOf(x: unknown): string {
  if (!isObj(x)) return typeof x === "string" ? x : "";
  if (typeof x.simpleText === "string") return x.simpleText;
  if (Array.isArray(x.runs)) return x.runs.map((r) => (isObj(r) && typeof r.text === "string" ? r.text : "")).join("");
  if (typeof x.content === "string") return x.content;
  return "";
}

/** Every object under `x` that has the key `key`, depth first, not looking inside a match. */
export function findAll(x: unknown, key: string, out: Obj[] = [], depth = 0): Obj[] {
  if (depth > 40) return out;
  if (Array.isArray(x)) {
    for (const v of x) findAll(v, key, out, depth + 1);
  } else if (isObj(x)) {
    if (isObj(x[key])) {
      out.push(x[key] as Obj);
      return out;
    }
    for (const v of Object.values(x)) findAll(v, key, out, depth + 1);
  }
  return out;
}

export const first = (x: unknown, key: string): Obj | undefined => findAll(x, key)[0];

/** The largest thumbnail of a list of `{ url, width }`. */
export function biggest(list: unknown): string {
  if (!Array.isArray(list)) return "";
  let best = "";
  let w = -1;
  for (const t of list) {
    if (!isObj(t)) continue;
    const url = httpsUrl(t.url);
    const tw = typeof t.width === "number" ? t.width : 0;
    if (url && tw >= w) {
      best = url;
      w = tw;
    }
  }
  return best;
}

/** A video from a `tileRenderer`; null for channels, playlists, shorts shelves' ads and anything without an id. */
export function tileVideo(tile: Obj): Video | null {
  const type = typeof tile.contentType === "string" ? tile.contentType : "";
  if (type && !type.includes("VIDEO")) return null;
  const watch = first(tile.onSelectCommand, "watchEndpoint");
  const id = typeof watch?.videoId === "string" ? watch.videoId : type && typeof tile.contentId === "string" ? tile.contentId : "";
  if (!id) return null;
  const meta = first(tile.metadata, "tileMetadataRenderer");
  const title = textOf(meta?.title);
  if (!title) return null;
  // The first line under the title is the channel; the next ones are views and age.
  const lines = meta ? findAll(meta.lines, "lineItemRenderer").map((l) => textOf(l.text)).filter((t) => t && t !== "•") : [];
  const thumbs = first(tile.header, "thumbnail");
  const thumb = biggest(thumbs?.thumbnails) || `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
  return { id, title, channel: lines[0] ?? "", thumb };
}

/**
 * A shelf's name: the first title in its header (on the TV, in 2026-12, under
 * `shelfHeaderRenderer.avatarLockup.avatarLockupRenderer.title`), else its own title.
 */
function shelfTitle(shelf: Obj): string {
  return textOf(first(shelf.headerRenderer, "title")) || textOf(first(shelf.header, "title")) || textOf(shelf.title);
}

/**
 * The rows of a `browse` reply: one per shelf with videos, in order, named as YouTube names them; a reply with tiles but
 * no shelves is one row named `fallback`.
 */
export function parseBrowse(body: unknown, fallback = "Recommended"): FeedRow[] {
  const shelves = findAll(body, "shelfRenderer");
  const rows: FeedRow[] = [];
  for (const shelf of shelves) {
    const videos = uniqueVideos(findAll(shelf.content, "tileRenderer").map(tileVideo).filter((v): v is Video => v !== null));
    if (videos.length) rows.push({ label: shelfTitle(shelf) || fallback, videos });
  }
  if (rows.length) return rows;
  const videos = uniqueVideos(findAll(body, "tileRenderer").map(tileVideo).filter((v): v is Video => v !== null));
  return videos.length ? [{ label: fallback, videos }] : [];
}

/**
 * The home feed: YouTube's shelves (the first is the folded card), then Continue watching from the history. Throws when
 * the home page has no videos, so the caller falls back.
 */
export async function homeFeed(token: string, opts: Parameters<typeof browse>[2] = {}, { maxRows = 6 } = {}): Promise<Feed> {
  const [home, history] = await Promise.allSettled([browse(token, BROWSE.home, opts), browse(token, BROWSE.history, opts)]);
  if (home.status === "rejected") throw home.reason;
  const rows = parseBrowse(home.value, "Recommended").slice(0, maxRows);
  if (!rows.length) throw new Error("InnerTube home feed: no videos in the reply");
  const watched = history.status === "fulfilled" ? parseBrowse(history.value, "Watched")[0] : undefined;
  if (watched) rows.splice(1, 0, { label: "Watch again", videos: watched.videos });
  return feedOf(rows);
}
