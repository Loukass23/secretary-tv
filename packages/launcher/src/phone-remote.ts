// The phone as the TV's remote (docs/phone.md): each of its keys becomes the one the TV's own remote sends, so every
// screen that works with the remote works with the phone. Home is Secretary's own (app.tsx).
import type { RemoteKey } from "@secretary/phone/src/relay/protocol.ts";
import { HOLD_MS } from "@secretary/tv-kit/src/use-hold.ts";

const CODES: Record<Exclude<RemoteKey, "home">, readonly [name: string, code: number]> = {
  up: ["ArrowUp", 38], down: ["ArrowDown", 40], left: ["ArrowLeft", 37], right: ["ArrowRight", 39], ok: ["Enter", 13], back: ["Escape", 27],
};
const TAP_MS = 40;

/** Pressed and let go, or held long enough to open a menu. To what has the focus: while the TV's keyboard is open, the keys are its own. */
export function pressKey(key: Exclude<RemoteKey, "home">, hold = false, to: () => EventTarget = () => document.activeElement ?? document.body): void {
  const [name, keyCode] = CODES[key];
  const send = (type: string) => to().dispatchEvent(new KeyboardEvent(type, { key: name, code: name, keyCode, bubbles: true, cancelable: true }));
  send("keydown");
  setTimeout(() => send("keyup"), hold ? HOLD_MS + 60 : TAP_MS);
}
