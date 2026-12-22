import { useEffect, useState } from "preact/hooks";
import { type AccountView, api, type CollectionsInfo, type Lang, type Order, type ProfileView, type Target } from "./api.ts";
import type { Key } from "./i18n.ts";
import { Review } from "./plans.tsx";
import { Avatar, Check, Confirm, Problem, useAction, useLoad, useWords } from "./ui.tsx";

interface Setting {
  lang: Lang;
  region: string;
  details: boolean;
}
interface One extends Target {
  key: string;
  account: string;
  p: ProfileView;
}

export function Collections() {
  const { t, lang } = useWords();
  const info = useLoad(() => api<CollectionsInfo>("GET", "/admin/collections"));
  const accounts = useLoad((again) => api<AccountView[]>("GET", again ? "/accounts?fresh=1" : "/accounts"));
  const a = useAction();
  const [who, setWho] = useState<ReadonlySet<string>>(new Set());
  const [what, setWhat] = useState<ReadonlySet<string>>(new Set());
  const [order, setOrder] = useState<Order | null>(null);
  const [rotating, setRotating] = useState<One | null>(null);
  const [missing, setMissing] = useState<{ locale: string; names: string[] }[]>([]);

  const all: One[] = (accounts.data ?? []).flatMap((x) => x.profiles.map((p) => ({ key: `${x.id}/${p.index}`, linkId: x.id, profile: p.index, account: x.label, p })));
  const settingOf = (o: Target): Setting => info.data?.locales.find((l) => l.linkId === o.linkId && l.profile === o.profile) ?? { lang: "fr", region: "FR", details: false };
  const has = (o: One) => o.p.collections?.flatMap((c) => c.preset ?? []) ?? [];
  const chosen = all.filter((o) => who.has(o.key));

  const flip = (set: ReadonlySet<string>, x: string) => {
    const next = new Set(set);
    if (!next.delete(x)) next.add(x);
    return next;
  };
  const choose = (o: One) => {
    const next = flip(who, o.key);
    setWho((old) => flip(old, o.key));
    // The first profile chosen shows what it has, so applying does not take away what was there.
    if (next.size === 1 && !who.size) setWhat(new Set(has(o)));
    else if (next.has(o.key)) setWhat((old) => new Set([...old, ...has(o)]));
  };
  const save = (o: One, change: Partial<Setting>) => {
    const { lang: l, region, details } = { ...settingOf(o), ...change };
    return a.run(async () => {
      await api("PUT", `/admin/locales/${o.linkId}/${o.profile}`, { lang: l, region, details });
      await info.reload();
    });
  };

  // What these languages cannot have, asked once per language.
  const wanted = [...new Set(chosen.map((o) => `${settingOf(o).lang}-${settingOf(o).region}`))].sort().join(" ");
  useEffect(() => {
    if (!wanted || !info.data?.ready) return setMissing([]);
    let stale = false;
    Promise.all(wanted.split(" ").map(async (locale) => ({ locale, names: (await api<{ id: string; leftOut: string[] }[]>("GET", `/admin/collections/check?locale=${locale}`)).filter((x) => what.has(x.id)).flatMap((x) => x.leftOut) })))
      .then((r) => !stale && setMissing(r.filter((x) => x.names.length)), () => !stale && setMissing([]));
    return () => void (stale = true);
  }, [wanted, what, info.data?.ready]);

  if (info.data && !info.data.ready) {
    return <main><header class="page"><h1>{t("nav-collections")}</h1></header><div class="empty"><h2>{t("no-tmdb-title")}</h2><p>{t("no-tmdb-text")}</p></div></main>;
  }
  const names = (ids: readonly string[]) => ids.map((id) => info.data?.presets.find((p) => p.id === id)?.title[lang] ?? id).join(", ");
  return (
    <main>
      <header class="page"><h1>{t("nav-collections")}</h1></header>
      <p>{t("collections-text")}</p>
      <Problem code={info.error ?? accounts.error ?? a.error} retry={info.error ? info.reload : accounts.error ? accounts.reload : undefined} />
      {(!info.data || !accounts.data) && !info.error && !accounts.error && <p role="status">{t("loading")}</p>}
      {accounts.data && !all.length && <p class="quiet">{t("assign-empty")}</p>}
      {info.data && !!all.length && (
        <>
          <h2>{t("choose-profiles")}</h2>
          <ul class="rows card">
            {all.map((o) => {
              const s = settingOf(o);
              const name = `${o.account} · ${o.p.name}`;
              return (
                <li key={o.key}>
                  <label class="check grow">
                    <input type="checkbox" checked={who.has(o.key)} onChange={() => choose(o)} />
                    <Avatar name={o.p.name} color={o.p.color} image={o.p.avatar} />
                    <span>{name}<small>{has(o).length ? t("has-now", { list: names(has(o)) }) : t("has-none")}</small></span>
                  </label>
                  {who.has(o.key) && (
                    <div class="settings">
                      <select aria-label={t("language-of", { name })} value={s.lang} onChange={(e) => save(o, { lang: e.currentTarget.value as Lang })}><option value="fr">Français</option><option value="en">English</option></select>
                      <select aria-label={t("region-of", { name })} value={s.region} onChange={(e) => save(o, { region: e.currentTarget.value })}>{info.data!.regions.map((r) => <option key={r} value={r}>{t(`region-${r}` as Key)}</option>)}</select>
                      {!o.p.sharesAddons && <Check label={t("details")} checked={s.details} onValue={(details) => void save(o, { details })} />}
                      {!!has(o).length && !o.p.sharesAddons && <button type="button" class="text" onClick={() => setRotating(o)}>{t("new-address")}</button>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p class="quiet"><strong>{t("details")}</strong> {t("details-hint")}</p>
          <h2>{t("choose-collections")}</h2>
          <ul class="presets">
            {info.data.presets.map((p) => (
              <li key={p.id}>
                <label>
                  <input type="checkbox" checked={what.has(p.id)} onChange={() => setWhat((old) => flip(old, p.id))} />
                  <span><strong>{p.title[lang]}</strong><small>{p.about[lang]}</small></span>
                  <span class="emoji" aria-hidden="true">{p.emoji.join(" ")}</span>
                </label>
              </li>
            ))}
          </ul>
          {!!missing.length && <div class="note-box">{missing.map((m) => <p key={m.locale}>{t("left-out", { locale: m.locale, list: m.names.join(", ") })}</p>)}<small>{t("left-out-text")}</small></div>}
          <div class="actions bar">
            <span class="quiet">{t("take-away-note")}</span>
            <button type="button" class="primary" disabled={!chosen.length || a.busy} onClick={() => setOrder({ do: "collections", targets: chosen.map(({ linkId, profile }) => ({ linkId, profile })), presets: [...what] })}>{t("check-apply")}</button>
          </div>
        </>
      )}
      {order && <Review title={t("review-title")} order={order} onClose={() => setOrder(null)} onDone={accounts.reload} />}
      {rotating && <Confirm title={t("new-address")} text={t("new-address-text", { name: rotating.p.name })} action={t("new-address")} onClose={() => setRotating(null)} run={async () => {
        await api("POST", `/admin/addon/${rotating.linkId}/${rotating.profile}/rotate`, {});
        setOrder({ do: "collections", targets: [{ linkId: rotating.linkId, profile: rotating.profile }], presets: has(rotating) });
      }} />}
    </main>
  );
}
