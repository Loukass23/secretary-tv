// YouTube in Settings › Accounts (docs/youtube.md): the home card's feed comes from the viewer's own account. Two ways
// in, picked on the Feed line: "Home feed" signs in as YouTube's own TV app does (code at youtube.com/activate) and reads
// the real home page; "Subscriptions" signs in with the viewer's Google Cloud client (google.com/device) and reads the
// official Data API. Either way the phone types a code; the TV checks until it is used.
import type { HostSettingRow } from "@secretary/catalog-kit/src/host.ts";
import { currentOwner, kvNow, onOwner, readMine as readJson, writeMine as writeJson } from "@secretary/catalog-kit/src/lib/owner.ts";
import {
  createAuth,
  dataGet,
  type DeviceCode,
  discoverTvProfile,
  type GoogleProfile,
  homeFeed,
  officialFeed,
  officialProfile,
  startDevice,
  waitForDevice,
  type YoutubeAuth,
} from "@secretary/youtube";
import { tr } from "@secretary/tv-kit";
import { YOUTUBE_API_KEY } from "./config.ts";
import type { AccountLink } from "./phone-links.ts";
import { QrCode } from "./qr.tsx";
import { type FeedSources, regionOf } from "./youtube.ts";

declare const __YOUTUBE_CLIENT_ID__: string | undefined;
declare const __YOUTUBE_CLIENT_SECRET__: string | undefined;

const ownId = () => (typeof __YOUTUBE_CLIENT_ID__ !== "undefined" ? __YOUTUBE_CLIENT_ID__ : "");
const ownSecret = () => (typeof __YOUTUBE_CLIENT_SECRET__ !== "undefined" ? __YOUTUBE_CLIENT_SECRET__ : "");

export type YoutubeWay = "tv" | "official";
const WAY_KEY = "nest.youtube.way";
const WAY_NAME: Record<YoutubeWay, string> = { tv: "Home feed", official: "Subscriptions" };

/** The ways this build offers: Subscriptions needs a Google Cloud client (`NEST_YOUTUBE_CLIENT_ID`). */
const ways = (): YoutubeWay[] => (ownId() ? ["tv", "official"] : ["tv"]);
const pickedWay = (): YoutubeWay => {
  const w = readJson<YoutubeWay>(WAY_KEY);
  return w && ways().includes(w) ? w : "tv";
};

let auth: { owner: string | null; a: YoutubeAuth } | null = null;
/** The YouTube sign-in of the profile that is watching. */
export function youtubeAuth(): YoutubeAuth {
  const owner = currentOwner();
  if (auth?.owner !== owner) auth = { owner, a: createAuth({ kv: kvNow() }) };
  return auth!.a;
}

/** What the home card reads with (youtube.ts refreshFeed). */
export function youtubeSources(): FeedSources {
  const a = youtubeAuth();
  const gl = regionOf(typeof navigator === "undefined" ? undefined : navigator.language);
  return {
    who: a.signedIn() ?? "",
    token: () => a.token(),
    home: (token) => homeFeed(token, { gl, hl: (typeof navigator === "undefined" ? "" : navigator.language.split("-")[0]) || "en" }),
    official: (token) => officialFeed(dataGet(token)),
    key: YOUTUBE_API_KEY,
    region: gl,
  };
}

const signedInListeners = new Set<() => void>();
/** Calls `fn` each time a sign-in or sign-out changes what the card can read; returns the unsubscribe. */
export function onYoutubeAccount(fn: () => void): () => void {
  signedInListeners.add(fn);
  return () => void signedInListeners.delete(fn);
}

type Sign = { phase: "idle" } | { phase: "asking" } | { phase: "waiting"; code: DeviceCode } | { phase: "failed"; why: keyof typeof WHY };
const WHY = {
  tv: "YouTube's TV sign-in could not be read just now. Try again later, or pick Subscriptions.",
  silent: "Google did not give a code. Check the connection and press OK again.",
  refused: "The code ran out or was refused. OK gives a new one.",
  wrong: "Something went wrong. Press OK again.",
} as const;
let sign: Sign = { phase: "idle" };
let stop: AbortController | null = null;
onOwner(() => {
  stop?.abort();
  sign = { phase: "idle" };
  signedInListeners.forEach((l) => l());
});

async function profileFor(way: YoutubeWay): Promise<GoogleProfile | null> {
  return way === "official" ? officialProfile(ownId(), ownSecret()) : discoverTvProfile();
}

function connect(way: YoutubeWay, changed: () => void): void {
  stop?.abort();
  stop = new AbortController();
  const signal = stop.signal;
  sign = { phase: "asking" };
  changed();
  const failed = (why: keyof typeof WHY) => {
    if (signal.aborted) return;
    sign = { phase: "failed", why };
    changed();
  };
  void profileFor(way).then(async (p) => {
    if (!p) return failed("tv");
    let code: DeviceCode;
    try {
      code = await startDevice(p);
    } catch {
      return failed("silent");
    }
    if (signal.aborted) return;
    sign = { phase: "waiting", code };
    changed();
    const tokens = await waitForDevice(p, code, { signal });
    if (signal.aborted) return;
    if (!tokens) return failed("refused");
    youtubeAuth().save(tokens);
    sign = { phase: "idle" };
    changed();
    signedInListeners.forEach((l) => l());
  }, () => failed("wrong"));
}

/** The same sign-in, asked for by the phone (phone-links.ts). */
export const youtubeLink: AccountLink = {
  signedIn: () => Boolean(youtubeAuth().signedIn()),
  start: (changed) => connect(pickedWay(), changed),
  stop() {
    stop?.abort();
    sign = { phase: "idle" };
  },
  now: () => (sign.phase === "waiting" ? { phase: "waiting", code: sign.code.userCode, url: sign.code.url } : { phase: sign.phase }),
};

function signOut(changed: () => void): void {
  stop?.abort();
  youtubeAuth().save(null);
  sign = { phase: "idle" };
  changed();
  signedInListeners.forEach((l) => l());
}

function YoutubePreview({ on, way }: { on: YoutubeWay | null; way: YoutubeWay }) {
  if (sign.phase === "waiting") {
    const { url, userCode } = sign.code;
    return (
      <div class="lfx-pv acc-pv">
        <div class="acc-pin">
          <QrCode text={url} size={200} />
          <div>
            <small class="acc-kicker">{tr("On your phone, open")}</small>
            <b class="acc-url">{url.replace(/^https?:\/\//, "")}</b>
            <small class="acc-kicker">{tr("and enter")}</small>
            <b class="acc-code">{userCode}</b>
          </div>
        </div>
        <p class="lfx-about">{tr("Secretary checks every few seconds and connects as soon as you confirm.")}</p>
      </div>
    );
  }
  return (
    <div class="lfx-pv acc-pv">
      <b class="lfx-title">YouTube</b>
      <p class="lfx-about">
        {on === "tv"
          ? tr("The YouTube card shows your own home feed, as the YouTube app does, with what you watched.")
          : on === "official"
            ? tr("The YouTube card shows the newest videos from your subscriptions, and what you liked.")
            : way === "tv"
              ? tr("Sign in to put your own YouTube home feed on the home screen. It reads YouTube the way its TV app does: not an official API, so it may stop working when YouTube changes.")
              : tr("Sign in to put the newest videos from your subscriptions on the home screen, through YouTube's official API.")}
      </p>
      {sign.phase === "failed" && <small class="lfx-wait">{tr(WHY[sign.why])}</small>}
      <div class="lfx-chips">
        <span class={`lfx-chip${on ? "" : " is-on"}`}>{sign.phase === "asking" ? tr("Asking…") : tr("Not connected")}</span>
        <span class={`lfx-chip${on ? " is-on" : ""}`}>{tr("Connected")}</span>
      </div>
    </div>
  );
}

/** The YouTube lines of Settings › Accounts; `changed` redraws the tab. */
export function youtubeRows(changed: () => void): HostSettingRow[] {
  const on = youtubeAuth().signedIn();
  const way = pickedWay();
  const list: HostSettingRow[] = [
    {
      key: "youtube",
      title: "YouTube",
      sub: on === "tv" ? tr("Your home feed on the home card") : on ? tr("Your subscriptions on the home card") : tr("OK shows a code to sign in on your phone"),
      value: on ? tr("Connected") : sign.phase === "waiting" ? tr("Code {code}", { code: sign.code.userCode }) : tr("Not connected"),
      on: Boolean(on),
      preview: <YoutubePreview on={on} way={way} />,
      act: (key) => {
        if (key !== "Enter" || on) return;
        if (sign.phase === "waiting") {
          stop?.abort();
          sign = { phase: "idle" };
          return;
        }
        connect(way, changed);
      },
    },
  ];
  if (ways().length > 1) {
    list.push({
      key: "youtube:way",
      title: tr("YouTube feed"),
      sub: on && on !== way ? tr("OK signs in again this way") : tr("Left and Right pick what the card shows"),
      value: tr(WAY_NAME[way]),
      preview: <YoutubePreview on={on} way={way} />,
      act: (key) => {
        if (key === "Enter") {
          if (on !== way) {
            if (on) youtubeAuth().save(null);
            connect(way, changed);
          }
          return;
        }
        const all = ways();
        writeJson(WAY_KEY, all[(all.indexOf(way) + (key === "Right" ? 1 : all.length - 1)) % all.length]);
        if (sign.phase !== "idle") {
          stop?.abort();
          sign = { phase: "idle" };
        }
      },
    });
  }
  if (on) {
    list.push({
      key: "youtube:out",
      title: tr("Disconnect {service}", { service: "YouTube" }),
      sub: tr("The card goes back to what is popular"),
      value: "",
      act: (key) => {
        if (key === "Enter") signOut(changed);
      },
    });
  }
  return list;
}
