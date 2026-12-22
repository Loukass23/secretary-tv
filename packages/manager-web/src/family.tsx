import { useState } from "preact/hooks";
import { type AccountView, api, type Change, type Event, type Family as FamilyData, type Lang, type Member, type Role } from "./api.ts";
import { Review } from "./plans.tsx";
import { Avatar, Choice, Confirm, CopyLink, Dialog, Field, Problem, useAction, useLoad, useWords } from "./ui.tsx";

const LANGS: { value: Lang; label: string }[] = [{ value: "fr", label: "Français" }, { value: "en", label: "English" }];

function LinkReady({ name, url, onClose }: { name: string; url: string; onClose: () => void }) {
  const { t } = useWords();
  return (
    <Dialog title={t("invite-ready", { name })} onClose={onClose}>
      <p>{t("invite-ready-text")}</p>
      <CopyLink url={url} label={t("invite-ready", { name })} />
      <div class="actions"><button type="button" onClick={onClose}>{t("close")}</button></div>
    </Dialog>
  );
}

function InviteDialog({ onClose, onReady }: { onClose: () => void; onReady: (name: string, url: string) => void }) {
  const { t, lang: mine } = useWords();
  const a = useAction();
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [lang, setLang] = useState<Lang>(mine);
  return (
    <Dialog title={t("invite-title")} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void a.run(async () => onReady(name, (await api<{ url: string }>("POST", "/admin/invites", { name, role, lang })).url)); }}>
        <Field label={t("name")} value={name} onValue={setName} maxLength={40} autofocus />
        <Choice legend={t("role")} value={role} onValue={setRole} options={[{ value: "member", label: t("member"), text: t("role-member-text") }, { value: "admin", label: t("admin"), text: t("role-admin-text") }]} />
        <Choice legend={t("language")} value={lang} onValue={setLang} options={LANGS} />
        <Problem code={a.error} />
        <div class="actions">
          <button type="button" onClick={onClose}>{t("cancel")}</button>
          <button class="primary" disabled={a.busy}>{t("create-invite")}</button>
        </div>
      </form>
    </Dialog>
  );
}

function AssignDialog({ member, onClose, onSaved }: { member: FamilyData["members"][number]; onClose: () => void; onSaved: () => void }) {
  const { t } = useWords();
  const accounts = useLoad(() => api<AccountView[]>("GET", "/accounts"));
  const a = useAction();
  const [picked, setPicked] = useState(() => new Set(member.grants.map((g) => `${g.linkId}/${g.profile}`)));
  const toggle = (key: string) => setPicked((old) => {
    const next = new Set(old);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const save = async () => {
    const grants = [...picked].map((k) => ({ linkId: k.slice(0, k.lastIndexOf("/")), profile: Number(k.slice(k.lastIndexOf("/") + 1)) }));
    if (await a.run(() => api("PUT", `/admin/members/${member.id}/grants`, { grants }))) onSaved();
  };
  return (
    <Dialog title={t("assign-title", { name: member.name })} onClose={onClose}>
      <p>{t("assign-text", { name: member.name })}</p>
      {!accounts.data && !accounts.error && <p>{t("loading")}</p>}
      {accounts.data && !accounts.data.length && <p class="quiet">{t("assign-empty")}</p>}
      {accounts.data?.map((x) => (
        <fieldset class="checks" key={x.id}>
          <legend>{x.label}</legend>
          {x.state !== "ok" && <p class="quiet">{t(`state-${x.state}`)}</p>}
          {x.profiles.map((p) => (
            <label key={p.index}>
              <input type="checkbox" checked={picked.has(`${x.id}/${p.index}`)} onChange={() => toggle(`${x.id}/${p.index}`)} />
              <Avatar name={p.name} color={p.color} image={p.avatar} /> {p.name}
            </label>
          ))}
        </fieldset>
      ))}
      <Problem code={a.error ?? accounts.error} />
      <div class="actions">
        <button type="button" onClick={onClose}>{t("cancel")}</button>
        <button type="button" class="primary" disabled={a.busy || !accounts.data} onClick={save}>{t("save")}</button>
      </div>
    </Dialog>
  );
}

export function Family({ me }: { me: Member }) {
  const w = useWords();
  const { t } = w;
  const list = useLoad(() => api<FamilyData>("GET", "/admin/family"));
  const a = useAction();
  const [inviting, setInviting] = useState(false);
  const [ready, setReady] = useState<{ name: string; url: string } | null>(null);
  const [assigning, setAssigning] = useState<FamilyData["members"][number] | null>(null);
  const [leaving, setLeaving] = useState<Member | null>(null);
  const show = (name: string, url: string) => {
    setInviting(false);
    setReady({ name, url });
    void list.reload();
  };
  return (
    <main>
      <header class="page">
        <h1>{t("family")}</h1>
        <button type="button" class="primary" onClick={() => setInviting(true)}>{t("invite")}</button>
      </header>
      <Problem code={list.error ?? a.error} retry={list.error ? list.reload : undefined} />
      {!list.data && !list.error && <p role="status">{t("loading")}</p>}
      {list.data && (
        <ul class="rows card">
          {list.data.members.map((m) => (
            <li key={m.id}>
              <span>
                {m.name}{m.id === me.id && ` (${t("you")})`}
                <small>{m.username} · {t(m.role)} · {m.role === "admin" ? t("all-profiles") : !m.grants.length ? t("assigned-none") : m.grants.length === 1 ? t("assigned-one") : t("assigned-count", { n: m.grants.length })}</small>
              </span>
              {m.role === "member" && <button type="button" onClick={() => setAssigning(m)}>{t("assign")}</button>}
              {m.id !== me.id && <button type="button" onClick={() => a.run(async () => show(m.name, (await api<{ url: string }>("POST", `/admin/members/${m.id}/reset`, {})).url))}>{t("reset-password")}</button>}
              {m.id !== me.id && <button type="button" onClick={() => setLeaving(m)}>{t("remove-member")}</button>}
            </li>
          ))}
        </ul>
      )}
      {!!list.data?.invites.length && (
        <>
          <h2>{t("invites")}</h2>
          <ul class="rows card">
            {list.data.invites.map((i) => (
              <li key={i.id}>
                <span>{i.memberId ? t("reset-pending", { name: i.name }) : i.name}<small>{!i.memberId && `${t(i.role)} · `}{t("invite-until", { date: w.day(i.expiresAt) })}</small></span>
                <button type="button" onClick={() => a.run(async () => { await api("DELETE", `/admin/invites/${i.id}`); await list.reload(); })}>{t("cancel-invite")}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {inviting && <InviteDialog onClose={() => setInviting(false)} onReady={show} />}
      {ready && <LinkReady {...ready} onClose={() => setReady(null)} />}
      {assigning && <AssignDialog member={assigning} onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); void list.reload(); }} />}
      {leaving && <Confirm title={t("remove-member")} text={t("remove-member-confirm", { name: leaving.name })} action={t("remove-member")} onClose={() => setLeaving(null)} run={async () => { await api("DELETE", `/admin/members/${leaving.id}`); await list.reload(); }} />}
    </main>
  );
}

export function Activity() {
  const w = useWords();
  const list = useLoad(() => api<Event[]>("GET", "/admin/events"));
  const changes = useLoad(() => api<Change[]>("GET", "/admin/changes"));
  const [undoing, setUndoing] = useState<Change | null>(null);
  return (
    <main>
      <header class="page"><h1>{w.t("activity")}</h1></header>
      <h2>{w.t("changes")}</h2>
      <Problem code={changes.error} retry={changes.reload} />
      {changes.data && !changes.data.length && <p class="quiet">{w.t("no-changes")}</p>}
      {!!changes.data?.length && (
        <ul class="rows card">
          {changes.data.map((c) => (
            <li key={c.id}>
              <span>
                <strong>{c.account} · {c.name}</strong>
                <ul class="lines">{c.lines.map((l, i) => <li key={i}>{w.line(l)}</li>)}</ul>
                <small>
                  {w.date(c.at)} · {c.who} · {w.t(`reason-${c.reason}`)}{c.undoneAt && ` · ${w.t("undone")}`}
                  {c.status !== "done" && <strong class="problem"> · {w.t(`status-${c.status}`)}</strong>}
                </small>
              </span>
              {!c.undoneAt && <button type="button" onClick={() => setUndoing(c)}>{w.t("undo")}</button>}
            </li>
          ))}
        </ul>
      )}
      {undoing && <Review title={w.t("undo-title")} note={undoing.reason === "enforced" ? w.t("undo-enforced") : undefined} order={{ do: "undo", change: undoing.id }} onClose={() => setUndoing(null)} onDone={changes.reload} />}
      <h2>{w.t("log")}</h2>
      <Problem code={list.error} retry={list.reload} />
      {!list.data && !list.error && <p role="status">{w.t("loading")}</p>}
      {list.data && (list.data.length ? (
        <ul class="rows card">{list.data.map((e) => <li key={e.id}><span><strong>{e.who}</strong> {w.event(e.action, e.detail)}</span><time dateTime={new Date(e.at).toISOString()}>{w.date(e.at)}</time></li>)}</ul>
      ) : <p class="quiet">{w.t("no-activity")}</p>)}
    </main>
  );
}

export function Me({ me, onChanged, onSignOut }: { me: Member; onChanged: (m: Member) => void; onSignOut: () => void }) {
  const { t } = useWords();
  const profile = useAction();
  const secret = useAction();
  const [name, setName] = useState(me.name);
  const [saved, setSaved] = useState<"name" | "password" | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const update = async (b: { name?: string; lang?: Lang }) => {
    setSaved(null);
    if (await profile.run(async () => onChanged(await api<Member>("PATCH", "/me", b))) && b.name) setSaved("name");
  };
  return (
    <main class="narrow">
      <header class="page"><h1>{t("me")}</h1><button type="button" onClick={onSignOut}>{t("sign-out")}</button></header>
      <section class="card">
        <Choice legend={t("language")} value={me.lang} onValue={(lang) => update({ lang })} options={LANGS} />
        <form onSubmit={(e) => { e.preventDefault(); void update({ name }); }}>
          <Field label={t("name")} value={name} onValue={setName} maxLength={40} />
          <Problem code={profile.error} />
          <div class="actions"><span role="status">{saved === "name" && t("saved")}</span><button disabled={profile.busy}>{t("save")}</button></div>
        </form>
      </section>
      <form class="card" onSubmit={async (e) => {
        e.preventDefault();
        setSaved(null);
        if (await secret.run(() => api("POST", "/me/password", { current, next }))) { setSaved("password"); setCurrent(""); setNext(""); }
      }}>
        <h2>{t("change-password")}</h2>
        <input class="hidden" type="text" autocomplete="username" value={me.username} readOnly tabIndex={-1} aria-hidden="true" />
        <Field label={t("current-password")} type="password" autocomplete="current-password" value={current} onValue={setCurrent} />
        <Field label={t("new-password")} hint={t("password-hint")} type="password" autocomplete="new-password" value={next} onValue={setNext} />
        <Problem code={secret.error} />
        <p role="status">{saved === "password" && t("password-changed")}</p>
        <div class="actions"><button disabled={secret.busy}>{t("change-password")}</button></div>
      </form>
    </main>
  );
}
