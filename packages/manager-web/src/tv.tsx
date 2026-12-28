import { useState } from "preact/hooks";
import type { HomeCard } from "@secretary/manager/src/home.ts";
import { Apps } from "./apps.tsx";
import { type AccountView, api, type CollectionsInfo, type HistoryView, type Kit, type Lang, type Order, type ProfileView, type Target } from "./api.ts";
import type { Key } from "./i18n.ts";
import { Review } from "./plans.tsx";
import { Streams } from "./streams.tsx";
import { Avatar, Check, Dialog, Field, Problem, useAction, useLoad, useWords } from "./ui.tsx";

interface One extends Target {
  key: string;
  name: string;
  p: ProfileView;
}

/** What the history would change, then exactly that. */
function HistoryDialog({ one, onClose }: { one: One; onClose: () => void }) {
  const { t } = useWords();
  const target = { linkId: one.linkId, profile: one.profile };
  const view = useLoad(() => api<HistoryView>("POST", "/admin/history/plan", { target }));
  const a = useAction();
  const [done, setDone] = useState(false);
  const list = (parts: HistoryView["parts"]) => (
    <ul class="rows">
      {parts.map((p) => <li key={p.part}><span><strong>{t(`history-${p.part}` as Key, { n: p.count })}</strong><small>{p.names.join(", ")}{p.more ? ` + ${p.more}` : ""}</small></span></li>)}
    </ul>
  );
  const told = (part: string) => part === "removed" || part === "unsure" || part === "stale";
  const writes = view.data?.parts.filter((p) => !told(p.part)) ?? [];
  const notes = view.data?.parts.filter((p) => told(p.part)) ?? [];
  if (done) {
    return (
      <Dialog title={t("outcome-title")} onClose={onClose}>
        <p role="status">{t("history-done")}</p>
        <div class="actions"><button type="button" class="primary" onClick={onClose}>{t("close")}</button></div>
      </Dialog>
    );
  }
  return (
    <Dialog title={`${t("history")} · ${one.name}`} onClose={onClose}>
      {view.busy && <p role="status">{t("history-reading")}</p>}
      {view.data && !view.busy && (
        <>
          {writes.length ? <>{list(writes)}<p class="quiet">{t("history-warning")}</p></> : <p>{t("history-same")}</p>}
          {!!notes.length && <><h3>{t("history-notes")}</h3>{list(notes)}</>}
        </>
      )}
      <Problem code={a.error ?? view.error} retry={view.error || a.error ? () => { a.clear(); void view.reload(); } : undefined} />
      <div class="actions">
        <button type="button" onClick={onClose}>{t(view.data?.token ? "cancel" : "close")}</button>
        {view.data?.token && <button type="button" class="primary" disabled={a.busy || view.busy} onClick={() => a.run(async () => { await api("POST", "/admin/history/apply", { target, token: view.data!.token }); setDone(true); })}>{t(a.busy ? "applying" : "apply")}</button>}
      </div>
    </Dialog>
  );
}

const CARDS = ["continue", "weather", "calendar", "recent", "cinema", "shows", "anime", "youtube", "home", "reminders", "apps"] as const satisfies readonly HomeCard[];

/** A switch for each card; what was changed is then shown and applied like any change, with the profile's language. */
function CardsDialog({ one, newLang, onClose, onOrder }: { one: One; newLang: boolean; onClose: () => void; onOrder: (o: Order) => void }) {
  const { t } = useWords();
  const shown = (k: HomeCard) => one.p.home?.cards[k] ?? true;
  const [now, setNow] = useState(() => Object.fromEntries(CARDS.map((k) => [k, shown(k)])) as Record<HomeCard, boolean>);
  const changed = CARDS.filter((k) => now[k] !== shown(k));
  return (
    <Dialog title={`${t("home")} · ${one.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onOrder({ do: "home", targets: [{ linkId: one.linkId, profile: one.profile }], cards: { [one.key]: Object.fromEntries(changed.map((k) => [k, now[k]])) } }); }}>
        <fieldset class="checks"><legend>{t("home-cards")}</legend>{CARDS.map((k) => <Check key={k} label={t(`card-${k}`)} checked={now[k]} onValue={(on) => setNow({ ...now, [k]: on })} />)}</fieldset>
        <div class="actions">
          <button type="button" onClick={onClose}>{t("cancel")}</button>
          <button class="primary" disabled={!changed.length && !newLang}>{t("check-apply")}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function Tv() {
  const { t } = useWords();
  const tv = useLoad(() => api<{ ready: boolean; setUp: (Target & { kit: Kit })[]; kids: Target[] }>("GET", "/admin/tv"));
  const info = useLoad(() => api<CollectionsInfo>("GET", "/admin/collections"));
  const accounts = useLoad((again) => api<AccountView[]>("GET", again ? "/accounts?fresh=1" : "/accounts"));
  const a = useAction();
  const [who, setWho] = useState<ReadonlySet<string>>(new Set());
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [kits, setKits] = useState<Record<string, Kit>>({});
  const [off, setOff] = useState(true);
  const [order, setOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<One | null>(null);
  const [cards, setCards] = useState<One | null>(null);

  const all: One[] = (accounts.data ?? []).flatMap((x) => x.profiles.map((p) => ({ key: `${x.id}/${p.index}`, linkId: x.id, profile: p.index, name: `${x.label} · ${p.name}`, p })));
  const same = (x: Target) => (y: Target) => x.linkId === y.linkId && x.profile === y.profile;
  const isSetUp = (o: One) => tv.data?.setUp.some(same(o)) || (o.p.sharesAddons && tv.data?.setUp.some(same({ linkId: o.linkId, profile: 1 })));
  const isKids = (o: One) => tv.data?.kids.some(same(o)) ?? false;
  const kitOf = (o: One): Kit => kits[o.key] ?? tv.data?.setUp.find(same(o))?.kit ?? "anime";
  const hasKey = (o: One) => o.p.keys?.includes("mdblist") ?? false;
  const localeOf = (o: Target) => info.data?.locales.find(same(o)) ?? { lang: "fr" as Lang, region: "FR", details: false };
  const save = (o: One, change: { lang?: Lang; region?: string }) => a.run(async () => {
    const { lang, region, details } = { ...localeOf(o), ...change };
    await api("PUT", `/admin/locales/${o.linkId}/${o.profile}`, { lang, region, details });
    await info.reload();
  });
  const chosen = all.filter((o) => who.has(o.key));
  const flip = (k: string) => setWho((old) => {
    const next = new Set(old);
    if (!next.delete(k)) next.add(k);
    return next;
  });
  const start = () => setOrder({ do: "tv", targets: chosen.map(({ linkId, profile }) => ({ linkId, profile })), off, mdblist: Object.fromEntries(chosen.flatMap((o) => (keys[o.key]?.trim() ? [[o.key, keys[o.key].trim()]] : []))), kit: Object.fromEntries(chosen.map((o) => [o.key, kitOf(o)])) });

  const problem = tv.error ?? info.error ?? accounts.error;
  const streams = accounts.data && !!all.length && <Streams accounts={accounts.data} kids={tv.data?.kids ?? []} onDone={() => void accounts.reload()} />;
  /** The TV was told another language than the one the profile has now. One never told is not worth a notice. */
  const newLang = (o: One) => !!o.p.home?.lang && o.p.home.lang !== localeOf(o).lang;
  const homeLine = (o: One) => {
    if (!o.p.home) return t("home-none");
    if (isKids(o) !== o.p.home.kids) return t("home-again");
    if (isKids(o)) {
      const open = all.filter((x) => x.linkId === o.linkId && x.key !== o.key && !isKids(x) && !x.p.locked).map((x) => x.p.name);
      return `${t("home-kids")}${open.length ? `. ${t("home-no-pin", { names: open.join(", ") })}` : ""}`;
    }
    const off = CARDS.filter((k) => o.p.home!.cards[k] === false).map((k) => t(`card-${k}`));
    return `${off.length ? t("home-hidden", { list: off.join(", ") }) : t("home-all")}${newLang(o) ? `. ${t("home-lang-again")}` : ""}`;
  };
  const home = tv.data && !!all.length && (
    <>
      <h2>{t("tv-step-home")}</h2>
      <p>{t("tv-home-text")}</p>
      <ul class="rows card">
        {all.map((o) => (
          <li key={o.key}>
            <span class="grow">{o.name}<small>{homeLine(o)}</small></span>
            {!isKids(o) && <button type="button" disabled={!o.p.home} aria-label={`${t("home-cards")} · ${o.name}`} onClick={() => setCards(o)}>{t("home-cards")}</button>}
          </li>
        ))}
      </ul>
      {cards && <CardsDialog one={cards} newLang={cards.p.home?.lang !== localeOf(cards).lang} onClose={() => setCards(null)} onOrder={(o) => { setCards(null); setOrder(o); }} />}
    </>
  );
  const apps = tv.data && accounts.data && !!all.length && <Apps accounts={accounts.data} kids={tv.data.kids} onOrder={setOrder} />;
  const review = order && <Review title={t("review-title")} order={order} onClose={() => setOrder(null)} onDone={() => { setKeys({}); void accounts.reload(); void tv.reload(); }} />;
  // The streams and home steps stand on their own.
  if (tv.data && !tv.data.ready) return <main><header class="page"><h1>{t("nav-tv")}</h1></header><div class="empty"><h2>{t("no-edge-title")}</h2><p>{t("no-edge-text")}</p></div>{streams}{home}{apps}{review}</main>;
  return (
    <main>
      <header class="page"><h1>{t("nav-tv")}</h1></header>
      <p>{t("tv-text")}</p>
      <Problem code={a.error ?? problem} retry={problem ? () => { void tv.reload(); void info.reload(); void accounts.reload(); } : undefined} />
      {(!tv.data || !info.data || !accounts.data) && !problem && <p role="status">{t("loading")}</p>}
      {accounts.data && !all.length && <p class="quiet">{t("assign-empty")}</p>}
      {tv.data && info.data && !!all.length && (
        <>
          <h2>{t("tv-step-lists")}</h2>
          <ul class="rows card">
            {all.map((o) => (
              <li key={o.key}>
                <label class="check grow">
                  <input type="checkbox" checked={who.has(o.key)} onChange={() => flip(o.key)} />
                  <Avatar name={o.p.name} color={o.p.color} image={o.p.avatar} />
                  <span>{o.name}<small>{t(isSetUp(o) ? "tv-is-set-up" : "tv-not-set-up")}{o.p.sharesAddons && ` · ${t("tv-through-1")}`}{isKids(o) && ` · ${t("tv-kids")}`}</small></span>
                </label>
                {who.has(o.key) && !o.p.sharesAddons && (
                  <div class="settings">
                    {!isKids(o) && <select aria-label={t("kit-of", { name: o.name })} value={kitOf(o)} onChange={(e) => setKits((old) => ({ ...old, [o.key]: e.currentTarget.value as Kit }))}>{(["anime", "films", "balanced", "general"] as const).map((k) => <option key={k} value={k}>{t(`kit-${k}`)}</option>)}</select>}
                    <select aria-label={t("language-of", { name: o.name })} value={localeOf(o).lang} onChange={(e) => save(o, { lang: e.currentTarget.value as Lang })}><option value="fr">Français</option><option value="en">English</option></select>
                    <select aria-label={t("region-of", { name: o.name })} value={localeOf(o).region} onChange={(e) => save(o, { region: e.currentTarget.value })}>{info.data!.regions.map((r) => <option key={r} value={r}>{t(`region-${r}` as Key)}</option>)}</select>
                    {!hasKey(o) && <Field label={t("mdblist-key")} hint={t("mdblist-key-hint")} optional value={keys[o.key] ?? ""} onValue={(v) => setKeys((old) => ({ ...old, [o.key]: v }))} autocomplete="off" />}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Check label={t("tv-off")} checked={off} onValue={setOff} />
          <p class="quiet">{t("tv-off-text")}</p>
          <div class="actions bar">
            <span class="quiet">{t("tv-note")}</span>
            <button type="button" class="primary" disabled={!chosen.length || a.busy} onClick={start}>{t("check-apply")}</button>
          </div>

          {streams}

          <h2>{t("tv-step-history")}</h2>
          <p>{t("history-text")}</p>
          <ul class="rows card">
            {all.map((o) => (
              <li key={o.key}>
                <span class="grow">{o.name}{!hasKey(o) && <small>{t("history-needs-key")}</small>}</span>
                <button type="button" disabled={!hasKey(o)} aria-label={`${t("history-check")} · ${o.name}`} onClick={() => setHistory(o)}>{t("history-check")}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {home}
      {apps}
      {review}
      {history && <HistoryDialog one={history} onClose={() => setHistory(null)} />}
    </main>
  );
}
