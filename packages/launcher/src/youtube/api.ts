// What the YouTube screens ask the network for, in the viewer's language. The design workbench hands them a made-up one.
import { currentLang } from "@secretary/tv-kit";
import { type Ask, type Channel, channelPage, type ChannelPage, createSponsors, moreOfChannel, type Page, relatedVideos, searchChannels, searchVideos, type Segment, type Video } from "@secretary/youtube";
import { regionOf } from "../youtube.ts";

export type { Channel, Video };

export interface YoutubeApi {
  videos(q: string, signal: AbortSignal): Promise<Video[]>;
  channels(q: string, signal: AbortSignal): Promise<Channel[]>;
  channel(id: string): Promise<ChannelPage>;
  more(c: Channel, token: string): Promise<Page<Video>>;
  /** Kept for an hour: the home and the player ask for the same ones. */
  related(id: string): Promise<Video[]>;
  segments(id: string, durSec: number): Promise<Segment[]>;
}

const KEEP_MS = 60 * 60_000;

export function networkApi(): YoutubeApi {
  const sponsors = createSponsors();
  const kept = new Map<string, { at: number; videos: Video[] }>();
  const how = (signal?: AbortSignal): Ask => ({ hl: currentLang(), gl: regionOf(typeof navigator === "undefined" ? undefined : navigator.language), signal });
  return {
    videos: async (q, signal) => (await searchVideos(q, how(signal))).items,
    channels: async (q, signal) => (await searchChannels(q, how(signal))).items,
    channel: (id) => channelPage(id, how()),
    more: (c, token) => moreOfChannel(c, token, how()),
    async related(id) {
      const key = `${currentLang()} ${id}`;
      const have = kept.get(key);
      if (have && Date.now() - have.at < KEEP_MS) return have.videos;
      const videos = (await relatedVideos(id, how())).items;
      if (kept.size >= 20) kept.delete(kept.keys().next().value!);
      kept.set(key, { at: Date.now(), videos });
      return videos;
    },
    segments: (id, dur) => sponsors.find(id, dur),
  };
}
