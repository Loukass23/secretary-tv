import { test } from "node:test";
import assert from "node:assert/strict";
import { HOME_CARDS, type NuvioClient, NuvioError } from "@secretary/nuvio";
import { loadOrder } from "@secretary/catalog-kit/src/lib/home/order.ts";
import { HIDDEN_KEY } from "@secretary/catalog-kit/src/lib/home/cards.ts";
import { hiddenCards, kidsCard } from "@secretary/catalog-kit/src/lib/home/choice.ts";
import { loadChoice, loadManaged, markUnsent, saveChoice, syncHome } from "../src/home-prefs.ts";

function memory(init: Record<string, unknown> = {}) {
  const data = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}
const off = (s: ReturnType<typeof memory>) => hiddenCards(loadChoice(s), loadManaged(s));

/** Nuvio's store for one profile. `during`: what happens while an answer is on its way. */
function nuvio(blobs: Record<string, unknown> = {}) {
  const state = { blobs, pushes: 0, gone: false, down: false, during: () => {} };
  const rpc = async (name: string, a: { p_platform: string; p_settings_json?: unknown }) => {
    if (state.down) throw new TypeError("offline");
    if (state.gone) throw new NuvioError(404, "no such function", "PGRST202");
    state.during();
    if (name.includes("push")) {
      state.pushes++;
      state.blobs[a.p_platform] = structuredClone(a.p_settings_json);
      return;
    }
    return a.p_platform in state.blobs ? [{ settings_json: state.blobs[a.p_platform] }] : [];
  };
  return { state, client: { rpc } as unknown as NuvioClient };
}

test("a card is as the viewer chose, else as the manager did, else shown", () => {
  assert.deepEqual(hiddenCards({}, {}), []);
  assert.deepEqual(hiddenCards({}, { anime: false, shows: false }), ["shows", "anime"]);
  assert.deepEqual(hiddenCards({ anime: true, weather: false, "nuvio:x": false, "nuvio:y": true }, { anime: false }), ["weather", "nuvio:x"]);
});

test("the cards an older Secretary took off stay off", () => {
  const s = memory({ [HIDDEN_KEY]: ["anime", "nuvio:x"] });
  assert.deepEqual(off(s), ["anime", "nuvio:x"]);
  saveChoice(s, { ...loadChoice(s), anime: true });
  assert.deepEqual(off(s), ["nuvio:x"]);
});

test("the manager's choice arrives, and a card put back on the TV stays and is sent", async () => {
  const n = nuvio({ secretary: { v: 1, kids: false, cards: { anime: false }, auto: ["anime"] } });
  const s = memory();
  await syncHome(n.client, 1, s);
  assert.deepEqual([off(s), n.state.pushes], [["anime"], 0]);
  saveChoice(s, { anime: true });
  markUnsent(s);
  await syncHome(n.client, 1, s);
  await syncHome(n.client, 1, s);
  assert.deepEqual([off(s), n.state.pushes], [[], 1]);
  const other = memory();
  await syncHome(n.client, 1, other);
  assert.deepEqual(off(other), [], "another TV has the same home");
  delete n.state.blobs.secretary;
  await syncHome(n.client, 1, s);
  assert.deepEqual(loadManaged(s), {});
});

test("what a TV had before is the profile's from the first time; after that the last change wins", async () => {
  const n = nuvio();
  const s = memory({ [HIDDEN_KEY]: ["weather"], "nest.cardOrder": ["shows", "cinema"] });
  await syncHome(n.client, 1, s);
  assert.deepEqual(n.state.blobs["secretary-tv"], { v: 1, cards: { weather: false }, order: ["shows", "cinema"] });
  n.state.blobs["secretary-tv"] = { v: 1, cards: { apps: false }, order: ["cinema"] };
  await syncHome(n.client, 1, s);
  assert.deepEqual([off(s), loadOrder(s)], [["apps"], ["cinema"]]);
});

test("offline, or without a settings store, the TV keeps its own and sends it later", async () => {
  const n = nuvio();
  const s = memory();
  saveChoice(s, { shows: false });
  markUnsent(s);
  n.state.down = true;
  await assert.rejects(syncHome(n.client, 1, s));
  n.state.down = false;
  n.state.gone = true;
  await syncHome(n.client, 1, s);
  assert.deepEqual([off(s), n.state.pushes], [["shows"], 0]);
  n.state.gone = false;
  await syncHome(n.client, 1, s);
  assert.equal(n.state.pushes, 1);
});

test("a choice made while another is on its way is not lost", async () => {
  const n = nuvio();
  const s = memory();
  saveChoice(s, { shows: false });
  markUnsent(s);
  let once = true;
  n.state.during = () => {
    if (!once || n.state.pushes) return;
    once = false;
    saveChoice(s, { shows: false, apps: false });
    markUnsent(s);
  };
  await syncHome(n.client, 1, s);
  assert.deepEqual((n.state.blobs["secretary-tv"] as { cards: unknown }).cards, { shows: false, apps: false });
  saveChoice(s, { apps: false });
  markUnsent(s);
  await syncHome(n.client, 1, s);
  assert.deepEqual(off(s), ["apps"]);
});

test("a child's home has no card that shows or leads to everyone's titles", () => {
  const all = [...HOME_CARDS, "assistant", "add", "nuvio:sectv:kids", "nuvio:sectv:discover", "nuvio:mine"];
  assert.deepEqual(all.filter(kidsCard), ["weather", "cinema", "shows", "nuvio:sectv:kids"]);
});

test("a server without the settings store has answered: no profile waits for ever", async () => {
  const n = nuvio();
  n.state.gone = true;
  const s = memory();
  assert.equal(s.getItem("nest.managedHome"), null);
  await syncHome(n.client, 1, s);
  assert.equal(s.getItem("nest.managedHome"), "null");
});

test("odd objects are read for what they are worth", async () => {
  const n = nuvio({ secretary: { cards: { anime: "no", shows: false, garden: false } }, "secretary-tv": { cards: { assistant: false, apps: false }, order: "x" } });
  const s = memory();
  await syncHome(n.client, 1, s);
  assert.deepEqual([off(s), loadOrder(s)], [["shows", "apps"], []]);
});
