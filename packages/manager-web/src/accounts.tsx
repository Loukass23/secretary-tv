import { useEffect, useState } from "preact/hooks";
import { type AccountView, api, type Backup, type Member, type PendingState, type ProfileView, type SourceView } from "./api.ts";
import type { Key } from "./i18n.ts";
import { CopyDialog, LookDialog, Review } from "./plans.tsx";
import { Avatar, Confirm, CopyLink, Dialog, Field, Problem, QrCode, useAction, useLoad, useWords } from "./ui.tsx";

function Sources({ title, list, shared }: { title: string; list: SourceView[] | null; shared?: boolean }) {
  const { t } = useWords();
  return (
    <section>
      <h4>{title}</h4>
      {shared ? <p class="quiet">{t("shared-with-1")}</p> : !list ? <p class="quiet">{t("unknown")}</p> : !list.length ? <p class="quiet">{t("none")}</p> : (
        <ul>
          {list.map((s, i) => (
            <li key={i} class={s.enabled ? "" : "is-off"}>
              {s.name}{!s.enabled && ` (${t("off")})`}
              {s.host !== s.name && <small>{s.host}</small>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Profile({ p, onLook, onSuggest }: { p: ProfileView; onLook: () => void; onSuggest: () => void }) {
  const w = useWords();
  const { t } = w;
  const facts: [Key, string][] = [
    ["addons", p.sharesAddons ? t("profile", { n: 1 }) : p.addons ? w.number(p.addons.length) : "–"],
    ["plugins", p.sharesPlugins ? t("profile", { n: 1 }) : p.plugins ? w.number(p.plugins.length) : "–"],
    ["collections", p.collections ? w.number(p.collections.length) : "–"],
    ["library", p.counts ? w.number(p.counts.library) : "–"],
    ["in-progress", p.counts ? w.number(p.counts.inProgress) : "–"],
    ["watched", p.counts ? w.number(p.counts.watched) : "–"],
  ];
  return (
    <details class="profile">
      <summary>
        <Avatar name={p.name} color={p.color} image={p.avatar} />
        <span class="profile-name">
          <strong>{p.name}</strong>
          <small>{t("profile", { n: p.index })}{p.locked && ` · ${t("pin")}`}</small>
        </span>
        <dl>
          {facts.map(([k, v]) => <div key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>)}
        </dl>
      </summary>
      <div class="profile-more">
        <Sources title={t("addons")} list={p.addons} shared={p.sharesAddons} />
        <Sources title={t("plugins")} list={p.plugins} shared={p.sharesPlugins} />
        <section>
          <h4>{t("collections")}</h4>
          {!p.collections ? <p class="quiet">{t("unknown")}</p> : !p.collections.length ? <p class="quiet">{t("none")}</p> : (
            <ul>{p.collections.map((c, i) => <li key={i}>{c.title}<small>{c.folders === 1 ? t("folder") : t("folders", { n: c.folders })}</small></li>)}</ul>
          )}
        </section>
        <section>
          <h4>{t("keys")}</h4>
          <p class={p.keys?.length ? "" : "quiet"}>{!p.keys ? t("unknown") : p.keys.length ? p.keys.join(", ") : t("none")}</p>
        </section>
        <div class="profile-actions">
          <button type="button" onClick={onLook}>{t("edit-look")}</button>
          <button type="button" onClick={onSuggest}>{t("suggestions")}</button>
        </div>
      </div>
    </details>
  );
}

function LinkDialog({ relink, onClose, onLinked }: { relink?: AccountView; onClose: () => void; onLinked: () => void }) {
  const { t } = useWords();
  const a = useAction();
  const [label, setLabel] = useState("");
  const [login, setLogin] = useState<{ id: string; url: string } | null>(null);
  const [state, setState] = useState<PendingState>("waiting");
  const start = () => a.run(async () => {
    setState("waiting");
    setLogin(await api("POST", "/admin/links", relink ? { relink: relink.id } : { label }));
  });
  useEffect(() => void (relink && start()), []);

  useEffect(() => {
    if (!login || state !== "waiting") return;
    const id = setInterval(() => {
      // A poll that fails is tried again by the next one.
      api<{ state: PendingState }>("GET", `/admin/links/pending/${login.id}`).then((p) => {
        setState(p.state);
        if (p.state === "linked") onLinked();
      }, () => {});
    }, 2000);
    return () => clearInterval(id);
  }, [login, state]);

  const close = () => {
    if (login && state === "waiting") void api("DELETE", `/admin/links/pending/${login.id}`).catch(() => {});
    onClose();
  };

  if (!login && !relink) {
    return (
      <Dialog title={t("link-title")} onClose={close}>
        <form onSubmit={(e) => { e.preventDefault(); void start(); }}>
          <p>{t("link-text")}</p>
          <Field label={t("account-name")} value={label} onValue={setLabel} maxLength={40} autofocus />
          <Problem code={a.error} />
          <div class="actions">
            <button type="button" onClick={close}>{t("cancel")}</button>
            <button class="primary" disabled={a.busy}>{t("continue")}</button>
          </div>
        </form>
      </Dialog>
    );
  }
  return (
    <Dialog title={t("approve-title")} onClose={close}>
      {login && state === "waiting" ? (
        <>
          <p>{t("approve-text")}</p>
          <QrCode text={login.url} label={t("approve-title")} />
          <CopyLink url={login.url} label={t("open-link")} />
          <p><a href={login.url} target="_blank" rel="noreferrer">{t("open-link")}</a></p>
        </>
      ) : null}
      <p role="status">{login ? t(state === "waiting" ? "waiting" : `pending-${state}`) : a.busy ? t("loading") : ""}</p>
      <Problem code={a.error} />
      <div class="actions">
        {(a.error || (login && state !== "waiting" && state !== "linked")) && <button type="button" class="primary" onClick={start}>{t("retry")}</button>}
        <button type="button" onClick={close}>{t(state === "linked" || state !== "waiting" ? "close" : "cancel")}</button>
      </div>
    </Dialog>
  );
}

function Backups({ account, onClose }: { account: AccountView; onClose: () => void }) {
  const w = useWords();
  const { t } = w;
  const path = `/admin/links/${account.id}/backups`;
  const list = useLoad(() => api<Backup[]>("GET", path));
  const a = useAction();
  const [doomed, setDoomed] = useState<Backup | null>(null);
  return (
    <Dialog title={`${t("backups")} · ${account.label}`} onClose={onClose}>
      <p>{t("backups-text")}</p>
      {!list.data ? <p>{list.error ? null : t("loading")}</p> : !list.data.length ? <p class="quiet">{t("no-backups")}</p> : (
        <ul class="rows">
          {list.data.map((b) => (
            <li key={b.id}>
              <span>{w.date(b.createdAt)}<small>{t(b.kind)} · {w.number(Math.ceil(b.size / 1024))} {w.lang === "fr" ? "Ko" : "KB"}</small></span>
              <a class="button" href={`/api${path}/${b.id}`} download>{t("download")}</a>
              <button type="button" onClick={() => setDoomed(b)}>{t("delete")}</button>
            </li>
          ))}
        </ul>
      )}
      <p class="quiet">{t("download-warning")}</p>
      <Problem code={a.error ?? list.error} />
      <div class="actions">
        <button type="button" onClick={onClose}>{t("close")}</button>
        {account.state !== "signed-out" && (
          <button type="button" class="primary" disabled={a.busy} onClick={() => a.run(async () => { await api("POST", path, {}); await list.reload(); })}>{t(a.busy ? "backing-up" : "back-up-now")}</button>
        )}
      </div>
      {doomed && <Confirm title={t("delete")} text={t("delete-backup")} action={t("delete")} onClose={() => setDoomed(null)} run={async () => { await api("DELETE", `${path}/${doomed.id}`); await list.reload(); }} />}
    </Dialog>
  );
}

function Manage({ account, onClose, onChanged, onRelink }: { account: AccountView; onClose: () => void; onChanged: () => void; onRelink: () => void }) {
  const { t } = useWords();
  const a = useAction();
  const [label, setLabel] = useState(account.label);
  const [asking, setAsking] = useState(false);
  const out = account.state === "signed-out";
  const path = `/admin/links/${account.id}`;
  return (
    <Dialog title={account.label} onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); if (await a.run(() => api("PATCH", path, { label }))) { onChanged(); onClose(); } }}>
        <Field label={t("account-name")} value={label} onValue={setLabel} maxLength={40} />
        <Problem code={a.error} />
        <div class="actions">
          <button type="button" class="danger" onClick={() => setAsking(true)}>{t(out ? "remove-account" : "unlink")}</button>
          {out && <button type="button" onClick={onRelink}>{t("link-again")}</button>}
          <span class="spacer" />
          <button type="button" onClick={onClose}>{t("cancel")}</button>
          <button class="primary" disabled={a.busy}>{t("save")}</button>
        </div>
      </form>
      {asking && (
        <Confirm title={t(out ? "remove-account" : "unlink")} text={t(out ? "remove-confirm" : "unlink-confirm", { name: account.label })} action={t(out ? "remove-account" : "unlink")}
          onClose={() => setAsking(false)} run={async () => { await (out ? api("DELETE", path) : api("POST", `${path}/unlink`, {})); onChanged(); onClose(); }} />
      )}
    </Dialog>
  );
}

type Open = { what: "link" | "relink" | "backups" | "manage" | "copy" | "look" | "suggest"; account?: AccountView; profile?: ProfileView };

export function Accounts({ me }: { me: Member }) {
  const w = useWords();
  const { t } = w;
  const admin = me.role === "admin";
  const list = useLoad((again) => api<AccountView[]>("GET", again ? "/accounts?fresh=1" : "/accounts"));
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const a = open?.account;
  return (
    <main>
      <header class="page">
        <h1>{t("accounts")}</h1>
        {!!list.data?.length && <button type="button" disabled={list.busy} onClick={list.reload}>{t(list.busy ? "loading" : "refresh")}</button>}
        {admin && !!list.data?.length && <button type="button" onClick={() => setOpen({ what: "copy" })}>{t("copy-profile")}</button>}
        {admin && <button type="button" class="primary" onClick={() => setOpen({ what: "link" })}>{t("link-account")}</button>}
      </header>
      <Problem code={list.error} retry={list.reload} />
      {!list.data && !list.error && <p role="status">{t("loading")}</p>}
      {list.data && !list.data.length && <div class="empty"><h2>{t("no-accounts")}</h2><p>{t(admin ? "no-accounts-admin" : "no-accounts-member")}</p></div>}
      {list.data?.map((x) => (
        <section class="account" key={x.id}>
          <header>
            <h2>{x.label}</h2>
            <span class={`state is-${x.state}`}>{t(`state-${x.state}`)}</span>
            <span class="spacer" />
            {admin && <button type="button" onClick={() => setOpen({ what: "backups", account: x })}>{t("backups")}</button>}
            {admin && <button type="button" onClick={() => setOpen({ what: "manage", account: x })}>{t("manage")}</button>}
          </header>
          {x.state === "ok" ? x.profiles.map((p) => <Profile key={p.index} p={p} onLook={() => setOpen({ what: "look", account: x, profile: p })} onSuggest={() => setOpen({ what: "suggest", account: x, profile: p })} />) : (
            <p class="note">
              {t(x.state === "unreachable" ? "unreachable-text" : "signed-out-text")}{" "}
              {admin && x.state === "signed-out" && <button type="button" class="text" onClick={() => setOpen({ what: "relink", account: x })}>{t("link-again")}</button>}
            </p>
          )}
          {x.state === "ok" && <p class="quiet read-at">{t("read-at", { time: w.time(x.readAt) })}</p>}
        </section>
      ))}
      {open?.what === "link" && <LinkDialog onClose={close} onLinked={list.reload} />}
      {open?.what === "relink" && a && <LinkDialog relink={a} onClose={close} onLinked={list.reload} />}
      {open?.what === "copy" && <CopyDialog accounts={list.data ?? []} onClose={close} onDone={list.reload} />}
      {open?.what === "look" && a && open.profile && <LookDialog target={{ linkId: a.id, profile: open.profile.index }} profile={open.profile} onClose={close} onDone={list.reload} />}
      {open?.what === "suggest" && a && open.profile && <Review title={`${t("suggestions")} · ${open.profile.name}`} order={{ do: "rules", targets: [{ linkId: a.id, profile: open.profile.index }] }} onClose={close} onDone={list.reload} />}
      {open?.what === "backups" && a && <Backups account={a} onClose={close} />}
      {open?.what === "manage" && a && <Manage account={a} onClose={close} onChanged={list.reload} onRelink={() => setOpen({ what: "relink", account: a })} />}
    </main>
  );
}
