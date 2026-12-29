import { approveQrLogin, avatarImage, setServiceKey } from "@secretary/nuvio";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useState } from "preact/hooks";
import { whyNot } from "../actions.tsx";
import { installId, keyChanged, kidsMode, mdblistOn, mdblistWith, version } from "../data.ts";
import { Icon } from "../icons.tsx";
import { type LanguageChoice, languageChoice, pickLanguage } from "../language.ts";
import type { Linking, Service } from "../../relay/protocol.ts";
import { back, go, goTab } from "../nav.ts";
import { ask, current, forgetTv, picked, type Tv, tvs } from "../remote.ts";
import { accounts, cloud, leave, me, profileNow } from "../session.ts";
import { alerts } from "../alerts-store.ts";
import { InstallLine } from "../install.tsx";
import { useStore } from "../store.ts";
import { Avatar, Button, Field, Line, say, Segmented, Sheet } from "../ui.tsx";
import { hourWords } from "./alerts.tsx";
import { PairHelp } from "./pair.tsx";
import { images } from "./profiles.tsx";

export function Me() {
  useStore(version);
  const pictures = useStore(images);
  const list = useStore(tvs);
  const told = useStore(alerts);
  const [language, setLanguage] = useState<LanguageChoice>(languageChoice);
  const [forgetting, setForgetting] = useState<Tv | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [how, setHow] = useState(false);
  const p = me();
  const kids = kidsMode();
  return (
    <div class="page-pad me">
      <header>
        <Avatar name={p?.name ?? "?"} color={p?.color} img={p && avatarImage(p, pictures)} size={72} />
        <h1>{p?.name}</h1>
      </header>
      <div class="group">
        <Line icon="person" title={tr("Switch profile")} onClick={() => go("#/profiles")} />
        {!kids && <Line icon="link" title={tr("Accounts")} sub={tr("Nuvio on a TV, MDBList, YouTube, Simkl")} onClick={() => go("#/accounts")} />}
      </div>
      {!kids && (
        <div class="group">
          <Line icon="tv" title={tr("TV home")} sub={tr("Move and hide its cards")} onClick={() => go("#/tvhome")} />
          <Line icon="list" title={tr("My lists")} sub={tr("Titles you pick yourself")} onClick={() => go("#/lists")} />
          <Line icon="layers" title={tr("Collections")} sub={tr("Change them, or make your own")} onClick={() => go("#/collections")} />
          <Line icon="bell" title={tr("Notifications")} sub={told.on ? tr("New episodes, every day at {hour}", { hour: hourWords(told.hour) }) : tr("New episodes of your shows")} onClick={() => go("#/alerts")} />
        </div>
      )}
      <h2>{tr("TVs")}</h2>
      <div class="group">
        {list.map((t) => <Line key={t.id} icon="tv" title={t.name} sub={t.here ? tr("Secretary is open") : tr("Not open")} onClick={() => setForgetting(t)} />)}
        <Line icon="scan" title={tr("Connect a TV")} sub={tr("Scan the code in its Settings, under Phones")} onClick={() => (list.length ? setHow(true) : goTab("tv"))} />
      </div>
      <h2>{tr("Language")}</h2>
      <Segmented<LanguageChoice> label={tr("Language")} value={language} onPick={(l) => (pickLanguage(l), setLanguage(l))} items={[{ id: "auto", label: tr("Automatic") }, { id: "fr", label: "Français" }, { id: "en", label: "English" }]} />
      <InstallLine />
      {!kids && <div class="group"><Line icon="out" danger title={tr("Sign out of this account")} onClick={() => setLeaving(true)} /></div>}
      <p class="quiet credits">{tr("Titles and pictures: TMDB and TheTVDB. Secretary uses the TMDB API but is not endorsed or certified by TMDB.")}</p>
      {how && (
        <Sheet title={tr("Connect a TV")} onClose={() => setHow(false)}>
          <PairHelp onDone={() => (setHow(false), goTab("tv"))} />
        </Sheet>
      )}
      {forgetting && (
        <Sheet title={forgetting.name} sub={tr("Secretary's TV")} onClose={() => setForgetting(null)}>
          <Line icon="tv" title={tr("Open its page")} onClick={() => (setForgetting(null), goTab("tv"))} />
          <Line icon="trash" danger title={tr("Forget this TV")} sub={tr("To use it again, scan its code again")} onClick={() => (forgetTv(forgetting.id), setForgetting(null))} />
        </Sheet>
      )}
      {leaving && (
        <Sheet title={tr("Sign out of this account?")} onClose={() => setLeaving(false)}>
          <p>{tr("Your lists stay on Nuvio, and the TVs stay signed in.")}</p>
          <Button onClick={() => { const id = accounts.activeId(); if (id) void leave(id); }}>{tr("Sign out")}</Button>
        </Sheet>
      )}
    </div>
  );
}

const NAME: Record<Service, string> = { nuvio: "Nuvio", youtube: "YouTube", simkl: "Simkl" };

function MdblistKey({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const keep = async () => {
    const k = key.trim();
    if (!/^[\w-]{10,100}$/.test(k)) return setWhy(tr("That does not look like a key"));
    setBusy(true);
    setWhy("");
    try {
      await mdblistWith(k).user();
    } catch {
      setBusy(false);
      return setWhy(tr("MDBList refused this key"));
    }
    try {
      await setServiceKey(cloud, profileNow(), "mdblist", k, installId());
      await keyChanged();
      say(tr("MDBList is connected"));
      onClose();
    } catch {
      setWhy(tr("Nuvio could not be reached"));
      setBusy(false);
    }
  };
  return (
    <Sheet title="MDBList" sub={tr("Watch history, watchlist and ratings")} onClose={onClose}>
      <form class="stack" onSubmit={(e) => { e.preventDefault(); void keep(); }}>
        <p>{tr("Copy the key from your MDBList preferences, then paste it here. It is kept with your Nuvio profile, where the TV finds it.")}</p>
        <a class="btn" href="https://mdblist.com/preferences/" target="_blank" rel="noopener noreferrer"><span>{tr("Open MDBList")}</span></a>
        <Field label={tr("Key")} type="password" autocomplete="off" maxLength={100} value={key} onValue={setKey} hint={why} />
        <Button primary type="submit" busy={busy}>{tr("Connect")}</Button>
      </form>
    </Sheet>
  );
}

/** A sign-in that runs on the TV and is finished here. */
function OnTv({ tv, service, onClose }: { tv: Tv; service: Service; onClose: () => void }) {
  const l: Linking | null = tv.state?.linking?.service === service ? tv.state.linking : null;
  const [refused, setRefused] = useState("");
  const [approved, setApproved] = useState("");
  const [copied, setCopied] = useState(false);
  const start = () => {
    setRefused("");
    setApproved("");
    void ask(tv.id, { do: "link", service }).then((r) => !r.ok && setRefused(whyNot(r.why)));
  };
  useEffect(() => {
    start();
    return () => void ask(tv.id, { do: "unlink" });
  }, []);
  const code = l?.phase === "waiting" ? l.code : "";
  const approve = async () => {
    setApproved(code);
    try {
      await approveQrLogin(cloud, code);
    } catch {
      setApproved("");
      setRefused(tr("Nuvio did not take it. Try again."));
    }
  };
  useEffect(() => {
    if (l?.phase !== "done") return;
    say(tr("{service} is connected on {tv}", { service: NAME[service], tv: tv.name }));
    onClose();
  }, [l?.phase]);
  const who = tv.state?.who?.name;
  return (
    <Sheet title={NAME[service]} sub={service === "nuvio" || !who ? tv.name : tr("For {name}, on {tv}", { name: who, tv: tv.name })} onClose={onClose}>
      <div class="stack">
        {refused || l?.phase === "failed" ? (
          <>
            <p role="alert">{refused || tr((l as { why: string }).why)}</p>
            <Button primary onClick={start}>{tr("Try again")}</Button>
          </>
        ) : l?.phase !== "waiting" ? <p role="status">{tr("The TV is asking for a code…")}</p> : service === "nuvio" ? (
          <>
            <p>{tr("Signs {tv} in to the Nuvio account of this phone. Its profiles then show under “Who's watching?” there.", { tv: tv.name })}</p>
            <Button primary busy={approved === code} onClick={() => void approve()}>{approved === code ? tr("The TV is signing in…") : tr("Sign the TV in")}</Button>
          </>
        ) : (
          <>
            <p>{tr("Copy this code, open the page and type it there. The TV connects by itself.")}</p>
            <button type="button" class="code" onClick={() => void navigator.clipboard.writeText(l.code).then(() => setCopied(true), () => {})}>
              <b>{l.code}</b>
              <Icon name={copied ? "check" : "copy"} size={22} />
            </button>
            <a class="btn is-primary" href={/^https:\/\//.test(l.url) ? l.url : undefined} target="_blank" rel="noopener noreferrer" onClick={() => void navigator.clipboard?.writeText(l.code).catch(() => {})}>
              <span>{tr("Open {service}", { service: NAME[service] })}</span>
            </a>
          </>
        )}
      </div>
    </Sheet>
  );
}

export function Accounts() {
  const mdblist = useStore(mdblistOn);
  useStore(tvs);
  useStore(picked);
  const [open, setOpen] = useState<Service | "mdblist" | null>(null);
  const tv = current();
  const st = tv?.here ? tv.state : null;
  const child = st?.who?.kids === true;
  const off = !tv ? tr("Connect a TV first") : !st ? tr("Open Secretary on {tv} first", { tv: tv.name }) : child ? tr("Not on a child's profile") : "";
  if (kidsMode()) return <div class="page-pad"><h1>{tr("Accounts")}</h1><p>{tr("Not on a child's profile")}</p></div>;
  const service = (s: Service, icon: "person" | "play" | "eye", sub: string) =>
    (s === "nuvio" || !st || s in st.services) && <Line icon={icon} title={s === "nuvio" ? tr("Nuvio on {tv}", { tv: tv?.name ?? tr("the TV") }) : tr("{service} on {tv}", { service: NAME[s], tv: tv?.name ?? tr("the TV") })} sub={off || sub} value={st && s !== "nuvio" && st.services[s] ? tr("Connected") : undefined} disabled={!!off || (s !== "nuvio" && !!st?.services[s])} onClick={() => setOpen(s)} />;
  return (
    <>
      <header class="page-bar"><Button icon="back" quiet label={tr("Back")} onClick={back} /><h1>{tr("Accounts")}</h1></header>
      <div class="page-pad">
        <h2>{tr("This profile")}</h2>
        <div class="group">
          <Line icon="eye" title="MDBList" sub={tr("Watch history, watchlist and ratings")} value={mdblist === null ? "…" : mdblist ? tr("Connected") : tr("Connect")} onClick={() => setOpen("mdblist")} />
        </div>
        <h2>{tr("On the TV")}</h2>
        <div class="group">
          {service("nuvio", "person", tr("Adds this phone's account, without a password"))}
          {service("youtube", "play", tr("Your own feed on the YouTube card"))}
          {service("simkl", "eye", tr("Watch history"))}
        </div>
      </div>
      {open === "mdblist" && <MdblistKey onClose={() => setOpen(null)} />}
      {open && open !== "mdblist" && tv && <OnTv tv={tv} service={open} onClose={() => setOpen(null)} />}
    </>
  );
}
