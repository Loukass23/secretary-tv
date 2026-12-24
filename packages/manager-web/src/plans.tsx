import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { type AccountView, api, apply, type AvatarView, type CopySection, type Order, type Outcome, type Plan, plan, type ProfileView, type Target } from "./api.ts";
import { Avatar, Check, Choice, Dialog, Field, Problem, Select, useAction, useLoad, useWords } from "./ui.tsx";

const keyOf = (t: Target) => `${t.linkId}/${t.profile}`;

/** Nuvio is asked slowly (manager pace.ts): after a few seconds, says that nothing is stuck. */
function Patience({ busy }: { busy: boolean }) {
  const { t } = useWords();
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (!busy) return;
    const timer = setTimeout(() => setLong(true), 5000);
    return () => clearTimeout(timer);
  }, [busy]);
  return busy && long ? <p class="quiet" role="status">{t("nuvio-slow")}</p> : null;
}

/** Shows what an order would change on each profile, then applies exactly that. */
export function Review({ title, order, note, onClose, onDone }: { title: string; order: Order; note?: string; onClose: () => void; onDone: () => void }) {
  const w = useWords();
  const { t } = w;
  const plans = useLoad<Plan[]>(() => plan(order));
  const a = useAction();
  const [results, setResults] = useState<Outcome[] | null>(null);
  const ready = plans.data?.filter((p) => p.token) ?? [];
  const problems = plans.data?.filter((p) => p.error) ?? [];
  const same = plans.data?.filter((p) => !p.token && !p.error) ?? [];
  const heading = (p: { account: string; name: string }) => <strong>{[p.account, p.name].filter(Boolean).join(" · ")}</strong>;

  if (results) {
    return (
      <Dialog title={t("outcome-title")} onClose={onClose}>
        <ul class="rows" role="status">
          {results.map((r) => <li key={keyOf(r)}><span>{heading(r)}{r.error ? <span class="problem line">{w.error(r.error)}</span> : <small>{t("outcome-done")}</small>}</span></li>)}
        </ul>
        <div class="actions"><button type="button" class="primary" onClick={onClose}>{t("close")}</button></div>
      </Dialog>
    );
  }
  const go = () => a.run(async () => {
    setResults(await apply(order, ready));
    onDone();
  });
  return (
    <Dialog title={title} onClose={onClose}>
      {note && <p>{note}</p>}
      {plans.busy && <p role="status">{t("checking")}</p>}
      <Patience busy={plans.busy || a.busy} />
      {plans.data && !plans.busy && (
        <>
          {!ready.length && !problems.length && <p>{t("review-none")}</p>}
          <ul class="rows">
            {ready.map((p) => <li key={keyOf(p)}><span>{heading(p)}<ul class="lines">{p.lines.map((l, i) => <li key={i}>{w.line(l)}{l.host && l.host !== l.name && <small>{l.host}</small>}</li>)}</ul></span></li>)}
            {problems.map((p) => <li key={keyOf(p)}><span>{heading(p)}<span class="problem line">{w.error(p.error!)}</span></span></li>)}
            {!!ready.length && same.map((p) => <li key={keyOf(p)}><span>{heading(p)}<small>{t("review-nothing")}</small></span></li>)}
          </ul>
          {!!problems.length && !!ready.length && <p class="quiet">{t("skip-note")}</p>}
        </>
      )}
      <Problem code={a.error ?? plans.error} retry={plans.error ? plans.reload : undefined} />
      <div class="actions">
        <button type="button" onClick={onClose}>{t(ready.length ? "cancel" : "close")}</button>
        {!!ready.length && <button type="button" class="primary" disabled={a.busy || plans.busy} onClick={go}>{t(a.busy ? "applying" : "apply")}</button>}
      </div>
    </Dialog>
  );
}

export function profileOptions(accounts: readonly AccountView[]) {
  return accounts.flatMap((x) => x.profiles.map((p) => ({ value: keyOf({ linkId: x.id, profile: p.index }), label: `${x.label} · ${p.name}`, linkId: x.id, profile: p.index })));
}

export function CopyDialog({ accounts, onClose, onDone }: { accounts: readonly AccountView[]; onClose: () => void; onDone: () => void }) {
  const { t } = useWords();
  const all = profileOptions(accounts);
  const [from, setFrom] = useState(all[0]?.value ?? "");
  const [to, setTo] = useState<ReadonlySet<string>>(new Set());
  const [what, setWhat] = useState<ReadonlySet<CopySection>>(new Set(["addons", "plugins", "collections"] as const));
  const [how, setHow] = useState<"add" | "replace">("add");
  const [order, setOrder] = useState<Order | null>(null);
  const flip = <T,>(set: ReadonlySet<T>, x: T) => {
    const next = new Set(set);
    if (!next.delete(x)) next.add(x);
    return next;
  };
  if (order) return <Review title={t("review-title")} order={order} onClose={onClose} onDone={onDone} />;
  const source = all.find((x) => x.value === from);
  const targets = all.filter((x) => to.has(x.value) && x.value !== from).map(({ linkId, profile }) => ({ linkId, profile }));
  return (
    <Dialog title={t("copy-profile")} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (source) setOrder({ do: "copy", from: { linkId: source.linkId, profile: source.profile }, targets, sections: [...what], how }); }}>
        <Select label={t("copy-from")} value={from} options={all} onValue={setFrom} />
        <fieldset class="checks"><legend>{t("copy-to")}</legend>{all.filter((x) => x.value !== from).map((x) => <Check key={x.value} label={x.label} checked={to.has(x.value)} onValue={() => setTo(flip(to, x.value))} />)}</fieldset>
        <fieldset class="checks"><legend>{t("copy-what")}</legend>{(["addons", "plugins", "collections", "keys"] as const).map((s) => <Check key={s} label={t(s)} checked={what.has(s)} onValue={() => setWhat(flip(what, s))} />)}</fieldset>
        {what.has("keys") && <p class="quiet">{t("copy-keys-warning")}</p>}
        <Choice legend={t("copy-how")} value={how} onValue={setHow} options={[{ value: "add", label: t("how-add"), text: t("how-add-text") }, { value: "replace", label: t("how-replace"), text: t("how-replace-text") }]} />
        <div class="actions">
          <button type="button" onClick={onClose}>{t("cancel")}</button>
          <button class="primary" disabled={!targets.length || !what.size}>{t("continue")}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function LookDialog({ target, profile, onClose, onDone }: { target: Target; profile: ProfileView; onClose: () => void; onDone: () => void }) {
  const w = useWords();
  const { t } = w;
  const a = useAction();
  const gallery = useLoad(() => api<AvatarView[]>("GET", "/avatars"));
  const [name, setName] = useState(profile.name);
  const [color, setColor] = useState(/^#[0-9a-f]{6}$/i.test(profile.color) ? profile.color : "#1e88e5");
  // "" keeps the picture as it is, "none" takes it away.
  const [avatar, setAvatar] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const save = async () => {
    setFailed(null);
    const order: Order = {
      do: "look", target,
      ...(name.trim() !== profile.name && { name }),
      ...(color.toLowerCase() !== profile.color.toLowerCase() && { color }),
      ...(avatar && { avatar: avatar === "none" ? null : avatar }),
    };
    await a.run(async () => {
      const plans = await plan(order);
      const error = plans[0]?.error ?? (plans[0]?.token ? (await apply(order, plans))[0]?.error : undefined);
      if (error) return setFailed(error);
      onDone();
      onClose();
    });
  };
  const pick = (value: string, label: string, picture: ComponentChildren) => (
    <label key={value} class="pick" title={label}><input type="radio" name="avatar" aria-label={label} checked={avatar === value} onChange={() => setAvatar(value)} />{picture}</label>
  );
  return (
    <Dialog title={`${t("edit-look")} · ${profile.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label={t("name")} value={name} onValue={setName} maxLength={40} />
        <div class="field"><label for="look-color">{t("color")}</label><input id="look-color" type="color" value={color} onInput={(e) => setColor(e.currentTarget.value)} /></div>
        <fieldset>
          <legend>{t("picture")}</legend>
          <div class="picks">
            {pick("", t("keep-picture"), <Avatar name={name || "?"} color={color} image={profile.avatar} />)}
            {profile.avatar && pick("none", t("no-picture"), <Avatar name={name || "?"} color={color} />)}
            {gallery.data?.filter((x) => x.status === "ready").map((x) => pick(x.id, x.name, <Avatar name={x.name} color={color} image={`/api/avatars/${x.id}`} />))}
          </div>
          {gallery.data && !gallery.data.length && <p class="quiet">{t("gallery-hint")}</p>}
        </fieldset>
        <Problem code={failed ?? a.error ?? gallery.error} />
        <div class="actions">
          <button type="button" onClick={onClose}>{t("cancel")}</button>
          <button class="primary" disabled={a.busy}>{t(a.busy ? "applying" : "save")}</button>
        </div>
      </form>
    </Dialog>
  );
}
