// What a phone and a TV say to each other through the relay (docs/phone.md), and how each side reads it. Everything that
// arrives is checked here before it is used: the TV acts on it.

export type Kind = "movie" | "series" | "anime";

/** A TV's id and the keys are random letters and digits: 32 of 32 is 160 bits. */
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
export const randomKey = (length = 32, random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string =>
  Array.from(random(length), (b) => ALPHABET[b % ALPHABET.length]).join("");
export const isKey = (v: unknown): v is string => typeof v === "string" && /^[a-z2-9]{32}$/.test(v);

/** The page the TV's QR code opens. What follows # never leaves the phone's browser. */
export const pairUrl = (app: string, tv: string, code: string) => `${app}/#/pair/${tv}.${code}`;
export function readPair(text: string): { tv: string; code: string } | null {
  const m = /(?:^|#\/pair\/)([a-z2-9]{32})\.([a-z2-9]{32})$/.exec(text.trim());
  return m && { tv: m[1], code: m[2] };
}

/** The code to type where scanning is no use (an app on an iPhone's home screen shares nothing with its camera's browser). */
export const SHORT = 8;
export const showShort = (s: string) => `${s.slice(0, 4)}-${s.slice(4)}`.toUpperCase();
/** What was typed, as the relay has it; null when it cannot be a code. */
export function readShort(typed: string): string | null {
  // There is no 1 and no L in a code: what looks like one is an I.
  const s = typed.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/[1l]/g, "i");
  return s.length === SHORT && [...s].every((c) => ALPHABET.includes(c)) ? s : null;
}

/** Which profile watches, without naming it: both ends make the same from the profile they have. */
export function ownerMark(owner: string | null): string {
  let h = 0x811c9dc5;
  for (const c of owner ?? "") h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return owner ? h.toString(36) : "";
}

// --- The TV tells ---------------------------------------------------------------------------------------------------

export interface Choice {
  id: string;
  label: string;
  on: boolean;
}

/** What plays, as the phone's controls need it. */
export interface Playing {
  title: string;
  /** The episode, or the channel of a video. */
  sub?: string;
  art?: string;
  /** Seconds, as it was sent: while it plays the phone counts on from there by itself. */
  pos: number;
  dur: number;
  playing: boolean;
  waiting?: boolean;
  /** No source of it plays there. */
  failed?: boolean;
  /** The next episode's name, when there is one to go to. */
  next?: string;
  audio?: Choice[];
  subs?: Choice[];
  /** Watched together: the room decides, and may refuse. */
  together?: boolean;
}

/** A text field open on the TV. */
export interface Field {
  id: number;
  label: string;
  text: string;
}

export type Service = "nuvio" | "youtube" | "simkl";
/** A sign-in under way on the TV that the phone finishes. */
export type Linking =
  | { service: Service; phase: "asking" }
  /** `code` is typed (or, for Nuvio, approved by the phone itself); `url` is the page that takes it. */
  | { service: Service; phase: "waiting"; code: string; url: string }
  | { service: Service; phase: "done" }
  | { service: Service; phase: "failed"; why: string };

/** Somebody who can watch on the TV. `id` is `ownerMark` of the profile; a PIN is typed on the TV. */
export interface Person {
  id: string;
  name: string;
  color?: string;
  img?: string;
  /** Nuvio's own picture, by its number in its catalog. */
  avatar?: string;
  locked: boolean;
  on: boolean;
}

/** A video as the TV's YouTube has it. */
export interface VideoInfo {
  id: string;
  title: string;
  /** The channel. */
  by: string;
  sec?: number;
  live?: boolean;
  /** As YouTube words it. */
  when?: string;
  /** Watched so far, 0 to 1. */
  part?: number;
  later?: boolean;
}
export interface VideoRow {
  /** "going", "new", "later", "history", "found", or something else with a label of its own. */
  key: string;
  label: string;
  videos: VideoInfo[];
}

/** What a TV understands beyond the first version of this: an older one says nothing, and the phone leaves it out. */
export type Can = "keys" | "people" | "youtube";

export interface TvState {
  /** Who is watching; null for nobody. `mark` is `ownerMark` of the profile. */
  who: { name: string; color?: string; img?: string; kids: boolean; mark: string } | null;
  field: Field | null;
  playing: Playing | null;
  linking: Linking | null;
  /** What the TV can be linked to from here, and whether it is. */
  services: Partial<Record<Service, boolean>>;
  can: Can[];
  /** Everyone signed in on the TV; empty where nobody may be picked from a phone. */
  people: Person[];
}

export type TvMessage = { say: "state"; state: TvState } | { say: "done"; n: number; ok: boolean; why?: string; rows?: VideoRow[] };

// --- The phone asks -------------------------------------------------------------------------------------------------

export interface TitleRef {
  type: Kind;
  id: string;
  name: string;
  year?: string;
  poster?: string;
  background?: string;
}

export type PlayerAct = { act: "toggle" | "next" | "stop" } | { act: "seek"; to: number } | { act: "audio" | "subs"; id: string };

/** The remote's keys. `hold`: pressed long, as for a menu. */
export const KEYS = ["up", "down", "left", "right", "ok", "back", "home"] as const;
export type RemoteKey = (typeof KEYS)[number];

export type PhoneMessage =
  /** The whole text each time; `rev` grows, so one that arrives late is left out. */
  | { do: "type"; field: number; text: string; rev: number }
  | { do: "enter"; field: number }
  | { do: "search"; text: string }
  | { do: "open"; title: TitleRef; play: boolean; episode?: { season: number; episode: number } }
  | ({ do: "player" } & PlayerAct)
  | { do: "link"; service: Service }
  | { do: "unlink" }
  | { do: "key"; key: RemoteKey; hold?: true }
  | { do: "profile"; id: string }
  /** The rows of the TV's YouTube, or what a search there finds. The answer has them. */
  | { do: "videos"; text?: string }
  | { do: "video"; id: string; act: "play" | "later" | "notLater" }
  /** The phone changed the profile's lists or marks on Nuvio: a TV with the same profile reads them again. */
  | { do: "changed"; mark: string; watched?: { type: Kind; id: string; on: boolean; /** The film or the show itself, not some episodes of it. */ whole?: boolean; episodes?: { season: number; episode: number }[] } };
export type Asked = PhoneMessage & { n: number };

/** Longest text typed: a sign-in token or an address fits. */
export const TEXT_MAX = 2000;
const EPISODES_MAX = 400;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const whole = (v: unknown, max = 100_000): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length <= max ? v.replace(/[\u0000-\u001f\u007f]/g, " ") : null);
const https = (v: unknown): string | undefined => (typeof v === "string" && v.length <= 600 && /^https:\/\/\S+$/.test(v) ? v : undefined);
export const isTitleId = (v: unknown): v is string => typeof v === "string" && /^(tt\d{5,12}|kitsu:\d{1,9})$/.test(v);
const isKind = (v: unknown): v is Kind => v === "movie" || v === "series" || v === "anime";
const isService = (v: unknown): v is Service => v === "nuvio" || v === "youtube" || v === "simkl";
export const isVideoId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{11}$/.test(v);
const episodeOf = (v: unknown) => (isObj(v) && whole(v.season) && whole(v.episode) ? { season: v.season, episode: v.episode } : null);

/** What a phone asked, or null when it is not something a phone may ask. Built anew from the parts that were checked. */
export function readAsked(raw: unknown): Asked | null {
  if (!isObj(raw) || !whole(raw.n, Number.MAX_SAFE_INTEGER)) return null;
  const m = readMessage(raw);
  return m && { ...m, n: raw.n };
}

function readMessage(m: Obj): PhoneMessage | null {
  switch (m.do) {
    case "type": {
      const t = text(m.text, TEXT_MAX);
      return t !== null && whole(m.field, Number.MAX_SAFE_INTEGER) && whole(m.rev, Number.MAX_SAFE_INTEGER) ? { do: "type", field: m.field, text: t, rev: m.rev } : null;
    }
    case "enter":
      return whole(m.field, Number.MAX_SAFE_INTEGER) ? { do: "enter", field: m.field } : null;
    case "search": {
      const t = text(m.text, 120);
      return t === null ? null : { do: "search", text: t };
    }
    case "open": {
      const t = m.title;
      if (!isObj(t) || !isKind(t.type) || !isTitleId(t.id) || typeof m.play !== "boolean") return null;
      const episode = m.episode === undefined ? undefined : episodeOf(m.episode);
      if (episode === null) return null;
      const [poster, background] = [https(t.poster), https(t.background)];
      return {
        do: "open",
        play: m.play,
        title: { type: t.type, id: t.id, name: text(t.name, 200) ?? "", ...(text(t.year, 20) && { year: text(t.year, 20)! }), ...(poster && { poster }), ...(background && { background }) },
        ...(episode && { episode }),
      };
    }
    case "player":
      if (m.act === "toggle" || m.act === "next" || m.act === "stop") return { do: "player", act: m.act };
      if (m.act === "seek") return typeof m.to === "number" && m.to >= 0 && m.to < 1e6 ? { do: "player", act: "seek", to: m.to } : null;
      if (m.act === "audio" || m.act === "subs") {
        const id = text(m.id, 80);
        return id === null ? null : { do: "player", act: m.act, id };
      }
      return null;
    case "link":
      return isService(m.service) ? { do: "link", service: m.service } : null;
    case "unlink":
      return { do: "unlink" };
    case "key": {
      const key = KEYS.find((k) => k === m.key);
      return key ? { do: "key", key, ...(m.hold === true && { hold: true as const }) } : null;
    }
    case "profile":
      return typeof m.id === "string" && /^[a-z0-9]{1,8}$/.test(m.id) ? { do: "profile", id: m.id } : null;
    case "videos": {
      if (m.text === undefined) return { do: "videos" };
      const t = text(m.text, 120)?.trim();
      return t ? { do: "videos", text: t } : null;
    }
    case "video":
      return isVideoId(m.id) && (m.act === "play" || m.act === "later" || m.act === "notLater") ? { do: "video", id: m.id, act: m.act } : null;
    case "changed": {
      const mark = text(m.mark, 20);
      if (!mark) return null;
      if (m.watched === undefined) return { do: "changed", mark };
      const w = m.watched;
      if (!isObj(w) || !isKind(w.type) || !isTitleId(w.id) || typeof w.on !== "boolean") return null;
      if (w.episodes !== undefined && (!Array.isArray(w.episodes) || w.episodes.length > EPISODES_MAX)) return null;
      const episodes = (w.episodes as unknown[] | undefined)?.map(episodeOf);
      if (episodes?.some((e) => !e)) return null;
      return { do: "changed", mark, watched: { type: w.type, id: w.id, on: w.on, ...(w.whole === true && { whole: true }), ...(episodes && { episodes: episodes as { season: number; episode: number }[] }) } };
    }
    default:
      return null;
  }
}

const videoOf = (v: unknown): VideoInfo | null => {
  if (!isObj(v) || !isVideoId(v.id)) return null;
  const [title, by, when] = [text(v.title, 200), text(v.by, 100), text(v.when, 60)];
  return title === null ? null : {
    id: v.id, title, by: by ?? "", ...(typeof v.sec === "number" && v.sec > 0 && { sec: v.sec }), ...(v.live === true && { live: true }), ...(when && { when }),
    ...(typeof v.part === "number" && v.part > 0 && { part: Math.min(1, v.part) }), ...(v.later === true && { later: true }),
  };
};
const rowOf = (v: unknown): VideoRow | null => (isObj(v) && Array.isArray(v.videos) ? { key: text(v.key, 40) ?? "", label: text(v.label, 120) ?? "", videos: v.videos.map(videoOf).filter((x): x is VideoInfo => x !== null) } : null);
const personOf = (v: unknown): Person | null => {
  if (!isObj(v) || typeof v.id !== "string" || typeof v.name !== "string") return null;
  const [img, avatar, color] = [https(v.img), text(v.avatar, 80), text(v.color, 30)];
  return { id: v.id, name: v.name, ...(color && { color }), ...(img && { img }), ...(avatar && { avatar }), locked: v.locked === true, on: v.on === true };
};
const listOf = <T>(v: unknown, read: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.map(read).filter((x): x is T => x !== null) : []);
const canOf = (v: unknown): Can | null => (v === "keys" || v === "people" || v === "youtube" ? v : null);

/** Rows cut to what one message holds: from the longest rows first, and never below three videos before a row goes. */
export function fitRows(rows: readonly VideoRow[], max = MESSAGE_MAX - 1500): VideoRow[] {
  let out = rows.map((r) => ({ ...r, videos: [...r.videos] }));
  while (out.length && JSON.stringify(out).length > max) {
    const long = out.reduce((a, b) => (b.videos.length > a.videos.length ? b : a));
    if (long.videos.length > 3) long.videos.pop();
    else out = out.slice(0, -1);
  }
  return out;
}

/** What the TV said. It is drawn, never run: only its shape matters here. */
export function readTold(raw: unknown): TvMessage | null {
  if (!isObj(raw)) return null;
  if (raw.say === "done") return whole(raw.n, Number.MAX_SAFE_INTEGER) ? { say: "done", n: raw.n, ok: raw.ok === true, ...(typeof raw.why === "string" && { why: raw.why }), ...(Array.isArray(raw.rows) && { rows: listOf(raw.rows, rowOf) }) } : null;
  if (raw.say !== "state" || !isObj(raw.state)) return null;
  const s = raw.state as Partial<TvState>;
  return { say: "state", state: { who: s.who ?? null, field: s.field ?? null, playing: s.playing ?? null, linking: s.linking ?? null, services: isObj(s.services) ? s.services : {}, can: listOf(s.can, canOf), people: listOf(s.people, personOf) } };
}

// --- The relay itself -----------------------------------------------------------------------------------------------

/** The first thing a socket sends. The key is here, and never in an address, which logs keep. */
export type Hello = { hello: "tv"; key: string; name: string } | { hello: "phone"; phone: string; key: string };

export interface PhoneInfo {
  id: string;
  name: string;
  /** When it was paired, epoch ms. */
  at: number;
  here: boolean;
}

/** From a TV to the relay, once it said hello. */
export type FromTv = { offer: true } | { drop: string } | { to?: string; m: TvMessage };
/** From the relay to a TV. */
export type ToTv = { phones: PhoneInfo[] } | { offer: string; short: string; until: number } | { from: string; m: unknown };
/** From a phone to the relay, once it said hello: what it asks of the TV. */
export type FromPhone = { m: Asked };
/** From the relay to a phone. */
export type ToPhone = { tv: { name: string; here: boolean } } | { m: unknown };

/** Why the relay closed a socket: the other end reads the code. */
export const CLOSE = {
  /** Said nothing the relay understands. */
  bad: 4000,
  /** Not known here: the phone was removed on the TV. Do not come back with this key. */
  unknown: 4001,
  /** The same TV or phone connected again elsewhere. */
  replaced: 4002,
  /** Too much at once. */
  busy: 4003,
} as const;

/** Longest message, in characters. */
export const MESSAGE_MAX = 16_000;
/** How long a code on the TV can be used to pair. */
export const OFFER_MS = 10 * 60_000;
export const PHONES_MAX = 12;
/** Sent now and then to keep the socket open; the relay answers "pong" without waking up. */
export const PING_MS = 45_000;
