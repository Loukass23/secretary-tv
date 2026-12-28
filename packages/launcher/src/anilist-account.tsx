// Settings › Accounts › AniList (docs/anilist.md). AniList has no sign-in made for TVs: the phone opens AniList's
// sign-in from one QR, which ends on AniList's pin page showing a token, and pastes that token into the watch-party
// Worker's paste box from the second QR (party/src/paste.ts, read with phone-keys.ts). Without the Worker (no
// PARTY_URL in this build), the TV keyboard takes it.
import type { HostSettingRow } from "@secretary/catalog-kit/src/host.ts";
import { anilistLastSync, anilistPullSoon, anilistSignIn, anilistSignOut } from "@secretary/catalog-kit/src/lib/anilist.ts";
import { syncAllResume } from "@secretary/catalog-kit/src/lib/resume.ts";
import { currentOwner, kvNow, onOwner } from "@secretary/catalog-kit/src/lib/owner.ts";
import { type AniListClient, authorizeUrl, createAniList, tokenFromText } from "@secretary/anilist";
import { getTvInputBridge, tr } from "@secretary/tv-kit";
import { PARTY_URL } from "./config.ts";
import { phoneUrl, typeCode, watchPhone } from "./phone-keys.ts";
import { QrCode } from "./qr.tsx";

declare const __ANILIST_CLIENT_ID__: string | undefined;

const clientId = () => (typeof __ANILIST_CLIENT_ID__ !== "undefined" ? __ANILIST_CLIENT_ID__ : "");

let client: { owner: string | null; c: AniListClient } | null = null;

/** The AniList client of the profile that is watching, or null when this build has no client id (`ANILIST_CLIENT_ID` in .env.tizen). */
export function anilist(): AniListClient | null {
  if (!clientId()) return null;
  const owner = currentOwner();
  if (client?.owner !== owner) client = { owner, c: createAniList({ clientId: clientId(), kv: kvNow() }) };
  return client!.c;
}

type Step =
  | { phase: "idle"; as?: string }
  | { phase: "pasting"; code: string; relay: string }
  | { phase: "checking" }
  | { phase: "failed"; why: "refused" | "no-relay" };

let step: Step = { phase: "idle" };
let stopWatch: (() => void) | null = null;
onOwner(() => {
  stopWatch?.();
  stopWatch = null;
  step = { phase: "idle" };
});

function finish(next: Step, changed: () => void): void {
  stopWatch?.();
  stopWatch = null;
  step = next;
  changed();
}

/** A pasted text: kept when it holds a token AniList accepts. */
async function take(c: AniListClient, text: string, changed: () => void): Promise<void> {
  const token = tokenFromText(text);
  if (!token) return;
  stopWatch?.();
  stopWatch = null;
  step = { phase: "checking" };
  changed();
  const name = await anilistSignIn(c, token);
  finish(name ? { phase: "idle", as: name } : { phase: "failed", why: "refused" }, changed);
}

function connect(c: AniListClient, relay: string, changed: () => void): void {
  stopWatch?.();
  if (!relay) {
    // No paste box: the TV keyboard, for a token sent to the TV some other way.
    const opened = getTvInputBridge()?.open("", { onCommit: (v) => void take(c, v, changed) });
    step = opened ? { phase: "idle" } : { phase: "failed", why: "no-relay" };
    return changed();
  }
  const code = typeCode();
  step = { phase: "pasting", code, relay };
  stopWatch = watchPhone(relay, code, (text) => void take(c, text, changed));
  changed();
}

function Preview({ c, signedIn }: { c: AniListClient; signedIn: boolean }) {
  if (step.phase === "pasting") {
    return (
      <div class="lfx-pv acc-pv">
        <div class="acc-two">
          <div class="acc-step">
            <QrCode text={authorizeUrl(c.clientId)} size={180} />
            <small class="acc-kicker">1 · {tr("Sign in to AniList and copy the token it shows")}</small>
          </div>
          <div class="acc-step">
            <QrCode text={`${phoneUrl(step.relay, step.code)}?for=AniList+token`} size={180} />
            <small class="acc-kicker">2 · {tr("Paste it here and send it to the TV")}</small>
          </div>
        </div>
        <p class="lfx-about">{tr("Secretary checks the token with AniList and connects as soon as it arrives.")}</p>
      </div>
    );
  }
  return (
    <div class="lfx-pv acc-pv">
      <b class="lfx-title">AniList</b>
      <p class="lfx-about">
        {signedIn
          ? tr("Anime episodes you finish here move your AniList progress forward, and your lists come back as watched.")
          : tr("Connect an AniList account to keep your anime lists in step with what you watch here.")}
      </p>
      {step.phase === "failed" && <small class="lfx-wait">{step.why === "refused" ? tr("AniList refused that token. OK starts again.") : tr("Pasting the token needs the watch-party service (PARTY_URL).")}</small>}
      {step.phase === "idle" && step.as && <small class="lfx-wait">{tr("Connected as {name}", { name: step.as })}</small>}
      <div class="lfx-chips">
        <span class={`lfx-chip${signedIn ? "" : " is-on"}`}>{step.phase === "checking" ? tr("Checking…") : tr("Not connected")}</span>
        <span class={`lfx-chip${signedIn ? " is-on" : ""}`}>{tr("Connected")}</span>
      </div>
    </div>
  );
}

/** When a tracker was last read, as its line says it. */
export const since = (at: number, now = Date.now()) => {
  if (!at) return tr("Not synced yet");
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 1) return tr("Synced just now");
  if (min < 60) return tr("Synced {n} min ago", { n: min });
  const h = Math.round(min / 60);
  return h < 24 ? tr("Synced {n} h ago", { n: h }) : tr("Synced {n} d ago", { n: Math.round(h / 24) });
};

/** The AniList lines of Settings › Accounts. `relay`: where the phone pastes the token (the party Worker). */
export function anilistRows(changed: () => void, relay: string = PARTY_URL): HostSettingRow[] {
  const c = anilist();
  if (!c) return [{ key: "anilist", title: "AniList", sub: tr("This build has no {service} client id", { service: "AniList" }), value: tr("Unavailable") }];
  const signedIn = c.signedIn();
  const rows: HostSettingRow[] = [
    {
      key: "anilist",
      title: "AniList",
      sub: signedIn ? tr("Anime progress and lists") : tr("OK shows the QR codes to connect from your phone"),
      value: signedIn ? tr("Connected") : step.phase === "pasting" ? tr("Waiting for the token") : tr("Not connected"),
      on: signedIn,
      preview: <Preview c={c} signedIn={signedIn} />,
      act: (key) => {
        if (key !== "Enter" || signedIn) return;
        if (step.phase === "pasting") return finish({ phase: "idle" }, changed);
        connect(c, relay, changed);
      },
    },
  ];
  if (signedIn) {
    rows.push(
      {
        key: "anilist:sync",
        title: tr("Sync AniList now"),
        sub: tr("Brings your AniList lists back as watched"),
        value: since(anilistLastSync()),
        act: (key) => {
          if (key !== "Enter") return;
          anilistPullSoon();
          void syncAllResume().then(changed, changed);
        },
      },
      {
        key: "anilist:out",
        title: tr("Disconnect {service}", { service: "AniList" }),
        sub: tr("Stops updating AniList; your watched marks stay on this TV"),
        value: "",
        act: (key) => {
          if (key === "Enter") anilistSignOut(c);
        },
      },
    );
  }
  return rows;
}
