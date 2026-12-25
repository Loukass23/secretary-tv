// Settings › Updates: the version that runs here, the newest release with what is new in it, and OK to install it
// (updates.ts, docs/releases.md). Children's profiles have no Settings, so none of this shows there.
import type { HostSettingRow, HostSettingsTab } from "@secretary/catalog-kit/src/host.ts";
import { tr } from "@secretary/tv-kit";
import { type Phase, type Updates, type UpdateState, updates, type Why } from "./updates.ts";

export const UPDATES_TAB = "Updates";

const WHY: Record<Why, () => string> = {
  network: () => tr("GitHub did not answer. Check the connection and press OK again."),
  damaged: () => tr("The download was damaged and was thrown away. Press OK to try again."),
  refused: () => tr("The device refused it. Nothing was changed."),
  room: () => tr("There is not enough room on this TV. Nothing was changed."),
};

function ago(at: number, now = Date.now()): string {
  if (!at) return tr("Not checked yet");
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 2) return tr("Checked just now");
  if (min < 60) return tr("Checked {n} min ago", { n: min });
  const h = Math.round(min / 60);
  return h < 24 ? tr("Checked {n} h ago", { n: h }) : tr("Checked {n} d ago", { n: Math.round(h / 24) });
}

/** What the install line says at its end. */
function status(now: Phase, s: UpdateState): string {
  if (now.phase === "loading") return tr("{n}%", { n: Math.round(now.part * 100) });
  if (now.phase === "installing") return tr("Installing…");
  if (now.phase === "allow") return tr("Waiting for your OK");
  if (now.phase === "restart") return tr("OK to restart");
  if (now.phase === "failed") return tr("Did not work");
  if (s.byComputer) return tr("From the computer");
  return s.gaveUp ? tr("Did not start") : tr("OK to install");
}

/** One sentence on what happens next. */
function next(now: Phase, s: UpdateState): string {
  if (now.phase === "failed") return WHY[now.why]();
  if (now.phase === "loading") return tr("Downloading. You can go on using Secretary.");
  if (now.phase === "installing") return tr("Secretary closes for a moment. If it does not come back by itself, open it again.");
  if (now.phase === "allow") return tr("Allow Secretary to install apps in the device's settings, then come back.");
  if (now.phase === "restart") return tr("The new version is ready. OK restarts Secretary with it.");
  if (s.byComputer) return tr("This version changes what the app may do on the TV, so it has to be installed from the computer once.");
  if (s.gaveUp) return tr("This version did not start on this TV, so Secretary went back to the one before. OK tries it again.");
  return tr("Your sign-ins, settings and lists stay as they are.");
}

function Preview({ s }: { s: UpdateState }) {
  const o = s.offer!;
  return (
    <div class="lfx-pv">
      <b class="lfx-title">{tr("Secretary {version}", { version: o.version })}</b>
      {o.notes.length > 0 && (
        <ul class="mood-does">
          {o.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <p class="lfx-about">{next(s.now, s)}</p>
    </div>
  );
}

/** The install line appears under the finger that just asked for a check: a second press meant for that is not a yes. */
const SETTLE_MS = 1_000;
let checked = 0;

export function updatesTab(u: Updates = updates): HostSettingsTab {
  const rows = (): HostSettingRow[] => {
    const s = u.state();
    const out: HostSettingRow[] = [];
    if (s.offer) {
      out.push({
        key: "install",
        title: tr("Install {version}", { version: s.offer.version }),
        sub: next(s.now, s),
        value: status(s.now, s),
        on: true,
        preview: <Preview s={s} />,
        act: (key) => key === "Enter" && Date.now() - checked > SETTLE_MS && void u.install(),
      });
    }
    out.push({
      key: "check",
      title: tr("Check for updates"),
      sub: s.now.phase === "failed" && !s.offer ? WHY[s.now.why]() : tr("Secretary looks once a day by itself, and installs nothing without your OK"),
      value: s.now.phase === "checking" ? tr("Looking…") : s.now.phase === "failed" && !s.offer ? tr("Did not work") : s.at && !s.offer ? tr("Up to date") : ago(s.at),
      act: (key) => key === "Enter" && void u.check().then(() => void (checked = Date.now())),
    });
    out.push({ key: "version", title: tr("Installed version"), sub: ago(s.at), value: s.version || "-" });
    if (s.swapped) {
      out.push({
        key: "back",
        title: tr("Go back to the version before"),
        sub: tr("OK restarts Secretary with the version that was installed from the computer"),
        value: "",
        act: (key) => key === "Enter" && u.goBack(),
      });
    }
    return out;
  };
  return {
    name: UPDATES_TAB,
    // Read at each drawing: a check may have found one meanwhile.
    get blurb() {
      const version = u.state().offer?.version;
      return version ? tr("Secretary {version} is out.", { version }) : tr("New versions of Secretary, installed from here.");
    },
    rows,
    subscribe: u.subscribe,
  };
}
