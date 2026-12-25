// Settings › Phones: pairing a phone, the phones that may type and play here, and what they call this TV (phone.ts,
// docs/phone.md). A child's profile has no Settings, so none of this shows there.
import type { HostSettingRow, HostSettingsTab } from "@secretary/catalog-kit/src/host.ts";
import { getTvInputBridge, tr } from "@secretary/tv-kit";
import { useEffect } from "preact/hooks";
import { onPhone, phoneState, removePhone, renameTv, showCode, tvName, usePhone } from "./phone.ts";
import { QrCode } from "./qr.tsx";

export const PHONES_TAB = "Phones";

function PairPreview() {
  const { code, down } = usePhone();
  // The code lives as long as it is looked at.
  useEffect(showCode, []);
  return (
    <div class="lfx-pv acc-pv">
      <div class="acc-pin">
        {code ? <QrCode text={code.url} size={220} /> : <span class="phone-wait" />}
        <div>
          <small class="acc-kicker">{tr("Scan with the phone's camera")}</small>
          <b class="acc-url">{tr("or type in the app")}</b>
          <b class="acc-code">{code?.letters ?? "····-····"}</b>
        </div>
      </div>
      <p class="lfx-about">{!code && down ? tr("The phone service does not answer. Check the TV's internet connection.") : tr("The phone then types here, opens titles and controls what plays. Each code works once.")}</p>
    </div>
  );
}

function PhonePreview({ name, here, asked }: { name: string; here: boolean; asked: boolean }) {
  return (
    <div class="lfx-pv acc-pv">
      <b class="lfx-title">{name}</b>
      <p class="lfx-about">{here ? tr("Secretary is open on it now. What it types lands in the field open here.") : tr("It may type here, open titles and control what plays, whoever watches.")}</p>
      <p class="lfx-about">{asked ? <b>{tr("OK again removes it")}</b> : tr("OK removes this phone")}</p>
    </div>
  );
}

/** The phone whose removal was asked for once. */
let sure: string | null = null;

export function phonesTab(): HostSettingsTab {
  return {
    name: PHONES_TAB,
    get blurb() {
      const n = phoneState().phones.length;
      return n ? tr("Your phone types here, opens titles and controls what plays.") : tr("Use your phone as the TV's keyboard and remote.");
    },
    rows() {
      const { phones } = phoneState();
      const rows: HostSettingRow[] = [
        { key: "pair", title: tr("Connect a phone"), sub: tr("Scan the code beside, or type its letters in the app"), value: "", preview: <PairPreview /> },
        ...phones.map((p): HostSettingRow => ({
          key: `phone:${p.id}`,
          title: p.name,
          sub: sure === p.id ? tr("OK again removes it") : tr("OK removes this phone"),
          value: p.here ? tr("Open now") : "",
          preview: <PhonePreview name={p.name} here={p.here} asked={sure === p.id} />,
          act(key) {
            if (key !== "Enter") return void (sure = null);
            if (sure !== p.id) return void (sure = p.id);
            sure = null;
            removePhone(p.id);
          },
        })),
        {
          key: "name",
          title: tr("This TV's name"),
          sub: tr("What your phone calls it. OK changes it"),
          value: tvName(),
          preview: (
            <div class="lfx-pv acc-pv">
              <b class="lfx-title">{tvName()}</b>
              <p class="lfx-about">{tr("What your phone calls it. OK changes it")}</p>
            </div>
          ),
          act: (key) => key === "Enter" && void getTvInputBridge().open(tvName(), { label: "This TV's name", onCommit: renameTv }),
        },
      ];
      return rows;
    },
    subscribe(redraw) {
      sure = null;
      return onPhone(redraw);
    },
  };
}
