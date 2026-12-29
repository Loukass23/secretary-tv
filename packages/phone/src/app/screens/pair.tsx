import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useState } from "preact/hooks";
import { readShort } from "../../relay/protocol.ts";
import { go } from "../nav.ts";
import { findShort, pair } from "../remote.ts";
import { Button, Field, say, Spinner } from "../ui.tsx";

const WHY: Record<string, () => string> = {
  expired: () => tr("This code was used or ran out. The TV shows a new one each time."),
  full: () => tr("This TV has twelve phones already. Remove one in its Settings, under Phones."),
  offline: () => tr("No connection. Try again."),
  busy: () => tr("Too many tries just now. Wait a minute."),
};
const reason = (why: string) => (WHY[why] ?? WHY.expired)();

/** How to pair, and the field for the letters the TV shows. */
export function PairHelp({ onDone }: { onDone?: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const connect = async () => {
    const short = readShort(typed);
    if (!short) return setWhy(tr("The code has eight letters and digits"));
    setBusy(true);
    setWhy("");
    try {
      const { tv, code } = await findShort(short);
      const p = await pair(tv, code);
      say(tr("Connected to {tv}", { tv: p.name }));
      onDone?.();
    } catch (e) {
      setWhy(reason((e as Error).message));
    }
    setBusy(false);
  };
  return (
    <div class="stack">
      <ol class="steps">
        <li>{tr("On the TV, open Secretary's search, or Settings, under Phones.")}</li>
        <li>{tr("Scan the code there with this phone's camera, or type the letters under it here.")}</li>
      </ol>
      <form class="stack" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
        <Field label={tr("Code on the TV")} value={typed} onValue={setTyped} placeholder="ABCD-EFGH" maxLength={12} autocomplete="off" hint={why} />
        <Button primary type="submit" busy={busy}>{tr("Connect")}</Button>
      </form>
    </div>
  );
}

export function Pair({ tv, code }: { tv: string; code: string }) {
  const [why, setWhy] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    setWhy(null);
    pair(tv, code).then(
      (p) => {
        say(tr("Connected to {tv}", { tv: p.name }));
        go("#/tv", true);
      },
      (e: Error) => setWhy(e.message),
    );
  }, [tv, code, turn]);
  return (
    <div class="page-pad">
      <h1>{tr("Connect a TV")}</h1>
      {why === null ? <Spinner label={tr("Connecting…")} /> : (
        <>
          <p role="alert">{reason(why)}</p>
          {why === "offline" ? <Button primary onClick={() => setTurn((n) => n + 1)}>{tr("Try again")}</Button> : <PairHelp onDone={() => go("#/tv", true)} />}
        </>
      )}
    </div>
  );
}
