import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { Accounts } from "./accounts.tsx";
import { api, ApiError, type Lang, type Member, whenSignedOut } from "./api.ts";
import { Avatars } from "./avatars.tsx";
import { Activity, Family, Me } from "./family.tsx";
import { Collections } from "./collections.tsx";
import { browserLang, type Key, translator } from "./i18n.ts";
import { Rules } from "./rules.tsx";
import { Tv } from "./tv.tsx";
import { Youtube } from "./youtube.tsx";
import "./style.css";
import { Field, Problem, useAction, useLoad, useWords, Words } from "./ui.tsx";

const PAGES: { path: string; label: Key; admin?: boolean }[] = [
  { path: "", label: "accounts" },
  { path: "tv", label: "nav-tv", admin: true },
  { path: "collections", label: "nav-collections", admin: true },
  { path: "rules", label: "rules", admin: true },
  { path: "youtube", label: "nav-youtube" },
  { path: "avatars", label: "avatars" },
  { path: "family", label: "family", admin: true },
  { path: "activity", label: "activity", admin: true },
  { path: "me", label: "me" },
];

const readHash = () => location.hash.replace(/^#\/?/, "");
function useHash() {
  const [hash, setHash] = useState(readHash);
  useEffect(() => {
    const on = () => setHash(readHash());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

function SignIn({ onDone }: { onDone: (m: Member) => void }) {
  const { t } = useWords();
  const a = useAction();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  return (
    <main class="gate">
      <form class="card" onSubmit={(e) => { e.preventDefault(); void a.run(async () => onDone(await api<Member>("POST", "/sign-in", { username, password }))); }}>
        <h1>Secretary Manager</h1>
        <Field label={t("username")} autocomplete="username" value={username} onValue={setUsername} autofocus />
        <Field label={t("password")} type="password" autocomplete="current-password" value={password} onValue={setPassword} />
        <Problem code={a.error} />
        <button class="primary" disabled={a.busy}>{t("sign-in")}</button>
      </form>
    </main>
  );
}

function UseInvite({ token, onLang, onDone }: { token: string; onLang: (l: Lang) => void; onDone: (m: Member) => void }) {
  const { t } = useWords();
  const a = useAction();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const invite = useLoad(async () => {
    const i = await api<{ name: string; lang: Lang; username: string | null }>("POST", "/invite/read", { token });
    setName(i.name);
    // The first admin's link has no language of its own yet: the browser's is the better guess.
    onLang(i.lang === "fr" ? "fr" : browserLang());
    return i;
  });
  const { lang } = useWords();
  if (!invite.data) return <main class="gate"><div class="card"><h1>Secretary Manager</h1>{invite.error ? <Problem code={invite.error} /> : <p>{t("loading")}</p>}</div></main>;
  const reset = invite.data.username;
  return (
    <main class="gate">
      <form class="card" onSubmit={(e) => { e.preventDefault(); void a.run(async () => onDone(await api<Member>("POST", "/invite/accept", { token, name, username, password, lang }))); }}>
        <h1>{reset ? t("reset-title") : t("welcome", { name: invite.data.name })}</h1>
        <p>{reset ? t("reset-text", { name: invite.data.name }) : t("welcome-text")}</p>
        {!reset && <Field label={t("name")} autocomplete="name" value={name} onValue={setName} maxLength={40} />}
        {reset ? <Field label={t("username")} autocomplete="username" value={reset} onValue={() => {}} readOnly /> : <Field label={t("username")} hint={t("username-hint")} autocomplete="username" value={username} onValue={setUsername} maxLength={30} />}
        <Field label={t("password")} hint={t("password-hint")} type="password" autocomplete="new-password" value={password} onValue={setPassword} />
        <Problem code={a.error} />
        <button class="primary" disabled={a.busy}>{t(reset ? "set-password" : "create-login")}</button>
      </form>
    </main>
  );
}

function App() {
  const hash = useHash();
  const [me, setMe] = useState<Member | null | undefined>(undefined);
  const [guest, setGuest] = useState<Lang>(browserLang);
  const [problem, setProblem] = useState<string | null>(null);
  const words = useMemo(() => translator(me?.lang ?? guest), [me?.lang, guest]);
  const { t } = words;
  const token = hash.startsWith("invite/") ? hash.slice(7) : "";

  const load = () => {
    setProblem(null);
    api<Member>("GET", "/me").then(setMe, (e: unknown) => (e instanceof ApiError && e.code === "signed-out" ? setMe(null) : setProblem(e instanceof ApiError ? e.code : "server")));
  };
  useEffect(() => {
    whenSignedOut(() => setMe(null));
    load();
  }, []);
  useEffect(() => void (document.documentElement.lang = words.lang), [words.lang]);

  const enter = (m: Member) => {
    if (token) location.replace("#/");
    setMe(m);
  };
  const signOut = () => void api("POST", "/sign-out", {}).then(() => setMe(null), () => setProblem("offline"));

  const pages = PAGES.filter((p) => !p.admin || me?.role === "admin");
  const page = pages.find((p) => p.path === hash) ?? pages[0];

  let view;
  if (token) view = <UseInvite key={token} token={token} onLang={setGuest} onDone={enter} />;
  else if (me === undefined) view = <main class="gate">{problem ? <Problem code={problem} retry={load} /> : <p role="status">{t("loading")}</p>}</main>;
  else if (!me) view = <SignIn onDone={enter} />;
  else {
    view = (
      <>
        <nav>
          <a class="brand" href="#/"><img src="/icon.svg" alt="" width="28" height="28" />Secretary Manager</a>
          <div class="tabs">{pages.map((p) => <a key={p.path} href={`#/${p.path}`} aria-current={p === page ? "page" : undefined}>{t(p.label)}</a>)}</div>
        </nav>
        {problem && <Problem code={problem} />}
        {page.path === "tv" ? <Tv /> : page.path === "collections" ? <Collections /> : page.path === "rules" ? <Rules /> : page.path === "youtube" ? <Youtube /> : page.path === "avatars" ? <Avatars me={me} /> : page.path === "family" ? <Family me={me} /> : page.path === "activity" ? <Activity /> : page.path === "me" ? <Me me={me} onChanged={setMe} onSignOut={signOut} /> : <Accounts me={me} />}
        <footer>{t("credits")} <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">TMDB</a> · <a href="https://thetvdb.com" target="_blank" rel="noreferrer">TheTVDB</a></footer>
      </>
    );
  }
  return <Words.Provider value={words}>{view}</Words.Provider>;
}

render(<App />, document.getElementById("app")!);
