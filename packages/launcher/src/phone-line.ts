// The TV's end of the line to its phones (docs/phone.md): tells them what it shows and plays, and does what they ask.
// Loaded by phone.ts once there is somebody to talk to.
import { nowPlaying, onPlayer, runPlayer, type TrackChoice } from "@secretary/catalog-kit/src/lib/playerremote.ts";
import { currentOwner, onOwner } from "@secretary/catalog-kit/src/lib/owner.ts";
import { markEpisodesWatched, setTitleWatchedHere } from "@secretary/catalog-kit/src/lib/resume.ts";
import { type Asked, fitRows, isKey, MESSAGE_MAX, OFFER_MS, ownerMark, pairUrl, type PhoneInfo, type PhoneMessage, randomKey, readAsked, showShort, type TvMessage, type TvState, type VideoRow } from "@secretary/phone/src/relay/protocol.ts";
import { type Line, openLine } from "@secretary/phone/src/relay/socket.ts";
import { enterInto, onTypingField, readJson, tr, typeInto, typingField, writeJson } from "@secretary/tv-kit";
import { childHere, type PhoneHost, phoneState, setPhoneState, tvName } from "./phone.ts";
import { profileMode } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { pressKey } from "./phone-remote.ts";
import { linkNow, linkServices, onLink, startLink, stopLink } from "./phone-links.ts";

/** This TV's id with the relay and the key that proves it, made here the first time. */
const KEPT = "nest.phoneLine";
function identity(): { id: string; key: string } {
  const k = readJson<{ id: string; key: string }>(KEPT);
  if (k && isKey(k.id) && isKey(k.key)) return k;
  const made = { id: randomKey(), key: randomKey() };
  writeJson(KEPT, made);
  return made;
}

/** While something plays, its place is told again this often; between two, the phone counts by itself. */
const EVERY_MS = 10_000;
/** Longest lists of tracks and texts sent: a message has a limit. */
const TRACKS = 40;
const FEW_TRACKS = 12;
const cut = (s: string | undefined, n: number) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A picture the phone can open too. One of this computer only while trying things out on it. */
const picture = (src: string | undefined) => (src?.startsWith("https://") || app.startsWith("http://localhost") ? src : undefined);

let app = "";
let host: PhoneHost;
let line: Line | null = null;
let me = identity();
let codeWanted = false;
let codeUntil = 0;
let soon: ReturnType<typeof setTimeout> | null = null;
let last = "";

export function startLine(url: string, h: PhoneHost): void {
  app = url;
  host = h;
  connect();
  onTypingField(tellSoon);
  onPlayer(tellSoon);
  onLink(tellSoon);
  onOwner(tellSoon);
  document.addEventListener("visibilitychange", () => line?.use(document.visibilityState !== "hidden"));
  setInterval(() => {
    if (phoneState().phones.some((p) => p.here) && nowPlaying()?.playing) tellSoon();
    if (codeWanted && codeUntil && Date.now() > codeUntil - 15_000) askCode();
  }, EVERY_MS);
}

function connect(): void {
  line = openLine({
    url: `${app}/tv/${me.id}`,
    hello: { hello: "tv", key: me.key, name: tvName() },
    onLine(up) {
      setPhoneState(up ? { down: false } : { down: true, code: null, phones: phoneState().phones.map((p) => ({ ...p, here: false })) });
      last = "";
      codeUntil = 0;
      if (up && codeWanted) askCode();
    },
    // Another TV has this id, which only a copied storage can bring about: this one becomes a new one.
    onRefused() {
      writeJson(KEPT, null);
      me = identity();
      setPhoneState({ phones: [] });
      connect();
    },
    onMessage(m) {
      if (Array.isArray(m.phones)) return phones(m.phones as PhoneInfo[]);
      if (typeof m.offer === "string" && typeof m.short === "string") {
        codeUntil = Date.now() + OFFER_MS;
        return setPhoneState({ code: codeWanted ? { url: pairUrl(app, me.id, m.offer), letters: showShort(m.short) } : null });
      }
      if (typeof m.from !== "string") return;
      const asked = readAsked(m.m);
      if (asked) void answer(m.from, asked);
    },
  });
}

/** Another code, before the one on screen runs out or once it was used. */
const askCode = () => {
  codeUntil = 0;
  line?.send({ offer: true });
};

export function wantCode(on: boolean): void {
  // A child cannot let a phone in.
  const want = on && !childHere();
  if (want === codeWanted) return;
  codeWanted = want;
  if (want) askCode();
  else setPhoneState({ code: null });
}

export const drop = (id: string): void => void line?.send({ drop: id });
export function renamed(): void {
  line?.close();
  connect();
}

function phones(list: PhoneInfo[]): void {
  const before = phoneState().phones;
  const fresh = list.filter((p) => !before.some((b) => b.id === p.id));
  const came = list.some((p) => p.here && !before.find((b) => b.id === p.id)?.here);
  setPhoneState({ phones: list.map(({ id, name, here }) => ({ id, name, here })) });
  if (codeWanted && fresh.length && before.length < list.length) {
    // The code on screen is spent.
    askCode();
    if (Date.now() - Math.max(...fresh.map((p) => p.at)) < 60_000) host.say(tr("{phone} is connected", { phone: fresh[0].name }));
  }
  if (came) {
    last = "";
    tellSoon();
  }
}

// --- Telling --------------------------------------------------------------------------------------------------------

export function tellSoon(): void {
  soon ??= setTimeout(() => {
    soon = null;
    if (!phoneState().phones.some((p) => p.here)) return;
    let state = stateNow();
    // Dozens of tracks and of profiles together: the first of the tracks do.
    if (JSON.stringify(state).length > MESSAGE_MAX - 500) state = stateNow(FEW_TRACKS);
    const text = JSON.stringify(state);
    if (text === last) return;
    if (line?.send({ m: { say: "state", state } satisfies TvMessage })) last = text;
  }, 60);
}

function stateNow(most = TRACKS): TvState {
  const p = nowPlaying();
  const who = host.who();
  const tracks = (list: TrackChoice[] | undefined) => list?.slice(0, most).map((t) => ({ id: cut(t.id, 80)!, label: cut(t.label, 60)!, on: t.on }));
  const field = typingField();
  return {
    who: who && { ...who, name: cut(who.name, 40)!, img: picture(who.img) },
    field: field && { ...field, text: cut(field.text, 2000)! },
    playing: p && {
      ...p, title: cut(p.title, 120)!, sub: cut(p.sub, 120), next: cut(p.next, 120), art: picture(p.art),
      pos: Math.round(p.pos), dur: Math.round(p.dur), audio: tracks(p.audio), subs: tracks(p.subs),
    },
    linking: linkNow(),
    services: childHere() ? {} : linkServices(),
    can: ["keys", "people", ...(profileMode() === "open" ? ["youtube" as const] : [])],
    people: host.people().map((x) => ({ ...x, name: cut(x.name, 40)!, img: picture(x.img) })),
  };
}

// --- Doing ----------------------------------------------------------------------------------------------------------

async function answer(from: string, m: Asked): Promise<void> {
  let why: string | null = null;
  let rows: VideoRow[] | undefined;
  try {
    const did = await run(m);
    if (Array.isArray(did)) rows = fitRows(did);
    else why = did;
  } catch (err) {
    console.warn("[phone]", m.do, err);
    why = "failed";
  }
  line?.send({ to: from, m: { say: "done", n: m.n, ok: why === null, ...(why && { why }), ...(rows && { rows }) } satisfies TvMessage });
}

/** Does it; the reason when it does not. Asked for videos, it has them. */
async function run(m: PhoneMessage): Promise<string | null | VideoRow[]> {
  switch (m.do) {
    case "type":
      return typeInto(m.field, m.text, m.rev) ? null : "closed";
    case "enter":
      return enterInto(m.field) ? null : "closed";
    case "search":
      return host.search(m.text);
    case "open":
      return host.open(m.title, m.play, m.episode);
    case "player":
      return !nowPlaying() ? "nothing" : runPlayer(m) ? null : "failed";
    case "link":
      return childHere() ? "child" : startLink(m.service, (account) => host.signedIn(account));
    case "unlink":
      stopLink();
      return null;
    case "key":
      if (m.key === "home") host.home();
      else pressKey(m.key, m.hold);
      return null;
    case "profile":
      return host.pick(m.id);
    case "videos":
      return profileMode() === "open" ? host.videos(m.text) : "child";
    case "video":
      return profileMode() === "open" ? host.video(m.id, m.act) : "child";
    case "changed": {
      if (!currentOwner() || m.mark !== ownerMark(currentOwner())) return null;
      const w = m.watched;
      // Nuvio has it from the phone: only what this TV keeps by itself is brought in step.
      if (w?.episodes) markEpisodesWatched(w.id, w.episodes, w.on);
      // A show with an episode cleared is no longer watched whole.
      if (w && (w.whole || !w.on)) setTitleWatchedHere(w.id, w.on);
      host.changed();
      return null;
    }
  }
}
