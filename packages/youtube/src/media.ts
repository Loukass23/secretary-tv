// What a profile's TVs keep about the channels it follows, beside following them (docs/youtube.md, "Channels"): the group
// a channel is in, and whether it is quiet. In a Nuvio entry of its own, so that an older Secretary, which writes the
// other entry whole, does not take it away. Nothing here asks the network.
import { isChannelId } from "./feed.ts";
import { cleanName, entries, type Mark, markOf, mergeMarks } from "./subscriptions.ts";

/** `on` while there is something to say. */
export interface ChannelNote extends Mark {
  /** "" for none. */
  group: string;
  /** Followed, with its videos left out of the new ones. */
  quiet: boolean;
}
export interface TvMedia {
  channels: ReadonlyMap<string, ChannelNote>;
}
export const NO_TV_MEDIA: TvMedia = { channels: new Map() };
export const MAX_GROUP_NAME = 30;

export const cleanGroup = (s: unknown): string => cleanName(s).slice(0, MAX_GROUP_NAME).trim();

/** What is stored, read leniently: what is not understood is left out. */
export function readTvMedia(raw: unknown): TvMedia {
  const channels = entries((raw as { channels?: unknown } | null | undefined)?.channels).flatMap(([id, m]): [string, ChannelNote][] => {
    const mark = markOf({ ...m, on: true });
    const group = cleanGroup(m.group);
    const quiet = m.quiet === true;
    return mark && isChannelId(id) ? [[id, { on: group !== "" || quiet, at: mark.at, group, quiet }]] : [];
  });
  return { channels: new Map(channels) };
}

/** For storage, with whatever else the entry holds: a newer Secretary keeps more in it. Null when there is nothing. */
export function writeTvMedia(t: TvMedia, was?: Readonly<Record<string, unknown>> | null): Record<string, unknown> | null {
  const channels = Object.fromEntries([...t.channels].map(([id, n]) => [id, { at: n.at, ...(n.group && { group: n.group }), ...(n.quiet && { quiet: true }) }]));
  return t.channels.size || (was && Object.keys(was).length) ? { v: 1, ...was, channels } : null;
}

export const mergeTvMedia = (a: TvMedia, b: TvMedia, now: number = Date.now()): TvMedia => ({ channels: new Map(mergeMarks(a.channels, b.channels, now)) });

export function noteChannel(t: TvMedia, id: string, change: { group?: string; quiet?: boolean }, now: number = Date.now()): TvMedia {
  const had = t.channels.get(id);
  const group = change.group === undefined ? (had?.group ?? "") : cleanGroup(change.group);
  const quiet = change.quiet ?? had?.quiet ?? false;
  return { channels: new Map(t.channels).set(id, { on: group !== "" || quiet, at: now, group, quiet }) };
}
