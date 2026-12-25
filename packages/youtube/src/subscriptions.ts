// The channels a profile follows (docs/youtube.md, "Subscriptions"): reading a list exported elsewhere, and putting
// together what the family manager chose with what the viewer changed on their TVs. Nothing here asks the network.
import { isChannelId, isVideoId, type Video } from "./feed.ts";
import { readLink } from "./public.ts";

export interface Subscription {
  id: string;
  name: string;
}

/** More than anyone follows: a guard against the wrong file. */
export const MAX_SUBSCRIPTIONS = 1000;
export const cleanName = (s: unknown): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, 100) : "");

export interface Imported {
  channels: Subscription[];
  /** Lines that name a channel only YouTube can find: an @name, an old kind of address. */
  ask: string[];
  /** Lines that are no channel. */
  unread: number;
}

/** One line of CSV, quotes and all. */
function cells(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) out.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : (m[2] ?? ""));
  return out;
}

const idIn = (s: unknown): string | null => {
  const l = typeof s === "string" ? readLink(s) : null;
  return l && "channelId" in l ? l.channelId : null;
};

/** The entries of a JSON export: NewPipe's and LibreTube's (`url`), FreeTube's (`id`). */
function fromJson(raw: unknown): { id: string | null; name: string; ask?: string }[] | null {
  const list = (raw as { subscriptions?: unknown } | null)?.subscriptions;
  if (!Array.isArray(list)) return null;
  return list.flatMap((x) => {
    const s = (x ?? {}) as Record<string, unknown>;
    // NewPipe keeps other services in the same list; YouTube is 0.
    if (typeof s.service_id === "number" && s.service_id !== 0) return [];
    const link = typeof s.url === "string" ? readLink(s.url) : null;
    return [{ id: idIn(s.id) ?? idIn(s.url), name: cleanName(s.name), ...(link && "ask" in link && { ask: link.ask }) }];
  });
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Reads a list of channels: Google Takeout's subscriptions.csv in any language, a NewPipe, LibreTube or FreeTube export, an
 * OPML file, or one link, id or @name to a line.
 */
export function readSubscriptions(text: string): Imported {
  const found = new Map<string, string>();
  const ask = new Set<string>();
  let unread = 0;
  const take = (id: string | null, name: string, link?: string) => {
    if (id) {
      if (found.size < MAX_SUBSCRIPTIONS && !found.get(id)) found.set(id, name);
    } else if (link) ask.add(link);
    else unread++;
  };
  const body = text.replace(/^\uFEFF/, "").trim();
  // FreeTube writes one JSON object to a line.
  const json = fromJson(parse(body)) ?? (body.startsWith("{") ? body.split(/\r?\n/).flatMap((l) => fromJson(parse(l)) ?? []) : null);
  if (json) for (const x of json) take(x.id, x.name, x.ask);
  else if (/<opml[\s>]/i.test(body)) {
    for (const [o] of body.matchAll(/<outline\b[^>]*>/gi)) {
      const id = /channel_id=(UC[\w-]{22})/.exec(o)?.[1];
      if (id) take(id, cleanName(/\b(?:title|text)="([^"]*)"/.exec(o)?.[1]?.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&(?:#39|apos);/g, "'").replace(/&amp;/g, "&")));
    }
  } else {
    const lines = body.split(/\r?\n/).filter((l) => l.trim());
    lines.forEach((line, i) => {
      const row = cells(line);
      const id = row.map(idIn).find(Boolean) ?? null;
      if (id) return take(id, cleanName(row.slice(1).filter((c) => c.trim() && !idIn(c)).at(-1)));
      const link = readLink(line);
      // A CSV's first line names its columns, in the language of the Google account.
      if (!link && i === 0 && row.length > 1) return;
      take(null, "", link && "ask" in link ? link.ask : undefined);
    });
  }
  return { channels: [...found].map(([id, name]) => ({ id, name: name || id })), ask: [...ask].slice(0, MAX_SUBSCRIPTIONS), unread };
}

/** The manager's list as stored, read leniently. */
export function cleanSubscriptions(raw: unknown): Subscription[] {
  const seen = new Map<string, string>();
  if (Array.isArray(raw)) for (const x of raw) if (isChannelId(x?.id) && !seen.has(x.id)) seen.set(x.id, cleanName(x.name) || x.id);
  return [...seen].slice(0, MAX_SUBSCRIPTIONS).map(([id, name]) => ({ id, name }));
}

/** Something the viewer did on a TV, and when: taking away is kept too, or another TV would bring it back. */
export interface Mark {
  on: boolean;
  at: number;
}
export interface FollowMark extends Mark {
  name: string;
}
export interface LaterMark extends Mark {
  video?: Pick<Video, "id" | "title" | "channel" | "channelId" | "seconds">;
}
/** What a profile's TVs keep on Nuvio. */
export interface TvYoutube {
  follows: ReadonlyMap<string, FollowMark>;
  later: ReadonlyMap<string, LaterMark>;
}
export const NO_TV_YOUTUBE: TvYoutube = { follows: new Map(), later: new Map() };

const DAY = 86_400_000;
/** A mark that takes away is forgotten after this long: every TV has seen it by then. */
export const FORGET_MS = 180 * DAY;
export const MAX_LATER = 200;

export const entries = (raw: unknown): [string, Record<string, unknown>][] => (raw && typeof raw === "object" && !Array.isArray(raw) ? Object.entries(raw).filter((e) => e[1] && typeof e[1] === "object") : []);
export const markOf = (m: Record<string, unknown>): Mark | null => (typeof m.on === "boolean" && typeof m.at === "number" && Number.isFinite(m.at) ? { on: m.on, at: m.at } : null);

/** What is stored, read leniently: what is not understood is left out. */
export function readTvYoutube(raw: unknown): TvYoutube {
  const o = (raw ?? {}) as { follows?: unknown; later?: unknown };
  const follows = entries(o.follows).flatMap(([id, m]): [string, FollowMark][] => {
    const mark = markOf(m);
    return mark && isChannelId(id) ? [[id, { ...mark, name: cleanName(m.name) || id }]] : [];
  });
  const later = entries(o.later).flatMap(([id, m]): [string, LaterMark][] => {
    const mark = markOf(m);
    if (!mark || !isVideoId(id)) return [];
    if (!mark.on) return [[id, mark]];
    const v = (m.video ?? {}) as Record<string, unknown>;
    const title = typeof v.title === "string" ? v.title.slice(0, 200) : "";
    if (!title) return [];
    return [[id, { ...mark, video: { id, title, channel: cleanName(v.channel), ...(isChannelId(v.channelId) && { channelId: v.channelId }), ...(typeof v.seconds === "number" && { seconds: v.seconds }) } }]];
  });
  return { follows: new Map(follows), later: new Map(later) };
}

/** For storage; null when there is nothing to say. */
export const writeTvYoutube = (t: TvYoutube): Record<string, unknown> | null => (t.follows.size || t.later.size ? { v: 1, follows: Object.fromEntries(t.follows), later: Object.fromEntries(t.later) } : null);

/** Two TVs' marks of one kind, each thing as it was last left. */
export function mergeMarks<M extends Mark>(a: ReadonlyMap<string, M>, b: ReadonlyMap<string, M>, now: number): [string, M][] {
  const out = new Map<string, M>();
  for (const [id, m] of [...a, ...b]) {
    // A TV whose clock is ahead must not win for ever.
    const mine = m.at > now ? { ...m, at: now } : m;
    const had = out.get(id);
    // The same moment on two TVs: both have to come to the same end, whoever asks.
    if (!had || mine.at > had.at || (mine.at === had.at && (had.on !== mine.on ? had.on : JSON.stringify(mine) < JSON.stringify(had)))) out.set(id, mine);
  }
  return [...out].filter(([, m]) => m.on || now - m.at < FORGET_MS).sort((x, y) => y[1].at - x[1].at || (x[0] < y[0] ? -1 : 1));
}

/** Two TVs' marks as one, each thing as it was last left. The same whichever comes first. */
export function mergeTvYoutube(a: TvYoutube, b: TvYoutube, now: number = Date.now()): TvYoutube {
  let kept = 0;
  return {
    follows: new Map(mergeMarks(a.follows, b.follows, now)),
    // The oldest go when the list is full; what was taken off does not count.
    later: new Map(mergeMarks(a.later, b.later, now).filter(([, m]) => !m.on || ++kept <= MAX_LATER)),
  };
}

/** The channels of a profile: as the viewer left them on a TV, else as the manager has them. */
export function followed(managed: readonly Subscription[], tv: TvYoutube): Subscription[] {
  const known = new Set(managed.map((c) => c.id));
  const added = [...tv.follows].filter(([id, m]) => m.on && !known.has(id)).map(([id, m]) => ({ id, name: m.name }));
  return [...managed.filter((c) => tv.follows.get(c.id)?.on !== false), ...added];
}

export const isFollowed = (id: string, managed: readonly Subscription[], tv: TvYoutube): boolean => tv.follows.get(id)?.on ?? managed.some((c) => c.id === id);

export const follow = (tv: TvYoutube, c: Subscription, on: boolean, now: number = Date.now()): TvYoutube => ({ ...tv, follows: new Map(tv.follows).set(c.id, { on, at: now, name: c.name }) });

export const watchLater = (tv: TvYoutube, v: Video, on: boolean, now: number = Date.now()): TvYoutube => ({
  ...tv,
  later: new Map(tv.later).set(v.id, on ? { on, at: now, video: { id: v.id, title: v.title, channel: v.channel, ...(v.channelId && { channelId: v.channelId }), ...(v.seconds && { seconds: v.seconds }) } } : { on, at: now }),
});

/** Watch later, the last added first. */
export const laterVideos = (tv: TvYoutube): Video[] =>
  [...tv.later.values()].filter((m) => m.on && m.video).sort((a, b) => b.at - a.at).map((m) => ({ ...m.video!, thumb: `https://i.ytimg.com/vi/${m.video!.id}/mqdefault.jpg` }));
