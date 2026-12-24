import { useId, useState } from "preact/hooks";
// By path, not from the package: the browser needs nothing else of it.
import { readSubscriptions } from "@secretary/youtube/src/subscriptions.ts";
import { api, type Channel, type Order, type Subscription, type YoutubeView } from "./api.ts";
import { Review } from "./plans.tsx";
import { Avatar, Dialog, Field, Problem, Select, useAction, useLoad, useWords } from "./ui.tsx";

const keyOf = (v: YoutubeView) => `${v.linkId}/${v.profile}`;
/** As many as the server looks up in one call. */
const AT_ONCE = 25;
const SHOWN = 6;

const byName = (a: Subscription, b: Subscription) => a.name.localeCompare(b.name);

/** A profile's list, changed here first; the usual check then shows it before anything is written. */
function Edit({ one, others, onClose, onOrder }: { one: YoutubeView; others: readonly YoutubeView[]; onClose: () => void; onOrder: (o: Order) => void }) {
  const { t } = useWords();
  const [list, setList] = useState<readonly Subscription[]>(() => [...one.channels].sort(byName));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Channel[] | null>(null);
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const look = useAction();
  const bring = useAction();
  const paste = useId();
  const has = (id: string) => list.some((c) => c.id === id);

  /** Puts these in the list and says how many were new. */
  const add = (more: readonly Subscription[]): string => {
    const fresh = more.filter((c, i) => !has(c.id) && more.findIndex((x) => x.id === c.id) === i);
    if (fresh.length) setList([...list, ...fresh].sort(byName));
    return fresh.length ? t("yt-new", { n: fresh.length }) : t("yt-new-none");
  };
  const search = () => look.run(async () => {
    setResults(null);
    setResults(await api<Channel[]>("GET", `/youtube/search?q=${encodeURIComponent(query.trim())}`));
  });
  const take = (raw: string) => bring.run(async () => {
    setSaid("");
    const { channels, ask, unread } = readSubscriptions(raw);
    // A bare id has no name yet: YouTube is asked for it, as for an @name.
    const named = channels.filter((c) => c.name !== c.id);
    const links = [...channels.filter((c) => c.name === c.id && !has(c.id)).map((c) => c.id), ...ask];
    const missing: string[] = [];
    if (links.length) setSaid(t("yt-finding"));
    for (let i = 0; i < links.length; i += AT_ONCE) {
      const found = await api<{ channels: Subscription[]; missing: string[] }>("POST", "/youtube/find", { links: links.slice(i, i + AT_ONCE) });
      named.push(...found.channels);
      missing.push(...found.missing);
    }
    setSaid([add(named), missing.length && t("yt-missing", { list: missing.map((m) => m.replace("https://www.youtube.com/", "")).join(", ") }), unread && t("yt-unread", { n: unread })].filter(Boolean).join(" "));
    setText("");
  }).then((ok) => { if (!ok) setSaid(""); });
  const same = list.length === one.channels.length && one.channels.every((c) => has(c.id));

  return (
    <Dialog title={`${t("youtube")} · ${one.name}`} onClose={onClose}>
      <form class="inline" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <Field label={t("yt-search")} value={query} onValue={setQuery} maxLength={100} autocomplete="off" />
        <button disabled={look.busy || query.trim().length < 2}>{t("yt-go")}</button>
      </form>
      <Problem code={look.error} />
      {results && (results.length ? (
        <div class="scroll">
          <ul class="rows">
            {results.map((c) => (
              <li key={c.id}>
                <Avatar name={c.name} color="#8a6f5c" image={c.avatar} />
                <span class="tight">{c.name}<small>{[c.handle, c.subscribers].filter(Boolean).join(" · ")}</small></span>
                <button type="button" disabled={has(c.id)} aria-label={`${t("yt-add")} ${c.name}`} onClick={() => setSaid(add([{ id: c.id, name: c.name }]))}>{t(has(c.id) ? "yt-in-list" : "yt-add")}</button>
              </li>
            ))}
          </ul>
        </div>
      ) : <p role="status">{t("yt-no-results")}</p>)}

      <details class="more">
        <summary>{t("yt-file")} · {t("yt-paste")}</summary>
        <div>
          <div class="field">
            <label class="button">{t("yt-file")}<input class="hidden" type="file" accept=".csv,.json,.db,.opml,.xml,.txt" disabled={bring.busy} onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void file.text().then(take);
            }} /></label>
            <small>{t("yt-file-hint")}</small>
          </div>
          <div class="field">
            <label for={paste}>{t("yt-paste")}</label>
            <textarea id={paste} value={text} spellcheck={false} onInput={(e) => setText(e.currentTarget.value)} />
          </div>
          <div class="actions"><button type="button" disabled={bring.busy || !text.trim()} onClick={() => void take(text)}>{t("yt-paste-add")}</button></div>
          {!!others.length && <Select label={t("yt-other")} value="" options={[{ value: "", label: t("yt-other-none") }, ...others.map((o) => ({ value: keyOf(o), label: `${o.account} · ${o.name} (${o.channels.length})` }))]} onValue={(k) => { const from = others.find((o) => keyOf(o) === k); if (from) setSaid(add(from.channels)); }} />}
        </div>
      </details>
      <Problem code={bring.error} />
      <p role="status" class={said ? undefined : "hidden"}>{said}</p>

      <div class="actions bar">
        <strong>{t("yt-list", { n: list.length })}</strong>
        {list.length > 1 && <button type="button" class="text" onClick={() => setList([])}>{t("yt-remove-all")}</button>}
      </div>
      {!!list.length && (
        <div class="scroll">
          <ul class="rows">
            {list.map((c) => <li key={c.id}><span>{c.name}</span><button type="button" class="text" aria-label={t("yt-remove", { name: c.name })} onClick={() => setList(list.filter((x) => x.id !== c.id))}>{t("yt-remove", { name: "" }).trim()}</button></li>)}
          </ul>
        </div>
      )}
      <div class="actions">
        <button type="button" onClick={onClose}>{t("cancel")}</button>
        <button type="button" class="primary" disabled={same || bring.busy} onClick={() => onOrder({ do: "youtube", targets: [{ linkId: one.linkId, profile: one.profile }], channels: { [keyOf(one)]: [...list] } })}>{t("check-apply")}</button>
      </div>
    </Dialog>
  );
}

export function Youtube() {
  const { t } = useWords();
  const views = useLoad((again) => api<YoutubeView[]>("GET", again ? "/youtube?fresh=1" : "/youtube"));
  const [edit, setEdit] = useState<YoutubeView | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const all = views.data ?? [];
  const names = (list: readonly Subscription[]) => {
    const some = list.slice(0, SHOWN).map((c) => c.name).join(", ");
    return list.length > SHOWN ? t("yt-more", { list: some, n: list.length - SHOWN }) : some;
  };
  const count = (n: number) => (n ? (n === 1 ? t("yt-count-one") : t("yt-count", { n })) : t("yt-count-none"));
  return (
    <main>
      <header class="page"><h1>{t("youtube")}</h1></header>
      <p>{t("yt-text")}</p>
      <Problem code={views.error} retry={views.reload} />
      {!views.data && views.busy && <p role="status">{t("loading")}</p>}
      {views.data && !all.length && <p class="quiet">{t("yt-empty")}</p>}
      {!!all.length && (
        <ul class="rows card">
          {all.map((v) => (
            <li key={keyOf(v)}>
              <Avatar name={v.name} color={v.color} image={v.avatar} />
              <span>
                {v.account} · {v.name}
                {v.kids ? <small>{t("yt-kids")}</small> : v.state !== "ok" ? <small>{t(v.state === "none" ? "home-none" : "state-unreachable")}</small> : (
                  <>
                    <small>{count(v.channels.length)}{!!v.channels.length && ` · ${names(v.channels)}`}</small>
                    {!!v.added.length && <small>{t("yt-tv-added", { list: names(v.added) })}</small>}
                    {!!v.removed.length && <small>{t("yt-tv-removed", { list: names(v.removed) })}</small>}
                  </>
                )}
              </span>
              {!v.kids && <button type="button" disabled={v.state !== "ok"} aria-label={`${t("yt-edit")} · ${v.name}`} onClick={() => setEdit(v)}>{t("yt-edit")}</button>}
            </li>
          ))}
        </ul>
      )}
      {edit && <Edit one={edit} others={all.filter((v) => v !== edit && !!v.channels.length && !v.kids)} onClose={() => setEdit(null)} onOrder={(o) => { setEdit(null); setOrder(o); }} />}
      {order && <Review title={t("review-title")} order={order} onClose={() => setOrder(null)} onDone={() => void views.reload()} />}
    </main>
  );
}
