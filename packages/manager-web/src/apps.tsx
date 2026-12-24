import { useState } from "preact/hooks";
import type { AppPreset, AppSetting, NuvioApp } from "@secretary/manager/src/apps.ts";
import type { AccountView, Order, ProfileView, Target } from "./api.ts";
import { Check, useWords } from "./ui.tsx";

/** What the row of a profile sums up; the check before applying shows the rest. */
const SHOWN = ["audio", "subtitles", "source", "titles"] as const satisfies readonly AppSetting[];

/** The settings of the Nuvio TV and phone apps: a preset for each profile, then the usual check. */
export function Apps({ accounts, kids, onOrder }: { accounts: readonly AccountView[]; kids: readonly Target[]; onOrder: (o: Order) => void }) {
  const w = useWords();
  const { t } = w;
  const [presets, setPresets] = useState<Record<string, AppPreset | "">>({});
  const [apps, setApps] = useState<Record<NuvioApp, boolean>>({ tv: true, mobile: true });
  const all = accounts.flatMap((x) => x.profiles.map((p) => ({ key: `${x.id}/${p.index}`, target: { linkId: x.id, profile: p.index }, name: `${x.label} · ${p.name}`, p })));
  const isKids = (x: Target) => kids.some((k) => k.linkId === x.linkId && k.profile === x.profile);
  const chosen = all.filter((o) => presets[o.key]);
  const on = (["tv", "mobile"] as const).filter((x) => apps[x]);
  const now = (p: ProfileView, app: NuvioApp) => {
    const parts = SHOWN.flatMap((name) => {
      const value = p.apps![name].find((x) => x.place === app)?.value;
      return value === null || value === undefined ? [] : [`${t(`app-${name}`)} : ${w.value(String(value))}`.replace(" :", w.lang === "fr" ? " :" : ":")];
    });
    return `${t(`app-on-${app}`)} – ${parts.join(", ") || t("app-untouched")}`;
  };
  return (
    <>
      <h2>{t("tv-step-apps")}</h2>
      <p>{t("apps-text")}</p>
      <ul class="rows card">
        {all.map((o) => (
          <li key={o.key}>
            <span class="grow">{o.name}{o.p.apps ? (["tv", "mobile"] as const).map((app) => <small key={app}>{now(o.p, app)}</small>) : <small>{t("home-none")}</small>}</span>
            <select aria-label={t("app-preset-of", { name: o.name })} disabled={!o.p.apps} value={presets[o.key] ?? ""} onChange={(e) => setPresets((old) => ({ ...old, [o.key]: e.currentTarget.value as AppPreset | "" }))}>
              <option value="">{t("app-preset-none")}</option>
              {(isKids(o.target) ? (["french-child"] as const) : (["french", "french-child", "english-dub"] as const)).map((x) => <option key={x} value={x}>{t(`app-preset-${x}`)}</option>)}
            </select>
          </li>
        ))}
      </ul>
      <fieldset class="checks"><legend>{t("apps-where")}</legend>{(["tv", "mobile"] as const).map((x) => <Check key={x} label={t(`app-on-${x}`)} checked={apps[x]} onValue={(v) => setApps({ ...apps, [x]: v })} />)}</fieldset>
      <p class="quiet">{t("apps-note")}</p>
      <div class="actions bar">
        <button type="button" class="primary" disabled={!chosen.length || !on.length} onClick={() => onOrder({ do: "apps", targets: chosen.map((o) => o.target), preset: Object.fromEntries(chosen.map((o) => [o.key, presets[o.key] as AppPreset])), apps: on })}>{t("check-apply")}</button>
      </div>
    </>
  );
}
