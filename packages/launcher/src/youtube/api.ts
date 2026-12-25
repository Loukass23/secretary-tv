// What the YouTube screens ask the network for, in the viewer's language. The design workbench hands them a made-up one.
import { currentLang } from "@secretary/tv-kit";
import { accountChannels, type Ask, type Channel, channelFace, channelPage, type ChannelPage, createSponsors, discoverTvProfile, endSignIn, moreOfChannel, type Page, recentVideos, relatedVideos, searchChannels, searchVideos, type Segment, startDevice, type Video, waitForDevice } from "@secretary/youtube";
import { youtubeAuth } from "../youtube-account.tsx";
import { regionOf } from "../youtube.ts";
import { best, wordsFor } from "./ideas.ts";

export type { Channel, Video };

/** The channels of a Google account, on their way: `code` is for the viewer's phone, when this TV has no sign-in to read them with. */
export interface AccountRead {
  code?: { url: string; userCode: string };
  /** Null when the code ran out or was refused. */
  channels: Promise<Channel[] | null>;
}

export interface YoutubeApi {
  videos(q: string, signal: AbortSignal): Promise<Video[]>;
  channels(q: string, signal: AbortSignal): Promise<Channel[]>;
  channel(id: string): Promise<ChannelPage>;
  /** A channel's picture; "" when it has none. */
  face(id: string): Promise<string>;
  /** Channels for a subject of ideas.ts, the best followed first. */
  ideas(subject: string): Promise<Channel[]>;
  /** Its videos of the last month. */
  ideaVideos(subject: string): Promise<Video[]>;
  more(c: Channel, token: string): Promise<Page<Video>>;
  /** Reads them once: a sign-in made for it is not kept, and ends with it. */
  account(signal: AbortSignal): Promise<AccountRead>;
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
    face: async (id) => (await channelFace(id, how()))?.avatar ?? "",
    ideas: async (subject) => best((await searchChannels(wordsFor(subject, currentLang()), how())).items),
    ideaVideos: (subject) => recentVideos(wordsFor(subject, currentLang()), how()),
    more: (c, token) => moreOfChannel(c, token, how()),
    async account(signal) {
      const { hl, gl } = how();
      const token = youtubeAuth().signedIn() === "tv" ? await youtubeAuth().token() : null;
      if (token) return { channels: accountChannels(token, { hl, gl }) };
      const p = await discoverTvProfile();
      if (!p) throw new Error("YouTube's TV sign-in could not be read");
      const code = await startDevice(p);
      const read = async () => {
        const t = await waitForDevice(p, code, { signal });
        if (!t) return null;
        try {
          return await accountChannels(t.access, { hl, gl });
        } finally {
          void endSignIn(t);
        }
      };
      return { code, channels: read() };
    },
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
