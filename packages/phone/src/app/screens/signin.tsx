// Signing in to Nuvio: its own page takes the password and approves this phone, as it does for a TV. The app never sees it.
import { createClient, type QrLogin, startQrLogin, waitForQrLogin } from "@secretary/nuvio";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { readJson, writeJson } from "@secretary/tv-kit/src/storage.ts";
import { useEffect, useState } from "preact/hooks";
import { phoneName } from "../remote.ts";
import { InstallFirst, installFirst } from "../install.tsx";
import { accounts } from "../session.ts";
import { Button } from "../ui.tsx";

/** The sign-in under way is kept: a phone may let go of the app while Nuvio's page is in front of it. */
const LOGIN = "phone.login";
const guestKey = (k: string) => `phone.guest.${k}`;
const newGuest = () => createClient({ config: accounts.client().config, kv: { get: (k) => readJson(guestKey(k)), set: (k, v) => writeJson(guestKey(k), v) } });

interface Props {
  onDone: (account: string) => void;
  onClose?: () => void;
}
export function SignIn(p: Props) {
  // Not when an account is added: the app is in use where it is.
  const [here, setHere] = useState(() => Boolean(p.onClose) || readJson(LOGIN) !== null || !installFirst());
  return here ? <NuvioSignIn {...p} /> : <InstallFirst onGoOn={() => setHere(true)} />;
}

function NuvioSignIn({ onDone, onClose }: Props) {
  const [guest] = useState(newGuest);
  const [login, setLogin] = useState<QrLogin | null>(null);
  const [opened, setOpened] = useState(false);
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    setFailed(false);
    setLogin(null);
    (async () => {
      try {
        const kept = readJson<QrLogin>(LOGIN);
        const l = kept && kept.expiresAt > Date.now() + 20_000 && guest.session.get() ? kept : await startQrLogin(guest, { deviceName: `Secretary · ${phoneName()}` });
        if (ac.signal.aborted) return;
        writeJson(LOGIN, l);
        setLogin(l);
        const outcome = await waitForQrLogin(guest, l, { signal: ac.signal });
        if (ac.signal.aborted) return;
        writeJson(LOGIN, null);
        if (outcome === "signed-in") {
          const session = guest.session.get()!;
          guest.session.set(null);
          return onDone(accounts.adopt(session));
        }
        // It ran out: another one, for the button to go on working.
        setOpened(false);
        setTurn((n) => n + 1);
      } catch {
        if (ac.signal.aborted) return;
        writeJson(LOGIN, null);
        setFailed(true);
      }
    })();
    return () => ac.abort();
  }, [turn]);
  return (
    <div class="gate">
      <img class="crest" src="/icon-192.png" alt="" width="112" height="112" />
      <h1>Secretary</h1>
      <p>{tr("Your films and series on the phone, and the phone as your TV's keyboard and remote.")}</p>
      {failed ? (
        <>
          <p role="alert">{tr("Nuvio does not answer")}</p>
          <Button primary onClick={() => setTurn((n) => n + 1)}>{tr("Try again")}</Button>
        </>
      ) : (
        <a class={`btn is-primary${login ? "" : " is-off"}`} href={login?.url} target="_blank" rel="noopener" aria-disabled={!login} onClick={() => setOpened(true)}>
          <span>{tr("Sign in with Nuvio")}</span>
        </a>
      )}
      <p class="quiet" role="status">{opened ? tr("Approve this phone on Nuvio's page, then come back here.") : tr("Nuvio's page opens. Your password stays there.")}</p>
      {onClose && <Button quiet onClick={() => (writeJson(LOGIN, null), onClose())}>{tr("Cancel")}</Button>}
    </div>
  );
}
