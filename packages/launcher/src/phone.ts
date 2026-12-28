// The phones paired with this TV (docs/phone.md). A TV without one asks nothing of the network: the line to the relay
// (phone-line.ts, a chunk of its own) opens once a phone was paired, or while a pairing code is on screen, and only while
// Secretary is the app on show.
import { androidInfo, isAndroid, readJson, writeJson } from "@secretary/tv-kit";
import { kidsLocked, kidsMode } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import type { Person, TitleRef, TvState, VideoRow } from "@secretary/phone/src/relay/protocol.ts";
import { useEffect, useState } from "preact/hooks";
import { PHONE_URL } from "./config.ts";

export interface PairedPhone {
  id: string;
  name: string;
  /** Open on Secretary now. */
  here: boolean;
}
export interface PhoneState {
  phones: readonly PairedPhone[];
  /** What pairs a phone while it is on screen: the QR code's address, and the letters to type. */
  code: { url: string; letters: string } | null;
  /** The relay does not answer. */
  down: boolean;
}

/** What the phone asks and tells that only Secretary's own screens can do (app.tsx). `why` as the phone reads it. */
export interface PhoneHost {
  who(): TvState["who"];
  search(text: string): string | null;
  open(title: TitleRef, play: boolean, episode?: { season: number; episode: number }): Promise<string | null>;
  /** Everyone who can watch here, and one of them picked: at once, or once the PIN is typed on the TV ("pin"). */
  people(): Person[];
  pick(id: string): Promise<string | null>;
  /** The Home button. */
  home(): void;
  /** YouTube's rows, or what a search there finds. */
  videos(text?: string): Promise<VideoRow[]>;
  video(id: string, act: "play" | "later" | "notLater"): Promise<string | null>;
  /** Another account signed in, by the phone. */
  signedIn(account: string): void;
  /** The profile's lists or marks changed on Nuvio. */
  changed(): void;
  say(text: string): void;
}

/** For the device, not for a profile: who may type here has nothing to do with who watches. */
const KEPT = "nest.phones";
const NAME = "nest.tvName";
/** How many phones there were when they were last told, so that the TV knows at start whether to listen for one. */
export const phonesKept = (): number => readJson<number>(KEPT) ?? 0;

let state: PhoneState = { phones: [], code: null, down: false };
const listeners = new Set<() => void>();
export const phoneState = (): PhoneState => state;
export function setPhoneState(part: Partial<PhoneState>): void {
  state = { ...state, ...part };
  if (part.phones) writeJson(KEPT, part.phones.length);
  for (const l of [...listeners]) l();
}
export function onPhone(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export function usePhone(): PhoneState {
  const [, draw] = useState(0);
  useEffect(() => onPhone(() => draw((n) => n + 1)), []);
  return state;
}

/** What phones call this TV. */
export function tvName(): string {
  const own = readJson<string>(NAME);
  if (typeof own === "string" && own.trim()) return own;
  const device = isAndroid() ? androidInfo() : null;
  return device?.name || device?.model || "Samsung TV";
}

type LineModule = typeof import("./phone-line.ts");
let host: PhoneHost | null = null;
let line: Promise<LineModule | null> | null = null;
/** How many places on screen show the code. */
let shown = 0;

function open(): Promise<LineModule | null> {
  line ??= import("./phone-line.ts").then((m) => (m.startLine(PHONE_URL, host!), m), (err) => {
    console.warn("[phone] not loaded", err);
    line = null;
    return null;
  });
  return line;
}

export function renameTv(name: string): void {
  writeJson(NAME, name.trim().slice(0, 40) || null);
  setPhoneState({});
  void line?.then((m) => m?.renamed());
}

/** Who watches, or what is on screen, changed: the phones are told. */
export const phoneChanged = (): void => void line?.then((m) => m?.tellSoon());

/** Called once when Secretary starts. */
export function startPhone(h: PhoneHost): void {
  host = h;
  if (PHONE_URL && phonesKept() > 0) void open();
}

/** No pairing and no new accounts for a child, nor while a child was the last to watch. */
export const childHere = (): boolean => kidsMode() || kidsLocked();

/**
 * Whether a phone may open this title here. On a child's profile, only what the child's own lists describe, whoever's
 * phone it is; no answer is a no.
 */
export const mayOpen = async (t: Pick<TitleRef, "type" | "id">, described = (type: TitleRef["type"], id: string) => import("@secretary/catalog-kit").then((m) => m.described(type, id))): Promise<boolean> =>
  !kidsMode() || described(t.type, t.id).catch(() => false);

/** A pairing code for as long as the caller shows it: another one once it is used or runs out. Returns the way to stop. */
export function showCode(): () => void {
  if (!PHONE_URL || !host) return () => {};
  shown++;
  void open().then((m) => m?.wantCode(shown > 0));
  return () => {
    shown--;
    void line?.then((m) => m?.wantCode(shown > 0));
  };
}

export const removePhone = (id: string): void => void line?.then((m) => m?.drop(id));
