/** A video on the card. */
export interface Video {
  id: string;
  title: string;
  channel: string;
  thumb: string;
  /** What follows is there when the answer says it. */
  channelId?: string;
  seconds?: number;
  live?: boolean;
  /** As YouTube words them, in the language asked for: "748 k vues", "il y a 2 ans". */
  views?: string;
  when?: string;
  /** Epoch ms of the upload, from a channel's feed. */
  at?: number;
}

/** A row of the opened card. */
export interface FeedRow {
  label: string;
  videos: Video[];
}

/** What the card shows: its rows, the first one folded. */
export interface Feed {
  rows: FeedRow[];
}

/** "//i.ytimg.com/…" becomes an https address; anything else not http(s) is dropped. */
export const httpsUrl = (u: unknown): string => {
  if (typeof u !== "string" || !u) return "";
  if (u.startsWith("//")) return `https:${u}`;
  return /^https?:\/\//.test(u) ? u : "";
};

/** Drops repeats of a video (the same one can sit in two shelves of a row). */
export function uniqueVideos(videos: readonly Video[]): Video[] {
  const seen = new Set<string>();
  return videos.filter((v) => (seen.has(v.id) ? false : (seen.add(v.id), true)));
}

/** Rows with no videos are dropped. */
export const feedOf = (rows: FeedRow[]): Feed => ({ rows: rows.filter((r) => r.videos.length > 0) });

export const isVideoId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{11}$/.test(id);
export const isChannelId = (id: unknown): id is string => typeof id === "string" && /^UC[\w-]{22}$/.test(id);
