// What a profile keeps of YouTube on this TV (docs/youtube.md): the channels it follows with their groups, Watch later, and
// the videos watched with the place they stopped at. The channels and Watch later also go to Nuvio, in the two entries the
// TVs write; the history stays on the TV. Pure apart from the store and the client it is handed, so it is unit tested.
import { type NuvioClient, pullSettings, pushSettings, TV_MEDIA_SETTINGS, TV_YOUTUBE_SETTINGS, YOUTUBE_SETTINGS } from "@secretary/nuvio";
import {
  cleanSubscriptions, follow, followed, isFollowed, isVideoId, laterVideos, mergeTvMedia, mergeTvYoutube, NO_TV_MEDIA, NO_TV_YOUTUBE, noteChannel, readTvMedia, readTvYoutube, type Subscription, type TvMedia, type TvYoutube, type Video,
  watchLater, writeTvMedia, writeTvYoutube,
} from "@secretary/youtube";

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const MANAGED = "nest.youtube.managed";
const TV = "nest.youtube.tv";
const MEDIA = "nest.youtube.media";
const FACES = "nest.youtube.faces";
const HISTORY = "nest.youtube.history";
const PREFS = "nest.youtube.prefs";
export const MAX_HISTORY = 200;
const MAX_FACES = 1000;

export interface Prefs {
  /** Jump over what the viewers of SponsorBlock marked. */
  skip: boolean;
  speed: number;
  /** The language of the subtitles, "" for none. */
  subtitles: "" | "fr" | "en";
  /** The order of the channels. */
  sort: Sort;
}
/** The newest video first, by name, or the most watched here first. */
export const SORTS = ["new", "name", "most"] as const;
export type Sort = (typeof SORTS)[number];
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
  /** Many at once, with the pictures of those that have one. */
  followAll(list: readonly (Subscription & { avatar?: string })[]): void;
  /** The channels whose videos are among the new ones: not the quiet ones. */
  loud(): Subscription[];
  /** The group and the quiet of each channel that has any. */
  notes(): ReadonlyMap<string, { group: string; quiet: boolean }>;
  /** "" takes it out of its group. */
  setGroup(id: string, group: string): void;
  setQuiet(id: string, on: boolean): void;
  /** The pictures of the channels seen so far, by id. */
  faces(): ReadonlyMap<string, string>;
  setFace(id: string, url: string): void;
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
  /** The last reading, for as long as what is stored is the same: hundreds of channels are 80 KB to go through. */
  const once = <T>(key: string, make: (raw: unknown) => T): (() => T) => {
    let last: { raw: string | null; value: T } | null = null;
    return () => {
      const raw = store.getItem(key);
      if (!last || last.raw !== raw) last = { raw, value: make(read(key)) };
      return last.value;
    };
  };
  const managed = once(MANAGED, cleanSubscriptions);
  const tv = once(TV, readTvYoutube);
  const keep = (t: TvYoutube) => store.setItem(TV, JSON.stringify(writeTvYoutube(t)));
  const media = once(MEDIA, readTvMedia);
  const keepMedia = (t: TvMedia) => store.setItem(MEDIA, JSON.stringify(writeTvMedia(t)));
  const note = (id: string, change: { group?: string; quiet?: boolean }) => {
    keepMedia(mergeTvMedia(noteChannel(media(), id, change, now()), NO_TV_MEDIA, now()));
    tell("tv");
  };
  const faces = (): [string, string][] => {
    const raw = read(FACES);
    return Array.isArray(raw) ? raw.filter((f): f is [string, string] => Array.isArray(f) && typeof f[0] === "string" && typeof f[1] === "string") : [];
  };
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
    return { skip: p.skip !== false, speed: SPEEDS.find((s) => s === p.speed) ?? 1, subtitles: SUBTITLES.find((s) => s === p.subtitles) ?? "", sort: SORTS.find((s) => s === p.sort) ?? "new" };
  };
  let turn: Promise<void> = Promise.resolve();

  async function syncOnce(client: NuvioClient, profile: number): Promise<void> {
    const [list, theirs, notes] = await Promise.all([YOUTUBE_SETTINGS, TV_YOUTUBE_SETTINGS, TV_MEDIA_SETTINGS].map((name) => pullSettings(client, profile, name)));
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
    if (notes !== undefined) {
      const said = (t: TvMedia) => JSON.stringify(writeTvMedia(t));
      const had = readTvMedia(notes);
      const all = mergeTvMedia(media(), had, now());
      keepMedia(all);
      if (said(all) !== said(mergeTvMedia(had, NO_TV_MEDIA, now()))) await pushSettings(client, profile, TV_MEDIA_SETTINGS, writeTvMedia(all, notes));
    }
    tell("here");
  }

  return {
    channels: () => followed(managed(), tv()),
    follows: (id) => isFollowed(id, managed(), tv()),
    follow: (c, on) => change(follow(tv(), c, on, now())),
    followAll(list) {
      const known = new Set(list.map((c) => c.id));
      const pictures = list.flatMap((c): [string, string][] => (c.avatar ? [[c.id, c.avatar]] : []));
      if (pictures.length) store.setItem(FACES, JSON.stringify([...faces().filter((f) => !known.has(f[0])), ...pictures].slice(0, MAX_FACES)));
      change(list.reduce((t, c) => follow(t, { id: c.id, name: c.name }, true, now()), tv()));
    },
    loud() {
      const { channels } = media();
      return followed(managed(), tv()).filter((c) => !channels.get(c.id)?.quiet);
    },
    notes: () => new Map([...media().channels].filter(([, n]) => n.on)),
    setGroup: (id, group) => note(id, { group }),
    setQuiet: (id, quiet) => note(id, { quiet }),
    faces: () => new Map(faces()),
    setFace(id, url) {
      if (faces().some((f) => f[0] === id && f[1] === url)) return;
      store.setItem(FACES, JSON.stringify([[id, url], ...faces().filter((f) => f[0] !== id)].slice(0, MAX_FACES)));
      tell("here");
    },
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
