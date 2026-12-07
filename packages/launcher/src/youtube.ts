// The YouTube home card: what is popular now, as three thumbnails, read from the YouTube Data API with a key of the
// viewer's own (NEST_YOUTUBE_API_KEY in .env.tizen). OK on one opens it in the TV's YouTube app; without a key the card
// is a plain way into the app. Pure apart from the store and fetch it is handed, so it is unit tested.

export const YOUTUBE_KEY = "nest.youtube";
/** How long a pull is good for. */
export const YOUTUBE_TTL_MS = 60 * 60 * 1000;
/** A card shows this many videos. */
export const CARD_VIDEOS = 3;

export interface Video {
  id: string;
  title: string;
  channel: string;
  thumb: string;
}

interface ApiItem {
  id?: unknown;
  snippet?: { title?: unknown; channelTitle?: unknown; thumbnails?: Record<string, { url?: unknown } | undefined> };
}

/** The videos of a `videos.list` reply; items without an id, a title or a picture are dropped. */
export function parseVideos(body: unknown): Video[] {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  const out: Video[] = [];
  for (const raw of items as ApiItem[]) {
    const t = raw?.snippet?.thumbnails;
    const thumb = [t?.maxres, t?.standard, t?.high, t?.medium, t?.default].map((x) => x?.url).find((u): u is string => typeof u === "string" && u !== "");
    if (typeof raw?.id !== "string" || !raw.id || typeof raw.snippet?.title !== "string" || !thumb) continue;
    out.push({ id: raw.id, title: raw.snippet.title, channel: typeof raw.snippet.channelTitle === "string" ? raw.snippet.channelTitle : "", thumb });
  }
  return out;
}

/** "GB" from "en-GB"; the API needs a region for its most-popular chart. */
export const regionOf = (language: string | undefined): string => /^[a-z]{2,3}-([A-Za-z]{2})$/.exec(language ?? "")?.[1].toUpperCase() ?? "US";

export const popularUrl = (key: string, region: string, count = CARD_VIDEOS): string =>
  `https://www.googleapis.com/youtube/v3/videos?part=snippet&chart=mostPopular&maxResults=${count}&regionCode=${region}&key=${encodeURIComponent(key)}`;

interface Cached {
  at: number;
  videos: Video[];
}

export function loadVideos(store: { getItem(k: string): string | null }, now = Date.now()): { videos: Video[]; fresh: boolean } {
  try {
    const c = JSON.parse(store.getItem(YOUTUBE_KEY) ?? "null") as Cached | null;
    return c && Array.isArray(c.videos) ? { videos: c.videos, fresh: now - c.at < YOUTUBE_TTL_MS } : { videos: [], fresh: false };
  } catch {
    return { videos: [], fresh: false };
  }
}

/** Pulls the popular videos and keeps them; a failed pull keeps the last copy (returned as is). */
export async function refreshVideos(
  store: { getItem(k: string): string | null; setItem(k: string, v: string): void },
  key: string,
  region: string,
  f: typeof fetch = fetch,
  now = Date.now(),
): Promise<Video[]> {
  const have = loadVideos(store, now);
  if (!key || have.fresh) return have.videos;
  try {
    const res = await f(popularUrl(key, region));
    if (!res.ok) return have.videos;
    const videos = parseVideos(await res.json());
    if (!videos.length) return have.videos;
    store.setItem(YOUTUBE_KEY, JSON.stringify({ at: now, videos } satisfies Cached));
    return videos;
  } catch {
    return have.videos;
  }
}

/**
 * What the YouTube app takes to play a video: the plain `v=<id>` as its PAYLOAD app-control datum (measured on the TV,
 * docs/youtube.md; a watch address or a JSON payload only brings the app forward).
 */
export const watchPayload = (id: string): string => `v=${encodeURIComponent(id)}`;

// The viewer's own YouTube (docs/youtube.md). Signed in with YouTube's TV client, the card shows their real home feed;
// signed in with their own Google Cloud client, their subscriptions and likes; signed out, what is popular. A failed
// read keeps the viewer's last feed, else falls back to what is popular, so the card always shows something.

export interface FeedRow {
  label: string;
  videos: Video[];
}
export interface Feed {
  rows: FeedRow[];
}
/** Where the card's videos came from. */
export type FeedFrom = "home" | "subscriptions" | "popular";

export const FEED_KEY = "nest.youtube.feed";
export const POPULAR_ROW = "Popular on YouTube";

interface CachedFeed {
  at: number;
  from: FeedFrom;
  /** The sign-in it was read with ("tv", "official" or "" signed out): another sign-in reads again at once. */
  who: string;
  feed: Feed;
}

const isFeed = (f: unknown): f is Feed => !!f && Array.isArray((f as Feed).rows);

/** The last feed; before the first one, the popular videos an older Secretary kept, as one row. */
export function loadFeed(store: { getItem(k: string): string | null }, who: string, now = Date.now()): { feed: Feed; from: FeedFrom; fresh: boolean } {
  try {
    const c = JSON.parse(store.getItem(FEED_KEY) ?? "null") as CachedFeed | null;
    if (c && isFeed(c.feed)) return { feed: c.feed, from: c.from, fresh: c.who === who && now - c.at < YOUTUBE_TTL_MS };
  } catch {
    // Read the old cache below.
  }
  const old = loadVideos(store, now);
  return { feed: { rows: old.videos.length ? [{ label: POPULAR_ROW, videos: old.videos }] : [] }, from: "popular", fresh: false };
}

/** What the card reads with: the signed-in kind and a token for it, and the two signed-in readers (youtube package). */
export interface FeedSources {
  who: "tv" | "official" | "";
  token: () => Promise<string | null>;
  home: (token: string) => Promise<Feed>;
  official: (token: string) => Promise<Feed>;
  /** The Data API key and region for the popular chart (empty key: no chart). */
  key: string;
  region: string;
  fetch?: typeof fetch;
}

const hasVideos = (f: Feed) => f.rows.some((r) => r.videos.length > 0);

/**
 * Reads the card's feed (the home feed or the subscriptions, by sign-in, else popular) and keeps it for an hour. A failed read keeps the
 * last copy.
 */
export async function refreshFeed(
  store: { getItem(k: string): string | null; setItem(k: string, v: string): void },
  s: FeedSources,
  now = Date.now(),
): Promise<{ feed: Feed; from: FeedFrom }> {
  const have = loadFeed(store, s.who, now);
  if (have.fresh) return have;
  const keep = (feed: Feed, from: FeedFrom) => {
    store.setItem(FEED_KEY, JSON.stringify({ at: now, from, who: s.who, feed } satisfies CachedFeed));
    return { feed, from };
  };
  const token = s.who ? await s.token().catch(() => null) : null;
  if (token && s.who === "tv") {
    const home = await s.home(token).catch(() => null);
    if (home && hasVideos(home)) return keep(home, "home");
  }
  // Only the viewer's own client reaches the Data API: it answers a TV sign-in's token with 403 (measured on the TV,
  // docs/youtube.md), so a failed home feed keeps the last one rather than asking for the subscriptions.
  if (token && s.who === "official") {
    const subs = await s.official(token).catch(() => null);
    if (subs && hasVideos(subs)) return keep(subs, "subscriptions");
  }
  if (token) {
    // Offline or a hiccup: the viewer's own last feed beats the popular chart.
    if (have.from !== "popular" && hasVideos(have.feed)) return have;
  }
  const popular = await refreshVideos(store, s.key, s.region, s.fetch, now);
  if (popular.length) return keep({ rows: [{ label: POPULAR_ROW, videos: popular }] }, "popular");
  return have;
}
