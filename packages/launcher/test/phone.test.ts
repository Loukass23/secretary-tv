import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } } });
const { setOwner, storeFor, currentOwner } = await import("@secretary/catalog-kit/src/lib/owner.ts");
const { keepKidsLock, MANAGED_KEY } = await import("@secretary/catalog-kit/src/lib/profilemode.ts");
const { childHere, mayOpen, onPhone, phonesKept, phoneState, setPhoneState, showCode, tvName } = await import("../src/phone.ts");
const { offerControls, nowPlaying, onPlayer, runPlayer } = await import("@secretary/catalog-kit/src/lib/playerremote.ts");

const watch = (owner: string | null, managed?: unknown) => {
  setOwner(owner);
  if (managed !== undefined) storeFor(currentOwner).setItem(MANAGED_KEY, JSON.stringify(managed));
};
beforeEach(() => {
  setOwner(null);
  kept.clear();
});

test("on a child's profile a phone opens only what the child's lists describe", async () => {
  const film = { type: "movie" as const, id: "tt0000001" };
  const asked: string[] = [];
  const knows = (yes: boolean) => async (type: string, id: string) => (asked.push(`${type} ${id}`), yes);
  watch("user:1", null);
  assert.equal(await mayOpen(film, knows(false)), true, "an adult's profile opens anything");
  assert.deepEqual(asked, []);
  watch("user:2", { kids: true });
  assert.equal(await mayOpen(film, knows(false)), false);
  assert.equal(await mayOpen(film, knows(true)), true);
  assert.equal(await mayOpen(film, () => Promise.reject(new Error("offline"))), false, "no answer is a no");
  watch("user:3");
  assert.equal(await mayOpen(film, knows(false)), false, "nor before it is known whose profile it is");
});

test("a child lets no phone and no account in, also once nobody is picked after them", () => {
  watch("user:1", null);
  assert.equal(childHere(), false);
  watch("user:2", { kids: true });
  keepKidsLock();
  assert.equal(childHere(), true);
  setOwner(null);
  assert.equal(childHere(), true);
  watch("user:1", null);
  keepKidsLock();
  assert.equal(childHere(), false);
});

test("the TV remembers whether to listen for a phone, and shows no code without the app's address", () => {
  assert.equal(phonesKept(), 0);
  let told = 0;
  const off = onPhone(() => told++);
  setPhoneState({ phones: [{ id: "a", name: "Pixel", here: true }] });
  assert.deepEqual([phonesKept(), told], [1, 1]);
  setPhoneState({ down: true });
  assert.equal(phonesKept(), 1);
  showCode()();
  assert.equal(phoneState().code, null);
  assert.equal(tvName(), "Samsung TV");
  off();
});

test("the phone's controls go to the player that has the screen, and to nothing after it", () => {
  let told = 0;
  const off = onPlayer(() => told++);
  assert.equal(runPlayer({ act: "toggle" }), false);
  const ran: string[] = [];
  const player = (name: string) => ({ now: () => ({ title: name, pos: 1, dur: 2, playing: true }), run: (a: { act: string }) => (ran.push(`${name} ${a.act}`), true) });
  const first = offerControls(player("one"));
  const second = offerControls(player("two"));
  first();
  assert.equal(nowPlaying()?.title, "two", "the next episode's player is there before the last one goes");
  runPlayer({ act: "seek", to: 5 });
  second();
  assert.deepEqual([nowPlaying(), ran, told], [null, ["two seek"], 3]);
  off();
});
