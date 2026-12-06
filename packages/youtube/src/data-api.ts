// The official YouTube Data API v3, signed in: new uploads from the viewer's subscriptions, and their liked videos.
// The API has no "recommended for you" feed; that is innertube.ts.
import { feedOf, type Feed, type Video } from "./feed.ts";

export const DATA_API = "https://www.googleapis.com/youtube/v3";

type Get = (path: string) => Promise<unknown>;

/** A signed-in GET of the Data API; throws on a non-2xx answer. */
export const dataGet =
  (token: string, f: typeof fetch = fetch): Get =>
  async (path) => {
    const res = await f(`${DATA_API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`YouTube Data API ${path.split("?")[0]} ${res.status}`);
    return res.json();
  };

interface Snippet {
  title?: unknown;
  channelTitle?: unknown;
  videoOwnerChannelTitle?: unknown;
  publishedAt?: unknown;
  resourceId?: { videoId?: unknown; channelId?: unknown };
  thumbnails?: Record<string, { url?: unknown } | undefined>;
}

const bestThumb = (t: Snippet["thumbnails"]): string | undefined =>
  [t?.maxres, t?.standard, t?.high, t?.medium, t?.default].map((x) => x?.url).find((u): u is string => typeof u === "string" && u !== "");

const itemsOf = (body: unknown): { id?: unknown; snippet?: Snippet }[] => {
  const items = (body as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items : [];
};

/** A video from a `videos.list` item (id is the video's) or a `playlistItems.list` item (id is in resourceId). */
function toVideo(raw: { id?: unknown; snippet?: Snippet }): (Video & { at: number }) | null {
  const s = raw?.snippet;
  const id = typeof raw?.id === "string" && !s?.resourceId ? raw.id : s?.resourceId?.videoId;
  const thumb = bestThumb(s?.thumbnails);
  if (typeof id !== "string" || !id || typeof s?.title !== "string" || !thumb) return null;
  // Private and deleted videos stay in playlists with these titles and no real picture.
  if (s.title === "Private video" || s.title === "Deleted video") return null;
  const channel = typeof s.videoOwnerChannelTitle === "string" ? s.videoOwnerChannelTitle : typeof s.channelTitle === "string" ? s.channelTitle : "";
  const at = typeof s.publishedAt === "string" ? Date.parse(s.publishedAt) || 0 : 0;
  return { id, title: s.title, channel, thumb, at };
}

export function parseVideoItems(body: unknown): Video[] {
  return itemsOf(body)
    .map(toVideo)
    .filter((v): v is Video & { at: number } => v !== null)
    .map(({ at: _at, ...v }) => v);
}

/** A channel's uploads playlist: its id with "UC" turned to "UU" (saves a channels.list call per refresh). */
export const uploadsOf = (channelId: string): string | null => (/^UC[\w-]{22}$/.test(channelId) ? `UU${channelId.slice(2)}` : null);

/**
 * The newest uploads across the viewer's subscriptions: the `channels` most relevant subscriptions, `perChannel`
 * videos each, newest first. About `channels + 1` quota units.
 */
export async function subscriptionUploads(get: Get, { channels = 25, perChannel = 3, count = 20 } = {}): Promise<Video[]> {
  const subs = itemsOf(await get(`/subscriptions?part=snippet&mine=true&order=relevance&maxResults=${Math.min(50, channels)}`));
  const lists = subs
    .map((s) => s.snippet?.resourceId?.channelId)
    .filter((c): c is string => typeof c === "string")
    .map(uploadsOf)
    .filter((p): p is string => p !== null)
    .slice(0, channels);
  const pulls = await Promise.all(
    lists.map((id) =>
      get(`/playlistItems?part=snippet&maxResults=${perChannel}&playlistId=${encodeURIComponent(id)}`).then(
        (b) => itemsOf(b).map(toVideo),
        () => [],
      ),
    ),
  );
  return pulls
    .flat()
    .filter((v): v is Video & { at: number } => v !== null)
    .sort((a, b) => b.at - a.at)
    .slice(0, count)
    .map(({ at: _at, ...v }) => v);
}

export async function likedVideos(get: Get, count = 20): Promise<Video[]> {
  return parseVideoItems(await get(`/videos?part=snippet&myRating=like&maxResults=${count}`));
}

/** The official feed: Subscriptions, then Liked. A row that fails is left out; both failing throws. */
export async function officialFeed(get: Get): Promise<Feed> {
  const [subs, liked] = await Promise.allSettled([subscriptionUploads(get), likedVideos(get)]);
  if (subs.status === "rejected" && liked.status === "rejected") throw subs.reason;
  return feedOf([
    { label: "From your subscriptions", videos: subs.status === "fulfilled" ? subs.value : [] },
    { label: "Liked", videos: liked.status === "fulfilled" ? liked.value : [] },
  ]);
}
