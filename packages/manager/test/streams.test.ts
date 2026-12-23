import { test } from "node:test";
import assert from "node:assert/strict";
import type { Outcome, Plan } from "../src/changes.ts";
import { manifestOf, type StreamsView } from "../src/streams.ts";
import type { FakeAccount } from "./fake-nuvio.ts";
import { setup, STREAMS } from "./harness.ts";

const addon = (host: string, name: string, enabled = true) => ({ url: `https://${host}/ADDON-KEY/manifest.json`, name, enabled });
const accounts = (): FakeAccount[] => [{
  id: "home",
  profiles: [
    { index: 1, name: "Parents",
      addons: [addon("lists.example", "Lists"), addon("one.example", "One"), addon("two.example", "Two"), addon("silent.example", "Silent")],
      plugins: [{ url: "https://other.example/manifest.json", name: "Other" }, { url: `${STREAMS}/OWNER-KEY/manifest.json`, name: "Old" }, { url: "https://last.example/x.cs3", name: "Last", repo_type: "DEX" }] },
    { index: 2, name: "Films", addons: [addon("two.example", "Two")] },
    { index: 3, name: "Follower", sharesPlugins: true, sharesAddons: true },
    { index: 4, name: "Half", sharesAddons: true },
  ],
}];
const GIVES = { "lists.example": ["catalog", "meta"], "one.example": ["stream"], "two.example": [{ name: "stream", types: ["movie"] }, "catalog"] };

async function ready(options: Parameters<typeof setup>[0] = {}) {
  const list = accounts();
  const s = setup({ accounts: list, streamAddons: GIVES, ...options });
  const admin = await s.admin();
  const { linkId } = await s.link(admin, "home");
  const at = (profile: number) => ({ linkId: linkId!, profile });
  const run = async (order: Record<string, unknown>) => {
    const plans = (await admin.call<Plan[]>("POST", "/plan", { order })).body;
    const tokens = Object.fromEntries(plans.flatMap((p) => (p.token ? [[`${p.linkId}/${p.profile}`, p.token]] : [])));
    return { plans, apply: async () => (await admin.call<Outcome[]>("POST", "/apply", { order, tokens })).body };
  };
  const view = async (profile: number) => (await admin.call<StreamsView>("GET", `/admin/streams/${linkId}/${profile}`)).body;
  const idOf = async (profile: number, name: string) => (await view(profile)).addons.find((a) => a.name === name)!.id;
  const give = async (profile: number, keep = "") => run({ do: "streams", targets: [at(profile)], keep: { [`${linkId}/${profile}`]: keep ? await idOf(profile, keep) : "" } });
  const undoLast = async () => (await run({ do: "undo", change: (await admin.call<{ id: string }[]>("GET", "/admin/changes")).body[0].id })).apply();
  const setUp = async () => (await admin.call<{ setUp: { profile: number }[] }>("GET", "/admin/streams")).body.setUp.map((x) => x.profile);
  const openAt = (profile: number) => s.streams.open.get(`${linkId}:${profile}`);
  return { ...s, admin, at, run, view, give, undoLast, setUp, openAt, profiles: list[0].profiles };
}
const address = (token: string) => `${STREAMS}/u/${token}/manifest.json`;
const on = (list: { name?: string | null; enabled?: boolean }[] = []) => list.map((a) => [a.name, a.enabled !== false]);

test("the view names a profile's stream addons and those that do not answer, and no address", async () => {
  const s = await ready();
  const v = await s.view(1);
  assert.deepEqual(v.addons.map((a) => [a.name, a.host, a.enabled]), [["One", "one.example", true], ["Two", "two.example", true]]);
  assert.deepEqual([v.silent, v.setUp], [["Silent"], false]);
  assert.ok(!JSON.stringify(v).includes("ADDON-KEY"));
});

test("a set-up swaps the old address in its place and leaves one stream addon on; undo closes the address", async () => {
  const s = await ready();
  const p = s.profiles[0], before = structuredClone(p);
  const { plans, apply } = await s.give(1, "Two");
  assert.equal(s.streams.open.size, 0, "a preview tells nobody");
  assert.deepEqual(await s.setUp(), []);
  assert.ok(!/ADDON-KEY|OWNER-KEY|\/u\//.test(JSON.stringify(plans)), "no address in what the browser gets");
  assert.deepEqual((await apply()).map((o) => o.status), ["done"]);
  const opened = s.openAt(1)!;
  assert.deepEqual([opened.lang, opened.scope], ["fr", ""]);
  assert.deepEqual(p.plugins!.map((x) => x.url), [before.plugins![0].url, address(opened.token), before.plugins![2].url]);
  assert.deepEqual(on(p.addons), [["Lists", true], ["One", false], ["Two", true], ["Silent", true]]);
  assert.deepEqual(await s.setUp(), [1]);

  assert.equal((await s.give(1, "Two")).plans[0].token, undefined, "a second time changes nothing");
  await (await s.give(1, "One")).apply();
  assert.deepEqual(on(p.addons).slice(1, 3), [["One", true], ["Two", false]], "the backup can be changed for one that is off");
  await s.undoLast();
  assert.equal(s.openAt(1)!.token, opened.token);

  const s2 = await ready();
  await (await s2.give(1)).apply();
  assert.deepEqual(on(s2.profiles[0].addons).slice(1, 3), [["One", false], ["Two", false]], "no backup");
  await s2.undoLast();
  assert.deepEqual(s2.profiles[0].plugins!.map((x) => x.url), before.plugins!.map((x) => x.url));
  assert.equal(s2.streams.open.size, 0);
});

test("removing closes the address; undoing that opens another", async () => {
  const s = await ready();
  await (await s.give(2, "Two")).apply();
  const first = s.openAt(2)!.token;
  const { plans, apply } = await s.run({ do: "streams", targets: [s.at(2)], remove: true });
  assert.equal(plans[0].error, undefined);
  s.streams.state.down = true;
  assert.deepEqual((await apply()).map((o) => o.error), ["streams"]);
  assert.equal(s.profiles[1].plugins!.length, 1, "an address that cannot be closed stays in the list, to try again");
  s.streams.state.down = false;
  await apply();
  assert.deepEqual([s.profiles[1].plugins, s.openAt(2), await s.setUp()], [[], undefined, []]);
  await s.undoLast();
  const second = s.openAt(2)!.token;
  assert.notEqual(second, first);
  assert.equal(s.profiles[1].plugins![0].url, address(second));
});

test("a copy to another profile gets an address of its own, once", async () => {
  const s = await ready();
  await (await s.give(1)).apply();
  const copy = { do: "copy", from: s.at(1), targets: [s.at(2)], sections: ["plugins"], how: "add" };
  assert.deepEqual((await (await s.run(copy)).apply()).map((o) => o.status), ["done"]);
  const [a, b] = [s.openAt(1)!.token, s.openAt(2)!.token];
  assert.notEqual(a, b);
  assert.deepEqual(s.profiles[1].plugins!.map((x) => x.url).filter((x) => x.startsWith(STREAMS)), [address(b)]);
  assert.equal((await s.run(copy)).plans[0].token, undefined);
});

test("language and a set without anime are told to the server, also when they change later", async () => {
  const s = await ready({ edge: true });
  await (await s.give(2)).apply();
  const { linkId } = s.at(2);
  await s.admin.call("PUT", `/admin/locales/${linkId}/2`, { lang: "en", region: "US", details: false });
  assert.deepEqual([s.openAt(2)!.lang, s.openAt(2)!.scope], ["en", ""]);
  await (await s.run({ do: "tv", targets: [s.at(2)], off: false, kit: { [`${linkId}/2`]: "films" } })).apply();
  assert.deepEqual([s.openAt(2)!.lang, s.openAt(2)!.scope], ["en", "general"]);
  const set = async (kit: string) => { await (await s.run({ do: "tv", targets: [s.at(2)], off: false, kit: { [`${linkId}/2`]: kit } })).apply(); return s.openAt(2)!.scope; };
  assert.deepEqual([await set("anime"), await set("general")], ["", "general"]);

  // The server was down when the language changed: the next round tells it.
  s.streams.state.down = true;
  await s.admin.call("PUT", `/admin/locales/${linkId}/2`, { lang: "fr", region: "FR", details: false });
  s.streams.state.down = false;
  assert.equal(s.openAt(2)!.lang, "en");
  await s.services.changes.refreshStreams();
  assert.equal(s.openAt(2)!.lang, "fr");
});

test("shared lists: plugins are refused, addons of profile 1 are left alone", async () => {
  const s = await ready();
  const shares = async (n: number) => { const v = await s.view(n); return [v.sharesPlugins, v.sharesAddons]; };
  assert.deepEqual([await shares(1), await shares(3), await shares(4)], [[false, false], [true, true], [false, true]]);
  assert.equal((await s.run({ do: "streams", targets: [s.at(3)] })).plans[0].error, "streams-shares");
  assert.deepEqual((await (await s.run({ do: "streams", targets: [s.at(4)] })).apply()).map((o) => o.status), ["done"]);
  assert.deepEqual([s.profiles[3].addons, s.profiles[3].plugins!.length], [undefined, 1]);
});

test("an addon that fills a collection stays on", async () => {
  const s = await ready();
  s.profiles[1].collections = [{ id: "c", title: "C", folders: [{ id: "f", title: "F", sources: [{ provider: "addon", addonBaseUrl: "https://two.example/ADDON-KEY", catalogId: "x" }] }] }];
  await (await s.give(2)).apply();
  assert.deepEqual(on(s.profiles[1].addons), [["Two", true]]);
});

test("when the server is down or not set nothing is written, and members cannot do it", async () => {
  const s = await ready();
  s.streams.state.down = true;
  assert.deepEqual((await (await s.give(2)).apply()).map((o) => o.error), ["streams"]);
  assert.equal(s.profiles[1].plugins, undefined);
  const invite = await s.admin.call<{ url: string }>("POST", "/admin/invites", { name: "Kid", role: "member", lang: "en" });
  const kid = await s.invited(invite.body.url, "kid");
  assert.equal((await kid.call<{ error: string }>("POST", "/plan", { order: { do: "streams", targets: [s.at(2)] } })).body.error, "not-yours");
  const bare = await ready({ streamAddons: undefined });
  assert.equal((await bare.run({ do: "streams", targets: [bare.at(2)] })).plans[0].error, "no-streams");
});

test("forgetting an account closes its addresses first", async () => {
  const s = await ready();
  await (await s.give(2)).apply();
  const { linkId } = s.at(2);
  await s.admin.call("POST", `/admin/links/${linkId}/unlink`);
  assert.equal(s.streams.open.size, 1, "the TVs go on until it is removed");
  assert.equal((await s.admin.call("DELETE", `/admin/links/${linkId}`)).status, 200);
  assert.equal(s.streams.open.size, 0);
});

test("manifest addresses are read as apps write them, over https only", () => {
  assert.equal(manifestOf("stremio://a.example/k/manifest.json"), "https://a.example/k/manifest.json");
  assert.equal(manifestOf("https://a.example/k/?x=1"), "https://a.example/k/manifest.json?x=1");
  assert.equal(manifestOf("http://a.example/manifest.json"), null);
});

test("the streams can have another language than the titles", async () => {
  const s = await ready();
  const { linkId } = s.at(2);
  const choose = (lang: string) => s.admin.call<{ error?: string }>("PUT", `/admin/streams/${linkId}/2`, { lang });
  const titles = (lang: string) => s.admin.call("PUT", `/admin/locales/${linkId}/2`, { lang, region: "FR", details: false });
  await titles("en");
  assert.equal((await s.view(2)).lang, "en");
  await choose("bilingual");
  assert.equal(s.streams.open.size, 0, "chosen before the set-up: nothing to tell yet");
  await (await s.give(2)).apply();
  assert.deepEqual([s.openAt(2)!.lang, (await s.view(2)).lang], ["bilingual", "bilingual"]);
  const { token } = s.openAt(2)!;
  await titles("fr");
  assert.equal(s.openAt(2)!.lang, "bilingual", "a choice outlives a change of the titles");

  s.streams.state.down = true;
  assert.equal((await choose("en")).body.error, "streams");
  s.streams.state.down = false;
  assert.equal((await s.view(2)).lang, "bilingual", "what the server was not told is not kept");
  await choose("fr");
  assert.deepEqual([s.openAt(2)!.lang, s.openAt(2)!.token], ["fr", token], "at once, at the same address");
  await titles("en");
  assert.equal(s.openAt(2)!.lang, "en", "the titles' own language is followed again");
  assert.equal((await choose("de")).status, 400);
});
