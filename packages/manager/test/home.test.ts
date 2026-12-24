import { test } from "node:test";
import assert from "node:assert/strict";
import type { Outcome, Plan } from "../src/changes.ts";
import type { AccountView } from "../src/links.ts";
import type { FakeAccount } from "./fake-nuvio.ts";
import { setup } from "./harness.ts";

const accounts = (): FakeAccount[] => [{ id: "home", profiles: [{ index: 1, name: "Parents" }, { index: 2, name: "Lea" }] }];
type Home = { kids: boolean; cards: Record<string, boolean>; auto: string[]; lang?: string };

async function ready() {
  const list = accounts();
  const s = setup({ accounts: list, edge: true });
  const admin = await s.admin();
  const { linkId } = await s.link(admin, "home");
  const at = (profile: number) => ({ linkId: linkId!, profile });
  const plan = async (order: Record<string, unknown>) => (await admin.call<Plan[]>("POST", "/plan", { order })).body;
  const run = async (order: Record<string, unknown>) => {
    const plans = await plan(order);
    const tokens = Object.fromEntries(plans.flatMap((p) => (p.token ? [[`${p.linkId}/${p.profile}`, p.token]] : [])));
    return { lines: plans[0].lines.filter((l) => l.section === "home").map((l) => `${l.what} ${l.name}${l.to ? ` ${l.to}` : ""}`), out: (await admin.call<Outcome[]>("POST", "/apply", { order, tokens })).body };
  };
  const key = (n: number) => `${linkId}/${n}`;
  const home = (n: number) => list[0].profiles[n - 1].settings?.secretary as Home | undefined;
  return { ...s, admin, at, plan, run, key, home, profiles: list[0].profiles, tv: (n: number, kit: string) => run({ do: "tv", targets: [at(n)], off: false, kit: { [key(n)]: kit } }), hand: (n: number, cards: Record<string, boolean>) => run({ do: "home", targets: [at(n)], cards: { [key(n)]: cards } }) };
}

test("a set without anime takes the Anime card off, and the next set puts it back", async () => {
  const s = await ready();
  assert.deepEqual((await s.tv(1, "general")).lines, ["change lang fr", "off anime"]);
  assert.deepEqual(s.home(1)?.cards, { anime: false });
  assert.deepEqual((await s.tv(1, "films")).lines, ["off shows"]);
  assert.deepEqual((await s.tv(1, "anime")).lines, ["on shows", "on anime"]);
  assert.deepEqual([s.home(1)?.cards, s.home(1)?.auto], [{}, []], "nothing left to say of the cards");
  assert.equal((await s.plan({ do: "tv", targets: [s.at(1)], off: false }))[0].token, undefined, "a second time changes nothing");
});

test("a card chosen by hand outlives a change of set", async () => {
  const s = await ready();
  await s.tv(1, "general");
  assert.deepEqual((await s.hand(1, { anime: true, youtube: false })).lines, ["on anime", "off youtube"]);
  assert.deepEqual((await s.tv(1, "films")).lines, ["off shows"]);
  assert.deepEqual([s.home(1)?.cards, s.home(1)?.auto], [{ shows: false, anime: true, youtube: false }, ["shows"]]);
});

test("a home change is undone, and leaves the TV's and Nuvio's own settings alone", async () => {
  const s = await ready();
  s.profiles[0].settings = { tv: { theme: "dark" }, "secretary-tv": { v: 1, cards: { apps: false } } };
  await s.hand(1, { anime: false });
  const [change] = (await s.admin.call<{ id: string; reason: string }[]>("GET", "/admin/changes")).body;
  assert.equal(change.reason, "home");
  const undo = await s.run({ do: "undo", change: change.id });
  assert.deepEqual([undo.lines, undo.out[0].status], [["remove lang", "on anime"], "done"]);
  assert.deepEqual(s.profiles[0].settings, { secretary: {}, tv: { theme: "dark" }, "secretary-tv": { v: 1, cards: { apps: false } } });
});

test("the kids group reaches the TV with the set-up, and the dashboard tells how the home is", async () => {
  const s = await ready();
  await s.hand(2, { weather: false });
  const tagged = await s.admin.call("PUT", `/admin/tags/${s.at(2).linkId}/2`, { tags: ["kids"] });
  assert.equal(tagged.status, 200, JSON.stringify(tagged.body));
  assert.deepEqual((await s.run({ do: "tv", targets: [s.at(2)], off: false })).lines, ["on kids"], "its language was told with the cards");
  const view = (await s.admin.call<AccountView[]>("GET", "/accounts?fresh=1")).body[0].profiles;
  assert.deepEqual(view.map((p) => p.home), [{ kids: false, cards: {} }, { kids: true, cards: { weather: false }, lang: "fr" }]);
});

test("a server without the settings store still gets its collections, and says so for the cards", async () => {
  const s = await ready();
  s.nuvio.state.noSettings = true;
  const { lines, out } = await s.tv(1, "general");
  assert.deepEqual([lines, out[0].status], [[], "done"]);
  assert.equal((await s.plan({ do: "home", targets: [s.at(1)], cards: { [s.key(1)]: { anime: false } } }))[0].error, "no-settings-store");
  assert.equal((await s.admin.call<AccountView[]>("GET", "/accounts?fresh=1")).body[0].profiles[0].home, null);
});

test("the TV is told the profile's language, again when it changes, and undo takes it back", async () => {
  const s = await ready();
  const choose = async (lang: string) => assert.equal((await s.admin.call("PUT", `/admin/locales/${s.at(1).linkId}/1`, { lang, region: "FR", details: false })).status, 200);
  await choose("en");
  assert.deepEqual((await s.hand(1, {})).lines, ["change lang en"]);
  assert.equal(s.home(1)?.lang, "en");
  assert.equal((await s.plan({ do: "home", targets: [s.at(1)], cards: {} }))[0].token, undefined, "told already");
  await choose("fr");
  assert.equal(s.home(1)?.lang, "en", "choosing alone writes nothing on the profile");
  assert.deepEqual((await s.hand(1, { anime: false })).lines, ["change lang fr", "off anime"]);
  const [change] = (await s.admin.call<{ id: string }[]>("GET", "/admin/changes")).body;
  await s.run({ do: "undo", change: change.id });
  assert.deepEqual([s.home(1)?.lang, s.home(1)?.cards], ["en", {}]);
});

test("only known cards, and only an admin", async () => {
  const s = await ready();
  for (const cards of [{ x: { garden: false } }, { x: { anime: "no" } }, { x: null }, null]) {
    assert.equal((await s.admin.call("POST", "/plan", { order: { do: "home", targets: [s.at(1)], cards } })).status, 400);
  }
  const invite = await s.admin.call<{ url: string }>("POST", "/admin/invites", { name: "Lea", role: "member", lang: "en" });
  const lea = await s.invited(invite.body.url, "lea");
  assert.equal((await lea.call("POST", "/plan", { order: { do: "home", targets: [s.at(1)], cards: {} } })).status, 403);
});
