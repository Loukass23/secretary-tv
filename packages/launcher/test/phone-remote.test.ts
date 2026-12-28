import { test } from "node:test";
import assert from "node:assert/strict";
import { KEYS } from "@secretary/phone/src/relay/protocol.ts";
import { keyName } from "@secretary/tv-kit/src/use-keys.ts";
import { createOkHold, HOLD_MS } from "@secretary/tv-kit/src/use-hold.ts";
import { pressKey } from "../src/phone-remote.ts";

class Key extends Event {
  keyCode: number;
  key: string;
  constructor(type: string, init: { key: string; keyCode: number } & EventInit) {
    super(type, init);
    [this.key, this.keyCode] = [init.key, init.keyCode];
  }
}
Object.assign(globalThis, { KeyboardEvent: Key });

test("each key of the phone is the one the TV's remote sends, let go after it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const to = new EventTarget();
  const got: string[] = [];
  for (const type of ["keydown", "keyup"]) to.addEventListener(type, (e) => got.push(`${type} ${keyName(e as unknown as KeyboardEvent)}`));
  for (const key of KEYS) if (key !== "home") (pressKey(key, false, () => to), t.mock.timers.tick(50));
  assert.deepEqual(got, ["Up", "Down", "Left", "Right", "Enter", "Back"].flatMap((k) => [`keydown ${k}`, `keyup ${k}`]));
});

test("OK opens a menu when it was held on the phone, and only then", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const to = new EventTarget();
  const did: string[] = [];
  const hold = createOkHold(() => did.push("short"), () => did.push("menu"), HOLD_MS, { set: (fn, ms) => setTimeout(fn, ms), clear: (x) => clearTimeout(x as ReturnType<typeof setTimeout>) });
  to.addEventListener("keydown", () => hold.down());
  to.addEventListener("keyup", () => hold.up());
  pressKey("ok", false, () => to);
  t.mock.timers.tick(2000);
  pressKey("ok", true, () => to);
  t.mock.timers.tick(2000);
  assert.deepEqual(did, ["short", "menu"]);
  assert.equal(hold.holding(), false);
});
