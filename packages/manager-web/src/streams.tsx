import { useState } from "preact/hooks";
import { type AccountView, api, type Order, type StreamGive, type StreamLang, type StreamsView, type Target } from "./api.ts";
import { profileOptions, Review } from "./plans.tsx";
import { Choice, Dialog, Problem, Select, useAction, useLoad, useWords } from "./ui.tsx";

interface One extends Target {
  value: string;
  label: string;
}

/** For which app, in which language, and which other stream addon stays on; then the change is shown like any other. */
function SetUp({ one, kids, onClose, onPick }: { one: One; kids: boolean; onClose: () => void; onPick: (give: StreamGive, keep: string, lang: StreamLang | null) => void }) {
  const { t } = useWords();
  const view = useLoad(() => api<StreamsView>("GET", `/admin/streams/${one.linkId}/${one.profile}`));
  const v = view.data;
  const [picked, setPicked] = useState<string | null>(null);
  const [chosen, setLang] = useState<StreamLang | null>(null);
  const [app, setApp] = useState<StreamGive | null>(null);
  const a = useAction();
  const lang = chosen ?? v?.lang ?? "fr";
  const go = () => a.run(async () => {
    const changed = lang !== v?.lang;
    if (changed) await api("PUT", `/admin/streams/${one.linkId}/${one.profile}`, { lang });
    onPick(give, keep, changed ? lang : null);
  });
  const keep = picked ?? v?.addons.find((a) => a.enabled)?.id ?? "";
  // What comes from profile 1 is not this one's to be given; with both lists from there, nothing is left to choose.
  const gives = (["addon", "plugin", "both"] as const).filter((x) => (x === "addon" || !v?.sharesPlugins) && (x === "plugin" || !v?.sharesAddons));
  const give = app ?? v?.has ?? gives.find((x) => x === "plugin") ?? "addon";
  return (
    <Dialog title={`${t("streams")} · ${one.label}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
        {view.busy && <p role="status">{t("streams-reading")}</p>}
        {v && !view.busy && (
          <>
            {!!gives.length && <Choice legend={t("streams-app")} value={give} onValue={setApp} options={gives.map((x) => ({ value: x, label: t(`streams-app-${x}`), text: t(`streams-app-${x}-text`) }))} />}
            {!!gives.length && v.sharesPlugins && <p>{t("streams-plugins-1")}</p>}
            {!!gives.length && <Select label={t("streams-lang")} value={lang} onValue={setLang} options={(["fr", "bilingual", "en"] as const).map((l) => ({ value: l, label: t(`streams-lang-${l}`) }))} />}
            {!gives.length ? <p class="problem">{t("error-streams-shares")}</p>
              : v.sharesAddons ? <p>{t("streams-addons-1")}</p>
              : v.addons.length ? <Choice legend={t("streams-backup")} value={keep} onValue={setPicked} options={[...v.addons.map((a) => ({ value: a.id, label: a.name, text: `${a.host}${a.enabled ? "" : ` · ${t("off")}`}` })), { value: "", label: t("streams-no-backup"), text: t("streams-no-backup-text") }]} />
              : <p>{t("streams-none-found")}</p>}
            {!!v.silent.length && <p class="quiet">{t("streams-silent", { list: v.silent.join(", ") })}</p>}
            {kids && <p>{t("streams-kids")}</p>}
          </>
        )}
        <Problem code={a.error ?? view.error} retry={view.error ? view.reload : undefined} />
        <div class="actions">
          <button type="button" onClick={onClose}>{t("cancel")}</button>
          <button class="primary" disabled={!v || view.busy || a.busy || !gives.length}>{t("continue")}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function Streams({ accounts, kids, onDone }: { accounts: readonly AccountView[]; kids: readonly Target[]; onDone: () => void }) {
  const { t } = useWords();
  const info = useLoad(() => api<{ ready: boolean; setUp: Target[] }>("GET", "/admin/streams"));
  const [one, setOne] = useState<One | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  /** The language just saved, to say so beside what else would change. */
  const [saved, setSaved] = useState<StreamLang | null>(null);
  const has = (list: readonly Target[] | undefined, o: Target) => list?.some((x) => x.linkId === o.linkId && x.profile === o.profile) ?? false;
  const target = ({ linkId, profile }: Target) => ({ linkId, profile });
  return (
    <>
      <h2>{t("tv-step-streams")}</h2>
      <p>{t("streams-text")}</p>
      <Problem code={info.error} retry={info.error ? info.reload : undefined} />
      {info.data && !info.data.ready && <p class="quiet">{t("streams-not-ready")}</p>}
      {info.data?.ready && (
        <ul class="rows card">
          {profileOptions(accounts).map((o) => {
            const isSetUp = has(info.data?.setUp, o);
            return (
              <li key={o.value}>
                <span class="grow">{o.label}<small>{t(isSetUp ? "tv-is-set-up" : "tv-not-set-up")}</small></span>
                {isSetUp && <button type="button" aria-label={`${t("streams-remove")} · ${o.label}`} onClick={() => { setSaved(null); setOrder({ do: "streams", targets: [target(o)], give: {}, keep: {}, remove: true }); }}>{t("streams-remove")}</button>}
                <button type="button" aria-label={`${t(isSetUp ? "streams-change" : "streams-set-up")} · ${o.label}`} onClick={() => setOne(o)}>{t(isSetUp ? "streams-change" : "streams-set-up")}</button>
              </li>
            );
          })}
        </ul>
      )}
      {one && <SetUp one={one} kids={has(kids, one)} onClose={() => setOne(null)} onPick={(give, keep, lang) => { setSaved(lang); setOrder({ do: "streams", targets: [target(one)], give: { [one.value]: give }, keep: { [one.value]: keep }, remove: false }); setOne(null); }} />}
      {order && <Review title={t("review-title")} note={order.do === "streams" && order.remove ? t("streams-remove-text") : saved ? t("streams-lang-saved", { lang: t(`streams-lang-${saved}`) }) : undefined} order={order} onClose={() => setOrder(null)} onDone={() => { void info.reload(); onDone(); }} />}
    </>
  );
}
