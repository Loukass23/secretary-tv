import { avatarCatalog, avatarImage, listProfiles, type Profile, verifyPin } from "@secretary/nuvio";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useState } from "preact/hooks";
import { accounts, profileNow, use } from "../session.ts";
import { createStore, useStore } from "../store.ts";
import { Avatar, Button, Field, Sheet } from "../ui.tsx";

/** Nuvio's own pictures, by id. */
export const images = createStore<ReadonlyMap<string, string>>(new Map());
export const readImages = () => void avatarCatalog(accounts.guest()).then((m) => m.size && images.set(m));

function Pin({ account, profile, onClose }: { account: string; profile: Profile; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const check = async () => {
    const client = accounts.all().find((a) => a.id === account)?.client;
    if (!client || !pin) return;
    setBusy(true);
    try {
      const r = await verifyPin(client, profile.index, pin);
      if (r.unlocked) return use(account, profile.index);
      setWhy(r.retryAfterSec ? tr("Too many tries. Wait {n} seconds.", { n: r.retryAfterSec }) : tr("That is not the PIN"));
      setPin("");
    } catch {
      setWhy(tr("Nuvio could not be reached"));
    }
    setBusy(false);
  };
  return (
    <Sheet title={profile.name} sub={tr("This profile has a PIN")} onClose={onClose}>
      <form class="stack" onSubmit={(e) => { e.preventDefault(); void check(); }}>
        <Field label="PIN" type="password" inputMode="numeric" autocomplete="off" maxLength={8} value={pin} onValue={setPin} hint={why} />
        <Button primary type="submit" busy={busy}>{tr("Open")}</Button>
      </form>
    </Sheet>
  );
}

/** Who is watching: every account signed in on this phone, each with its profiles. */
export function Profiles({ onAdd, must }: { onAdd: () => void; must?: boolean }) {
  const pictures = useStore(images);
  const [, draw] = useState(0);
  const [asking, setAsking] = useState<{ account: string; profile: Profile } | null>(null);
  const list = accounts.all();
  useEffect(() => {
    let live = true;
    for (const { id, client } of accounts.all()) {
      if (!client.session.signedIn()) continue;
      listProfiles(client).then((p) => (accounts.keepProfiles(id, p), live && draw((n) => n + 1)), () => live && draw((n) => n + 1));
    }
    return () => {
      live = false;
    };
  }, []);
  const active = accounts.activeId();
  return (
    <div class="page-pad who">
      <h1>{tr("Who's watching?")}</h1>
      {list.map((a) => (
        <section key={a.id}>
          {a.client.session.signedIn() ? (
            <ul>
              {a.profiles.map((p) => {
                const here = !must && a.id === active && p.index === profileNow();
                return (
                  <li key={p.index}>
                    <button type="button" aria-current={here ? "true" : undefined} onClick={() => (p.locked && !here ? setAsking({ account: a.id, profile: p }) : use(a.id, p.index))}>
                      <Avatar name={p.name} color={p.color} img={avatarImage(p, pictures)} size={88} />
                      <span>{p.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p class="quiet">{tr("This account has to be signed in again.")} <button type="button" class="text" onClick={onAdd}>{tr("Sign in")}</button></p>
          )}
        </section>
      ))}
      <Button icon="plus" onClick={onAdd}>{tr("Add a Nuvio account")}</Button>
      {asking && <Pin {...asking} onClose={() => setAsking(null)} />}
    </div>
  );
}
