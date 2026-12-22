import { useState } from "preact/hooks";
import { type AccountView, api, type CollectionsInfo, type Mode, type RuleView, type Scope, type Tag } from "./api.ts";
import { profileOptions, Review } from "./plans.tsx";
import { Check, Choice, Confirm, Dialog, Field, Problem, Select, useAction, useLoad, useWords } from "./ui.tsx";

const TAGS: readonly Tag[] = ["adults", "kids", "fr", "en"];
const MODES: readonly Mode[] = ["suggest", "enforce", "off"];
const SERVICES = [
  ["mdblist", "MDBList"], ["tmdb", "TMDB"], ["introdb", "IntroDB"], ["animeskip", "Anime Skip"],
  ["debrid:torbox", "TorBox"], ["debrid:premiumize", "Premiumize"], ["debrid:realdebrid", "Real-Debrid"],
].map(([value, label]) => ({ value, label }));

interface Data {
  rules: RuleView[];
  tags: { linkId: string; profile: number; tag: Tag }[];
}

function AddRule({ accounts, info, onClose, onAdded }: { accounts: readonly AccountView[]; info: CollectionsInfo | null; onClose: () => void; onAdded: () => void }) {
  const { t, lang } = useWords();
  const a = useAction();
  const profiles = profileOptions(accounts);
  const [preset, setPreset] = useState(info?.presets[0]?.id ?? "");
  const [kind, setKind] = useState<RuleView["kind"]>("addon");
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [want, setWant] = useState<"required" | "blocked">("required");
  const [top, setTop] = useState(false);
  const [provider, setProvider] = useState(SERVICES[0].value);
  const [value, setValue] = useState("");
  const [addons, setAddons] = useState(true);
  const [plugins, setPlugins] = useState(true);
  const [whom, setWhom] = useState<Scope["type"]>("family");
  const [tag, setTag] = useState<Tag>("kids");
  const [profile, setProfile] = useState(profiles[0]?.value ?? "");
  const [mode, setMode] = useState<Mode>("suggest");
  const save = async () => {
    const one = profiles.find((p) => p.value === profile);
    const scope: Scope = whom === "group" ? { type: "group", tag } : whom === "profile" && one ? { type: "profile", linkId: one.linkId, profile: one.profile } : { type: "family" };
    const body = kind === "key" ? { provider, value } : kind === "sharing" ? { addons, plugins } : kind === "collection" ? { preset, want } : { url, name, want, top };
    if (await a.run(() => api("POST", "/admin/rules", { kind, scope, mode, ...body }))) onAdded();
  };
  return (
    <Dialog title={t("add-rule")} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Select label={t("rule-about")} value={kind} onValue={setKind} options={(["addon", "plugin", ...(info?.ready ? ["collection" as const] : []), "key", "sharing"] as const).map((k) => ({ value: k, label: t(`kind-${k}`) }))} />
        {(kind === "addon" || kind === "plugin") && (
          <>
            <Field label={t("address")} hint={t("address-hint")} value={url} onValue={setUrl} autocomplete="off" />
            <Field label={t("name-optional")} value={name} onValue={setName} maxLength={80} optional />
            <Choice legend={t("want")} value={want} onValue={setWant} options={[{ value: "required", label: t("want-required") }, { value: "blocked", label: t("want-blocked") }]} />
            {want === "required" && <Check label={t("at-top")} checked={top} onValue={setTop} />}
          </>
        )}
        {kind === "collection" && info && (
          <>
            <Select label={t("kind-collection")} value={preset} onValue={setPreset} options={info.presets.map((p) => ({ value: p.id, label: p.title[lang] }))} />
            <Choice legend={t("want")} value={want} onValue={setWant} options={[{ value: "required", label: t("want-required") }, { value: "blocked", label: t("want-blocked") }]} />
            <p class="quiet">{t("collection-language")}</p>
          </>
        )}
        {kind === "key" && (
          <>
            <Select label={t("service")} value={provider} onValue={setProvider} options={SERVICES} />
            <Field label={t("key")} hint={t("key-hint")} type="password" autocomplete="off" value={value} onValue={setValue} />
          </>
        )}
        {kind === "sharing" && <div class="checks"><Check label={t("share-addons")} checked={addons} onValue={setAddons} /><Check label={t("share-plugins")} checked={plugins} onValue={setPlugins} /></div>}
        <Select label={t("for-whom")} value={whom} onValue={setWhom} options={(["family", "group", ...(profiles.length ? ["profile" as const] : [])] as const).map((k) => ({ value: k, label: t(`scope-${k}`) }))} />
        {whom === "group" && <Select label={t("group")} value={tag} onValue={setTag} options={TAGS.map((k) => ({ value: k, label: t(`tag-${k}`) }))} />}
        {whom === "profile" && <Select label={t("scope-profile")} value={profile} onValue={setProfile} options={profiles} />}
        <Choice legend={t("mode")} value={mode} onValue={setMode} options={MODES.map((m) => ({ value: m, label: t(`mode-${m}`), text: t(`mode-${m}-text`) }))} />
        <Problem code={a.error} />
        <div class="actions">
          <button type="button" onClick={onClose}>{t("cancel")}</button>
          <button class="primary" disabled={a.busy}>{t("add-rule")}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function Rules() {
  const { t, lang } = useWords();
  const list = useLoad(() => api<Data>("GET", "/admin/rules"));
  const info = useLoad(() => api<CollectionsInfo>("GET", "/admin/collections"));
  const accounts = useLoad(() => api<AccountView[]>("GET", "/accounts"));
  const a = useAction();
  const [open, setOpen] = useState<"add" | "check" | null>(null);
  const [doomed, setDoomed] = useState<RuleView | null>(null);
  const profiles = profileOptions(accounts.data ?? []);
  const change = (f: () => Promise<unknown>) => a.run(async () => { await f(); await list.reload(); });

  const text = (r: RuleView) => {
    if (r.kind === "key") return t("rule-key", { name: SERVICES.find((s) => s.value === r.name)?.label ?? r.name });
    if (r.kind === "collection") return t(r.want === "blocked" ? "rule-collection-blocked" : "rule-collection", { name: info.data?.presets.find((p) => p.id === r.name)?.title[lang] ?? r.name });
    if (r.kind === "sharing") return t(r.addons ? (r.plugins ? "rule-sharing-both" : "rule-sharing-addons") : r.plugins ? "rule-sharing-plugins" : "rule-sharing-none");
    return `${t(r.want === "blocked" ? "rule-blocked" : "rule-required", { name: r.name })}${r.top ? ` (${t("rule-top")})` : ""}`;
  };
  const whom = (s: Scope) => (s.type === "family" ? t("scope-family") : s.type === "group" ? t(`tag-${s.tag}`) : (profiles.find((p) => p.linkId === s.linkId && p.profile === s.profile)?.label ?? t("profile", { n: s.profile })));
  const tagged = (linkId: string, profile: number) => new Set(list.data?.tags.filter((x) => x.linkId === linkId && x.profile === profile).map((x) => x.tag));

  return (
    <main>
      <header class="page">
        <h1>{t("rules")}</h1>
        {!!list.data?.rules.length && <button type="button" onClick={() => setOpen("check")}>{t("check-now")}</button>}
        <button type="button" class="primary" onClick={() => setOpen("add")}>{t("add-rule")}</button>
      </header>
      <p>{t("rules-text")}</p>
      <Problem code={list.error ?? a.error} retry={list.error ? list.reload : undefined} />
      {!list.data && !list.error && <p role="status">{t("loading")}</p>}
      {list.data && !list.data.rules.length && <div class="empty"><h2>{t("no-rules")}</h2><p>{t("no-rules-text")}</p></div>}
      {!!list.data?.rules.length && (
        <ul class="rows card">
          {list.data.rules.map((r) => (
            <li key={r.id} class={r.mode === "off" ? "is-off" : ""}>
              <span>{text(r)}<small>{whom(r.scope)}{r.kind !== "sharing" && ` · ${t(`kind-${r.kind}`)}`}{r.host && r.host !== r.name && ` · ${r.host}`}</small></span>
              <select aria-label={`${t("mode")} · ${text(r)}`} value={r.mode} disabled={a.busy} onChange={(e) => change(() => api("PATCH", `/admin/rules/${r.id}`, { mode: e.currentTarget.value }))}>
                {MODES.map((m) => <option key={m} value={m}>{t(`mode-${m}`)}</option>)}
              </select>
              <button type="button" onClick={() => setDoomed(r)}>{t("delete")}</button>
            </li>
          ))}
        </ul>
      )}
      {!!profiles.length && list.data && (
        <>
          <h2>{t("groups")}</h2>
          <p>{t("groups-text")}</p>
          <ul class="rows card">
            {profiles.map((p) => {
              const mine = tagged(p.linkId, p.profile);
              return (
                <li key={p.value}>
                  <span>{p.label}</span>
                  <div class="tags" role="group" aria-label={p.label}>
                    {TAGS.map((tag) => (
                      <Check key={tag} label={t(`tag-${tag}`)} checked={mine.has(tag)} onValue={(on) => {
                        if (on) mine.add(tag);
                        else mine.delete(tag);
                        void change(() => api("PUT", `/admin/tags/${p.linkId}/${p.profile}`, { tags: [...mine] }));
                      }} />
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {open === "add" && <AddRule accounts={accounts.data ?? []} info={info.data} onClose={() => setOpen(null)} onAdded={() => { setOpen(null); void list.reload(); }} />}
      {open === "check" && <Review title={t("review-title")} order={{ do: "rules" }} onClose={() => setOpen(null)} onDone={accounts.reload} />}
      {doomed && <Confirm title={t("delete")} text={t("delete-rule")} action={t("delete")} onClose={() => setDoomed(null)} run={async () => { await api("DELETE", `/admin/rules/${doomed.id}`); await list.reload(); }} />}
    </main>
  );
}
