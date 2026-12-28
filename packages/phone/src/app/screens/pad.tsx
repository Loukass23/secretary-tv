// The phone as the TV's remote, and who watches there.
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useRef } from "preact/hooks";
import type { RemoteKey } from "../../relay/protocol.ts";
import { whyNot } from "../actions.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { ask, type Tv } from "../remote.ts";
import { createStore, useStore } from "../store.ts";
import { Avatar, Button, say, Sheet } from "../ui.tsx";
import { images } from "./profiles.tsx";

/** The TV whose people are shown to pick from. */
const asking = createStore<string | null>(null);

const HOLD_MS = 420;
/** A held arrow, as the TV's own remote repeats it. */
const REPEAT = { after: 380, every: 150 };
/** Presses the TV has not answered yet: a held arrow waits for it instead of running on after the finger is gone. */
let unanswered = 0;

async function press(tv: string, key: RemoteKey, hold = false): Promise<void> {
  unanswered++;
  const r = await ask(tv, { do: "key", key, ...(hold && { hold: true as const }) });
  unanswered--;
  if (!r.ok) say(whyNot(r.why));
}

/** What a key does under a finger: an arrow at once and again while it is held, OK when let go or, held, for the menu. */
function useKeys(tv: string) {
  const s = useRef({ wait: 0, every: 0, key: null as RemoteKey | null });
  const stop = () => {
    clearTimeout(s.current.wait);
    clearInterval(s.current.every);
    s.current.key = null;
  };
  useEffect(() => {
    window.addEventListener("blur", stop);
    return () => (window.removeEventListener("blur", stop), stop());
  }, [tv]);
  return (key: RemoteKey) => ({
    onPointerDown(e: PointerEvent) {
      if (e.button !== 0) return;
      stop();
      s.current.key = key;
      navigator.vibrate?.(10);
      if (key === "ok") {
        s.current.wait = window.setTimeout(() => {
          stop();
          navigator.vibrate?.(24);
          void press(tv, key, true);
        }, HOLD_MS);
        return;
      }
      void press(tv, key);
      if (key === "back" || key === "home") return;
      s.current.wait = window.setTimeout(() => {
        s.current.every = window.setInterval(() => unanswered < 3 && void press(tv, key), REPEAT.every);
      }, REPEAT.after);
    },
    onPointerUp() {
      if (s.current.key === "ok" && key === "ok") void press(tv, key);
      stop();
    },
    onPointerCancel: stop,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    // A keyboard or a screen reader: no finger came before it.
    onClick: (e: MouseEvent) => void (e.detail === 0 && press(tv, key)),
  });
}

const ways = (): { key: RemoteKey; icon: IconName; label: string }[] => [
  { key: "up", icon: "up", label: tr("Up") },
  { key: "left", icon: "back", label: tr("Left") },
  { key: "right", icon: "right", label: tr("Right") },
  { key: "down", icon: "down", label: tr("Down") },
];

export function Pad({ tv }: { tv: Tv }) {
  const on = useKeys(tv.id);
  return (
    <section class="remote" aria-label={tr("Remote")}>
      <div class="dpad">
        {ways().map((w) => <button key={w.key} type="button" class={`is-${w.key}`} aria-label={w.label} {...on(w.key)}><Icon name={w.icon} size={30} /></button>)}
        <button type="button" class="is-ok" aria-label={tr("OK. Hold for the menu")} {...on("ok")}>OK</button>
      </div>
      <div class="remote-more">
        <button type="button" class="btn" {...on("back")}><Icon name="back" size={20} /><span>{tr("Back")}</span></button>
        <button type="button" class="btn" {...on("home")}><Icon name="home" size={20} /><span>{tr("Home")}</span></button>
      </div>
      {!tv.state?.playing && <p class="quiet">{tr("Hold OK for a card's menu.")}</p>}
    </section>
  );
}

/** Everyone signed in on the TV. A PIN is typed there, never here. */
export function WhoSheet({ tv, onClose }: { tv: Tv; onClose: () => void }) {
  const pictures = useStore(images);
  const st = tv.state;
  const choose = async (id: string, name: string) => {
    onClose();
    const r = await ask(tv.id, { do: "profile", id });
    say(r.ok ? tr("{name} is watching on {tv}", { name, tv: tv.name }) : r.why === "pin" ? tr("Type {name}'s PIN on {tv}", { name, tv: tv.name }) : whyNot(r.why));
  };
  return (
    <Sheet title={tr("Who's watching?")} sub={st?.playing ? tr("What plays on {tv} stops", { tv: tv.name }) : tv.name} onClose={onClose}>
      {st?.people.map((p) => (
        <button key={p.id} type="button" class="line" aria-current={p.on ? "true" : undefined} onClick={() => (p.on ? onClose() : void choose(p.id, p.name))}>
          <Avatar name={p.name} color={p.color} img={p.img ?? pictures.get(p.avatar ?? "")} size={44} />
          <span class="line-text">
            <b>{p.name}</b>
            {(p.on || p.locked) && <small>{p.on ? tr("Watching now") : tr("Has a PIN, typed on the TV")}</small>}
          </span>
          {p.on && <Icon name="check" size={20} />}
        </button>
      ))}
    </Sheet>
  );
}

/** Who watches on the TV, and the way to change it where the TV allows it. */
export function Watching({ tv }: { tv: Tv }) {
  const st = tv.state!;
  return (
    <header class="tv-who">
      {st.who && <Avatar name={st.who.name} color={st.who.color} img={st.who.img} size={52} />}
      <span class="line-text">
        <h1>{tv.name}</h1>
        <p>{st.who ? tr("{name} is watching", { name: st.who.name }) : tr("Nobody is picked there yet")}</p>
      </span>
      {st.can.includes("people") && st.people.length > (st.who ? 1 : 0) && <Button onClick={() => asking.set(tv.id)}>{st.who ? tr("Change") : tr("Pick")}</Button>}
    </header>
  );
}

/** Over the page, so that it outlives the part of it that opened it. */
export function WhoIsWatching({ tv }: { tv: Tv }) {
  return useStore(asking) === tv.id ? <WhoSheet tv={tv} onClose={() => asking.set(null)} /> : null;
}
