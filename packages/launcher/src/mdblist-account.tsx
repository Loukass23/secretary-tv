// Settings › Accounts › MDBList (docs/mdblist.md). There is nothing to sign in to: the key is the profile's own, kept on
// Nuvio, where the family manager or a Nuvio app put it. It stays in memory here. A child's profile has none of it.
import type { HostSettingRow } from "@secretary/catalog-kit/src/host.ts";
import { setLibraryBeside, syncLibrary } from "@secretary/catalog-kit/src/lib/library.ts";
import { mdblistLastSync, mdblistPullSoon } from "@secretary/catalog-kit/src/lib/mdblist-state.ts";
import { currentOwner, readMine, sameOwner, writeMine } from "@secretary/catalog-kit/src/lib/owner.ts";
import { profileMode } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { type ResumeTracker, syncAllResume } from "@secretary/catalog-kit/src/lib/resume.ts";
import { serviceKey } from "@secretary/nuvio";
import { currentLang, tr } from "@secretary/tv-kit";
import { cloud, cloudEnabled } from "./cloud.ts";

const SEND = "sectv.mdblist.send";
const sending = () => readMine<boolean>(SEND) !== false;

type State = "none" | "off" | "on";
let kept: { owner: string | null; key: string; tracker: ResumeTracker; stop(): void } | null = null;

/** Drops the last profile's: called when another starts watching, before anything of the new one shows. */
export function dropMdblist(): void {
  kept?.stop();
  kept = null;
  setLibraryBeside(null);
}

export const mdblistState = (): State => (!kept ? "none" : sending() ? "on" : "off");
/** The tracker of the profile that is watching, when it has a key. */
export const mdblistNow = (): ResumeTracker[] => (kept && kept.owner === currentOwner() ? [kept.tracker] : []);

/** Reads the profile's key from Nuvio; true when MDBList came or went with it. Rejects when Nuvio does not answer. */
export async function connectMdblist(): Promise<boolean> {
  const owner = currentOwner();
  const had = kept !== null;
  if (!owner || !cloudEnabled || !cloud.session.signedIn() || profileMode() !== "open") {
    dropMdblist();
    return had;
  }
  const still = sameOwner();
  const key = await serviceKey(cloud, cloud.session.profile(), "mdblist");
  if (!still() || (kept?.owner === owner && kept.key === key)) return false;
  // Its code comes only with a key: most of a family has none.
  const m = key ? await import("@secretary/catalog-kit/src/lib/mdblist.ts") : null;
  if (!still()) return false;
  dropMdblist();
  if (!m) return had;
  // MDBList lets a device keep its answers for a quarter of an hour: one from before a change would undo it here.
  const c = m.createMdblist({ key, fetch: (i, o) => fetch(i, { ...o, cache: "no-store" }) });
  kept = { owner, key, tracker: m.mdblistTracker(c, { sending }), stop: () => m.setRatings(null) };
  setLibraryBeside(m.mdblistWatchlist(c, { language: () => (currentLang() === "fr" ? "fr" : undefined) }));
  m.setRatings(c);
  return true;
}

function Preview({ state }: { state: State }) {
  return (
    <div class="lfx-pv acc-pv">
      <b class="lfx-title">MDBList</b>
      <p class="lfx-about">
        {state === "none"
          ? tr("Add this profile's MDBList key in the family manager. Secretary finds it by itself.")
          : tr("What you watch here goes to MDBList, and what you watched elsewhere comes back as watched. Its watchlist shows with My List, and its ratings on title pages.")}
      </p>
      <div class="lfx-chips">
        <span class={`lfx-chip${state === "none" ? " is-on" : ""}`}>{tr("Not connected")}</span>
        <span class={`lfx-chip${state === "none" ? "" : " is-on"}`}>{tr("Connected")}</span>
      </div>
    </div>
  );
}

export function mdblistRows(changed: () => void, since: (at: number) => string): HostSettingRow[] {
  if (!cloudEnabled || profileMode() !== "open") return [];
  const state = mdblistState();
  const about: HostSettingRow = {
    key: "mdblist",
    title: "MDBList",
    sub: state === "none" ? tr("No key on this profile") : tr("With this profile's key"),
    value: state === "none" ? tr("Not connected") : tr("Connected"),
    on: state !== "none",
    preview: <Preview state={state} />,
    act: () => {},
  };
  if (state === "none") return [about];
  return [
    about,
    {
      key: "mdblist:send",
      title: tr("Send what I watch"),
      sub: tr("Off, MDBList is only read"),
      value: state === "on" ? tr("On") : tr("Off"),
      on: state === "on",
      act: () => {
        writeMine(SEND, !sending());
        changed();
      },
    },
    {
      key: "mdblist:sync",
      title: tr("Sync now"),
      sub: tr("Reads MDBList's history and watchlist again"),
      value: since(mdblistLastSync()),
      act: (key) => {
        if (key !== "Enter") return;
        mdblistPullSoon();
        void Promise.all([syncAllResume(), syncLibrary()]).then(changed, changed);
      },
    },
  ];
}
