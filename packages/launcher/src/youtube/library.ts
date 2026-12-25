// What a profile keeps of YouTube on this TV (docs/youtube.md): the channels it follows, Watch later, and the videos
// watched with the place they stopped at. The channels and Watch later also go to Nuvio, in the entry the TVs write; the
// history stays on the TV. Pure apart from the store and the client it is handed, so it is unit tested.
import { type NuvioClient, pullSettings, pushSettings, TV_YOUTUBE_SETTINGS, YOUTUBE_SETTINGS } from "@secretary/nuvio";
import {
  cleanSubscriptions, follow, followed, isFollowed, isVideoId, laterVideos, mergeTvYoutube, NO_TV_YOUTUBE, readTvYoutube, type Subscription, type TvYoutube, type Video, watchLater, writeTvYoutube,
} from "@secretary/youtube";

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const MANAGED = "nest.youtube.managed";
const TV = "nest.youtube.tv";
const HISTORY = "nest.youtube.history";
const PREFS = "nest.youtube.prefs";
export const MAX_HISTORY = 200;

export interface Prefs {
  /** Jump over what the viewers of SponsorBlock marked. */
  skip: boolean;
  speed: number;
  /** The language of the subtitles, "" for none. */
  subtitles: "" | "fr" | "en";
}
export const SPEEDS = [1, 1.25, 1.5, 1.75, 2] as const;
export const SUBTITLES = ["", "fr", "en"] as const;
/** The one after (or before) `v`, round and round. */
export const nextOf = <T,>(all: readonly T[], v: T, by = 1): T => all[(all.indexOf(v) + by + all.length) % all.length];

export interface Seen {
  video: Video;
  pos: number;
  /** 0 for a live stream. */
  dur: number;
  at: number;
  /** Taken off Continue watching by the viewer, until it is watched again. It keeps its place in the history. */
  off?: true;
}

/** Where to start again; 0 from the beginning, for a video hardly begun or as good as over. */
export const resumeAt = (s: Seen | undefined): number => (s && s.pos >= 15 && s.pos < s.dur * 0.95 && s.dur - s.pos > 10 ? s.pos : 0);

/** On Continue watching: left halfway, and not taken off it. */
export const isGoing = (s: Seen | undefined): boolean => resumeAt(s) > 0 && !s?.off;

/** Watched to its end, or as good as. A live stream has none. */
export const isSeen = (s: Seen | undefined): boolean => !!s && s.dur > 0 && (s.pos >= s.dur * 0.95 || s.dur - s.pos <= 10);

/** `tv`: something Nuvio has to hear of. */
export type Changed = "tv" | "here";

export interface Library {
  channels(): Subscription[];
  follows(id: string): boolean;
  follow(c: Subscription, on: boolean): void;
  later(): Video[];
  isLater(id: string): boolean;
  setLater(v: Video, on: boolean): void;
  /** The last watched first. */
  history(): Seen[];
  watched(v: Video, pos: number, dur: number): void;
  /** Off Continue watching; the history keeps it. */
  leave(id: string): void;
  forget(id: string): void;
  clearHistory(): void;
  prefs(): Prefs;
  setPrefs(p: Partial<Prefs>): void;
  /** Reads both entries and sends what this TV has that Nuvio has not. Rejects when Nuvio does not answer. */
  sync(client: NuvioClient, profile: number): Promise<void>;
  onChange(fn: (what: Changed) => void): () => void;
}

/** `store` is one profile's for good: what comes back from the network after a switch still lands with its owner. */
export function createLibrary(store: Store, now: () => number = Date.now): Library {
  const listeners = new Set<(what: Changed) => void>();
  const tell = (what: Changed) => [...listeners].forEach((l) => l(what));
  const read = (key: string): unknown => {
    try {
      return JSON.parse(store.getItem(key) ?? "null");
    } catch {
      return null;
    }
  };
  const managed = () => cleanSubscriptions(read(MANAGED));
  const tv = () => readTvYoutube(read(TV));
  const keep = (t: TvYoutube) => store.setItem(TV, JSON.stringify(writeTvYoutube(t)));
  const change = (t: TvYoutube) => {
    keep(mergeTvYoutube(t, NO_TV_YOUTUBE, now()));
    tell("tv");
  };
  const history = (): Seen[] => {
    const raw = read(HISTORY);
    return Array.isArray(raw) ? raw.filter((s): s is Seen => isVideoId(s?.video?.id) && typeof s.pos === "number" && typeof s.dur === "number") : [];
  };
  const saveHistory = (list: Seen[]) => {
    store.setItem(HISTORY, JSON.stringify(list.slice(0, MAX_HISTORY)));
    tell("here");
  };
  const prefs = (): Prefs => {
    const p = (read(PREFS) ?? {}) as Partial<Prefs>;
    return { skip: p.skip !== false, speed: SPEEDS.find((s) => s === p.speed) ?? 1, subtitles: SUBTITLES.find((s) => s === p.subtitles) ?? "" };
  };
  let turn: Promise<void> = Promise.resolve();

  async function syncOnce(client: NuvioClient, profile: number): Promise<void> {
    const [list, theirs] = await Promise.all([pullSettings(client, profile, YOUTUBE_SETTINGS), pullSettings(client, profile, TV_YOUTUBE_SETTINGS)]);
    // A server without the store: this TV goes on alone.
    if (list !== undefined) store.setItem(MANAGED, JSON.stringify(cleanSubscriptions(list?.channels)));
    if (theirs !== undefined) {
      const said = (t: TvYoutube) => JSON.stringify(writeTvYoutube(t));
      const had = readTvYoutube(theirs);
      // Read now, not before asking: the viewer may have changed something meanwhile.
      const all = mergeTvYoutube(tv(), had, now());
      keep(all);
      if (said(all) !== said(mergeTvYoutube(had, NO_TV_YOUTUBE, now()))) await pushSettings(client, profile, TV_YOUTUBE_SETTINGS, writeTvYoutube(all));
    }
    tell("here");
  }

  return {
    channels: () => followed(managed(), tv()),
    follows: (id) => isFollowed(id, managed(), tv()),
    follow: (c, on) => change(follow(tv(), c, on, now())),
    later: () => laterVideos(tv()),
    isLater: (id) => tv().later.get(id)?.on === true,
    setLater: (v, on) => change(watchLater(tv(), v, on, now())),
    history,
    watched: (video, pos, dur) => saveHistory([{ video, pos: Math.floor(pos), dur: Math.floor(dur), at: now() }, ...history().filter((s) => s.video.id !== video.id)]),
    leave: (id) => saveHistory(history().map((s) => (s.video.id === id ? { ...s, off: true } : s))),
    forget: (id) => saveHistory(history().filter((s) => s.video.id !== id)),
    clearHistory: () => saveHistory([]),
    prefs,
    setPrefs(p) {
      store.setItem(PREFS, JSON.stringify({ ...prefs(), ...p }));
      tell("here");
    },
    // One at a time: two would each send what the other is bringing.
    sync: (client, profile) => (turn = turn.catch(() => undefined).then(() => syncOnce(client, profile))),
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
