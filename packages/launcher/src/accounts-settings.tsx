// Settings › Accounts (a category Secretary adds to the catalog's Settings, catalog-kit host.ts): the watch trackers,
// MDBList (mdblist-account.tsx, docs/mdblist.md), Simkl (docs/simkl.md) and AniList for anime (anilist-account.tsx, docs/anilist.md). Connect shows a code and a QR for simkl.com/pin; the phone signs in and the TV checks
// until the code is used. Signed in, what plays is scrobbled and the history comes back on each sync.
import type { HostSettingRow, HostSettingsTab } from "@secretary/catalog-kit/src/host.ts";
import { setResumeTrackers, syncAllResume } from "@secretary/catalog-kit/src/lib/resume.ts";
import { anilistTracker } from "@secretary/catalog-kit/src/lib/anilist.ts";
import { simklLastSync, simklPullSoon, simklSignOut, simklStartOver, simklTracker } from "@secretary/catalog-kit/src/lib/simkl.ts";
import { createSimkl, type PinCode, type SimklClient, startPin, waitForPin } from "@secretary/simkl";
import { currentOwner, kvNow, onOwner } from "@secretary/catalog-kit/src/lib/owner.ts";
import { tr } from "@secretary/tv-kit";
import { anilist, anilistRows, since } from "./anilist-account.tsx";
import { askWho, setAskWho } from "./cloud.ts";
import { presenceTracker } from "./friends.ts";
import { dropMdblist, mdblistNow, mdblistRows, mdblistState } from "./mdblist-account.tsx";
import type { AccountLink } from "./phone-links.ts";
import { QrCode } from "./qr.tsx";
import { youtubeAuth, youtubeRows } from "./youtube-account.tsx";

declare const __SIMKL_CLIENT_ID__: string | undefined;
declare const __SIMKL_CLIENT_SECRET__: string | undefined;

export const ACCOUNTS_TAB = "Accounts";

const clientId = () => (typeof __SIMKL_CLIENT_ID__ !== "undefined" ? __SIMKL_CLIENT_ID__ : "");
const clientSecret = () => (typeof __SIMKL_CLIENT_SECRET__ !== "undefined" ? __SIMKL_CLIENT_SECRET__ : "");

let client: { owner: string | null; c: SimklClient } | null = null;

/** The Simkl client of the profile that is watching, or null when this build has no client id (`SIMKL_CLIENT_ID` in .env.tizen). */
export function simkl(): SimklClient | null {
  if (!clientId()) return null;
  const owner = currentOwner();
  if (client?.owner !== owner) client = { owner, c: createSimkl({ clientId: clientId(), clientSecret: clientSecret(), kv: kvNow() }) };
  return client!.c;
}

/** Starts the trackers the viewer has connected; called when Secretary starts and when another profile starts watching. */
export function startTrackers(): void {
  const s = simkl();
  const a = anilist();
  setResumeTrackers([presenceTracker, ...(s ? [simklTracker(s)] : []), ...(a ? [anilistTracker(a)] : []), ...mdblistNow()]);
}

type Pin = { phase: "idle" } | { phase: "asking" } | { phase: "waiting"; code: PinCode } | { phase: "failed"; why: "refused" | "silent" };

let pin: Pin = { phase: "idle" };
let stop: AbortController | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
// A code asked for by one profile is not for the next one.
onOwner(() => {
  stop?.abort();
  pin = { phase: "idle" };
  dropMdblist();
  startTrackers();
  changed();
});

function connect(c: SimklClient): void {
  stop?.abort();
  stop = new AbortController();
  const signal = stop.signal;
  pin = { phase: "asking" };
  changed();
  startPin(c).then(
    async (code) => {
      if (signal.aborted) return;
      pin = { phase: "waiting", code };
      changed();
      const ok = await waitForPin(c, code, { signal });
      if (signal.aborted) return;
      pin = ok ? { phase: "idle" } : { phase: "failed", why: "refused" };
      if (ok) simklStartOver();
      changed();
    },
    () => {
      if (signal.aborted) return;
      pin = { phase: "failed", why: "silent" };
      changed();
    },
  );
}

/** The same sign-in, asked for by the phone (phone-links.ts); null when this build has no Simkl. */
export function simklLink(): AccountLink | null {
  const c = simkl();
  return c && {
    signedIn: () => c.signedIn(),
    start(redraw) {
      connect(c);
      listeners.add(redraw);
      drop = () => void listeners.delete(redraw);
    },
    stop() {
      drop();
      stop?.abort();
      pin = { phase: "idle" };
      changed();
    },
    now: () => (pin.phase === "waiting" ? { phase: "waiting", code: pin.code.userCode, url: pin.code.urlWithCode } : { phase: pin.phase }),
  };
}
let drop = () => {};


function SimklPreview({ signedIn }: { signedIn: boolean }) {
  if (pin.phase === "waiting") {
    const url = pin.code.url;
    return (
      <div class="lfx-pv acc-pv">
        <div class="acc-pin">
          <QrCode text={pin.code.urlWithCode} size={200} />
          <div>
            <small class="acc-kicker">{tr("On your phone, open")}</small>
            <b class="acc-url">{url.replace(/^https?:\/\//, "")}</b>
            <small class="acc-kicker">{tr("and enter")}</small>
            <b class="acc-code">{pin.code.userCode}</b>
          </div>
        </div>
        <p class="lfx-about">{tr("Secretary checks every few seconds and connects as soon as you confirm.")}</p>
      </div>
    );
  }
  return (
    <div class="lfx-pv acc-pv">
      <b class="lfx-title">Simkl</b>
      <p class="lfx-about">
        {signedIn
          ? tr("What you watch here is scrobbled to Simkl, and what you watched elsewhere comes back as watched.")
          : tr("Connect a Simkl account to keep your watch history in step with your other devices and apps.")}
      </p>
      {pin.phase === "failed" && <small class="lfx-wait">{pin.why === "refused" ? tr("The code ran out or was refused. OK gives a new one.") : tr("Simkl did not answer. Check the connection and press OK again.")}</small>}
      <div class="lfx-chips">
        <span class={`lfx-chip${signedIn ? "" : " is-on"}`}>{pin.phase === "asking" ? tr("Asking…") : tr("Not connected")}</span>
        <span class={`lfx-chip${signedIn ? " is-on" : ""}`}>{tr("Connected")}</span>
      </div>
    </div>
  );
}

function rows(c: SimklClient | null): HostSettingRow[] {
  if (!c) {
    return [{ key: "simkl", title: "Simkl", sub: tr("This build has no {service} client id", { service: "Simkl" }), value: tr("Unavailable") }];
  }
  const signedIn = c.signedIn();
  const list: HostSettingRow[] = [
    {
      key: "simkl",
      title: "Simkl",
      sub: signedIn ? tr("Watch history and scrobbling") : tr("OK shows a code to connect on your phone"),
      value: signedIn ? tr("Connected") : pin.phase === "waiting" ? tr("Code {code}", { code: pin.code.userCode }) : tr("Not connected"),
      on: signedIn,
      preview: <SimklPreview signedIn={signedIn} />,
      act: (key) => {
        if (key !== "Enter") return;
        if (signedIn) return;
        if (pin.phase === "waiting") {
          stop?.abort();
          pin = { phase: "idle" };
          return;
        }
        connect(c);
      },
    },
  ];
  if (signedIn) {
    list.push(
      {
        key: "simkl:sync",
        title: tr("Sync now"),
        sub: tr("Brings the Simkl history back on the next return home"),
        value: since(simklLastSync()),
        act: (key) => {
          if (key !== "Enter") return;
          simklPullSoon();
          void syncAllResume().then(changed, changed);
        },
      },
      {
        key: "simkl:out",
        title: tr("Disconnect {service}", { service: "Simkl" }),
        sub: tr("Stops scrobbling; your watched marks stay on this TV"),
        value: "",
        act: (key) => {
          if (key === "Enter") simklSignOut(c);
        },
      },
    );
  }
  return list;
}

/**
 * AniList stays out of the tab for now: pasting its token needs a phone and a copy that is awkward from the pin page.
 * An account already signed in keeps its rows (to sign out) and keeps tracking.
 */
const ANILIST_OFFERED = false;

/** One TV, several people: whether it asks who is watching each time Secretary starts. */
const askRow = (): HostSettingRow => ({
  key: "nuvio:ask",
  title: tr("Ask who's watching at start"),
  sub: tr("Off, Secretary starts with the profile that watched last"),
  value: askWho() ? tr("On") : tr("Off"),
  on: askWho(),
  act: () => setAskWho(!askWho()),
});

export function accountsTab(): HostSettingsTab {
  const on = [mdblistState() !== "none" && "MDBList", simkl()?.signedIn() && "Simkl", anilist()?.signedIn() && "AniList", youtubeAuth().signedIn() && "YouTube"].filter(Boolean);
  return {
    name: ACCOUNTS_TAB,
    blurb: on.length ? tr("{services} connected.", { services: on.join(tr(" and ")) }) : tr("Connect a watch tracker to keep history in step, and YouTube for your own feed."),
    rows: () => [askRow(), ...mdblistRows(changed, since), ...rows(simkl()), ...(ANILIST_OFFERED || anilist()?.signedIn() ? anilistRows(changed) : []), ...youtubeRows(changed)],
    subscribe(redraw) {
      listeners.add(redraw);
      return () => void listeners.delete(redraw);
    },
  };
}
