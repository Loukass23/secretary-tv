import { test } from "node:test";
import assert from "node:assert/strict";
import { createEntryStore, type Entry, WAIT_MS } from "../src/app/entry-store.ts";
import { choiceOf, homeRows, orderOf, setCard, setOrder } from "../src/app/home-store.ts";

const cols = [{ key: "nuvio:a", label: "A" }, { key: "nuvio:b", label: "B" }];
const keys = (r: { key: string }[]) => r.map((x) => x.key);

test("the cards stand as on the TV: the collections after YouTube, then the viewer's order", () => {
  assert.deepEqual(keys(homeRows(cols, null, {})), ["continue", "weather", "calendar", "recent", "cinema", "shows", "anime", "youtube", "nuvio:a", "nuvio:b", "home", "reminders", "apps"]);
  const moved = homeRows(cols, { order: ["nuvio:b", "cinema", "weather"], cards: { anime: true, "nuvio:a": false } }, { anime: false, shows: false });
  assert.deepEqual(keys(moved), ["continue", "nuvio:b", "calendar", "recent", "cinema", "shows", "anime", "youtube", "nuvio:a", "weather", "home", "reminders", "apps"]);
  assert.deepEqual(moved.filter((c) => !c.on).map((c) => c.key), ["shows", "nuvio:a"]);
});

function setup(t: { mock: { timers: { enable(o: { apis: ["setTimeout"] }): void; tick(ms: number): void } } }, value: Record<string, unknown> | null) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const server: { entry: Entry | undefined; pushes: number; down: boolean; during: () => void } = { entry: { value, updatedAt: "1" }, pushes: 0, down: false, during: () => {} };
  let told = 0;
  const store = createEntryStore({
    pull: async () => {
      if (server.down) throw new TypeError("offline");
      return server.entry && structuredClone(server.entry);
    },
    push: async (v, at) => {
      server.during();
      if (at !== server.entry!.updatedAt) return false;
      server.pushes++;
      server.entry = { value: v, updatedAt: `${Number(at) + 1}` };
      return true;
    },
    kept: { get: () => null, set: () => {} },
    onSaved: () => void told++,
  });
  const wait = async () => {
    t.mock.timers.tick(WAIT_MS);
    await store.flush();
  };
  return { server, store, wait, told: () => told };
}

test("only the cards and their order change; what else the TV keeps there stays", async (t) => {
  const { server, store, wait, told } = setup(t, { v: 1, styles: { cinema: { size: "big" } }, apps: ["x"], order: ["shows", "elsewhere"], cards: { weather: false } });
  await store.read();
  store.change(setCard("nuvio:a", false));
  store.change(setOrder(["youtube", "shows"]));
  assert.equal(choiceOf(store.shown.get())["nuvio:a"], false);
  await wait();
  assert.deepEqual(server.entry!.value, { v: 1, styles: { cinema: { size: "big" } }, apps: ["x"], order: ["youtube", "shows", "elsewhere"], cards: { weather: false, "nuvio:a": false } });
  assert.deepEqual([server.pushes, told(), store.saving.get()], [1, 1, "saved"]);
});

test("a TV that writes in between keeps its change, and this one is made on top", async (t) => {
  const { server, store, wait } = setup(t, null);
  await store.read();
  server.during = () => {
    server.during = () => {};
    server.entry = { value: { v: 1, cards: { calendar: false } }, updatedAt: "7" };
  };
  store.change(setCard("anime", false));
  await wait();
  assert.deepEqual([server.entry!.value, store.saving.get()], [{ v: 1, cards: { calendar: false, anime: false } }, "saved"]);
});

test("offline it waits; a server without the store says so", async (t) => {
  const { server, store, wait } = setup(t, null);
  store.change(setCard("anime", false));
  server.down = true;
  await wait();
  assert.deepEqual([store.saving.get(), choiceOf(store.shown.get())], ["failed", { anime: false }]);
  server.down = false;
  await store.flush();
  assert.deepEqual([store.saving.get(), server.pushes], ["saved", 1]);
  server.entry = undefined;
  store.change(setCard("anime", true));
  await wait();
  assert.equal(store.saving.get(), "failed");
  assert.deepEqual(orderOf({ order: ["a", 1, null] }), ["a"]);
});

test("a reading that began before a change was sent does not bring the old state back", async (t) => {
  const { server, store, wait } = setup(t, { v: 1, cards: { weather: false } });
  await store.read();
  let go = () => {};
  const held = new Promise<void>((r) => (go = r));
  const old = structuredClone(server.entry!);
  let slow = true;
  const again = createEntryStore({ pull: async () => { const mine = slow; slow = false; if (mine) await held; return mine ? old : structuredClone(server.entry); }, push: async (v) => ((server.entry = { value: v, updatedAt: "9" }), true), kept: { get: () => null, set: () => {} }, onSaved: () => {} });
  const late = again.read();
  again.change(setCard("anime", false));
  await again.flush();
  go();
  await late;
  assert.deepEqual(choiceOf(again.shown.get()), { weather: false, anime: false });
  await wait();
});
