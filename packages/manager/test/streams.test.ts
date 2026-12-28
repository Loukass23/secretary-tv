import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Outcome, Plan } from "../src/changes.ts";
import { manifestOf, type StreamGive, type StreamsView } from "../src/streams.ts";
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
    { index: 5, name: "Other half", sharesPlugins: true, addons: [addon("one.example", "One")] },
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
  /** Without `as` the order does not say it, like those of before there was a choice. */
  const give = async (profile: number, keep = "", as?: StreamGive) => run({ do: "streams", targets: [at(profile)], ...(as && { give: { [`${linkId}/${profile}`]: as } }), keep: { [`${linkId}/${profile}`]: keep ? await idOf(profile, keep) : "" } });
  const remove = async (profile: number) => (await run({ do: "streams", targets: [at(profile)], remove: true })).apply();
  const undoLast = async () => (await run({ do: "undo", change: (await admin.call<{ id: string }[]>("GET", "/admin/changes")).body[0].id })).apply();
  const setUp = async () => (await admin.call<{ setUp: { profile: number }[] }>("GET", "/admin/streams")).body.setUp.map((x) => x.profile);
  const openAt = (profile: number) => s.streams.open.get(`${linkId}:${profile}`);
  return { ...s, admin, at, run, view, give, remove, undoLast, setUp, openAt, profiles: list[0].profiles };
}
const address = (token: string) => `${STREAMS}/u/${token}/manifest.json`;
const addonAddress = (token: string) => `${STREAMS}/u/${token}/addon/manifest.json`;
/** What of the family's a profile's lists hold, by address. */
const ours = (p: FakeAccount["profiles"][number]) => [p.plugins, p.addons].map((list) => (list ?? []).map((x) => x.url).filter((x) => x.startsWith(STREAMS)));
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

test("as an addon: before the others that give streams, never its own backup, and the plugin goes", async () => {
  const s = await ready();
  const p = s.profiles[0];
  await (await s.give(1, "Two")).apply();
  const { token } = s.openAt(1)!;
  assert.equal((await s.view(1)).has, "plugin");
  assert.deepEqual((await (await s.give(1, "Two", "addon")).apply()).map((o) => o.status), ["done"]);
  assert.deepEqual(ours(p), [[], [addonAddress(token)]], "at the same address");
  assert.equal(s.openAt(1)!.token, token);
  assert.deepEqual(on(p.addons), [["Lists", true], ["Secretary Streams", true], ["One", false], ["Two", true], ["Silent", true]]);
  assert.deepEqual(p.plugins!.map((x) => x.name), ["Other", "Last"]);

  const v = await s.view(1);
  assert.deepEqual([v.has, v.setUp, v.addons.map((a) => a.name), v.silent], ["addon", true, ["One", "Two"], ["Silent"]]);
  assert.equal((await s.give(1, "Two", "addon")).plans[0].token, undefined, "a second time changes nothing");
  await (await s.give(1, "", "addon")).apply();
  assert.deepEqual(on(p.addons).slice(1, 4), [["Secretary Streams", true], ["One", false], ["Two", false]], "without a backup it stays on itself");
  const itself = createHash("sha256").update(addonAddress(token)).digest("base64url").slice(0, 16);
  assert.equal((await s.run({ do: "streams", targets: [s.at(1)], give: { [`${s.at(1).linkId}/1`]: "addon" }, keep: { [`${s.at(1).linkId}/1`]: itself } })).plans[0].error, "changed-meanwhile");
});

test("both, one or the other: what is not given goes, and undo brings it back at the same open address", async () => {
  const s = await ready();
  const p = s.profiles[1];
  const { plans, apply } = await s.give(2, "Two", "both");
  assert.deepEqual(plans[0].lines.map((l) => [l.section, l.what, l.name]), [["addons", "add", "Secretary Streams"], ["plugins", "add", "Streams"]]);
  assert.ok(!JSON.stringify(plans).includes("/u/"));
  await apply();
  const { token } = s.openAt(2)!;
  const both = [[address(token)], [addonAddress(token)]];
  assert.deepEqual([ours(p), (await s.view(2)).has], [both, "both"]);

  // The server is not needed for an address that stays open.
  s.streams.state.down = true;
  await (await s.give(2, "Two", "addon")).apply();
  assert.deepEqual([ours(p), p.plugins], [[[], both[1]], []], "the list of plugins may end up empty");
  await s.undoLast();
  assert.deepEqual(ours(p), both);
  await (await s.give(2, "Two", "plugin")).apply();
  assert.deepEqual([ours(p), on(p.addons)], [[both[0], []], [["Two", true]]]);
  await s.undoLast();
  assert.deepEqual([ours(p), s.openAt(2)!.token], [both, token]);
  s.streams.state.down = false;

  assert.deepEqual((await s.remove(2)).map((o) => o.status), ["done"]);
  assert.deepEqual([ours(p), on(p.addons), s.openAt(2), (await s.view(2)).has], [[[], []], [["Two", true]], undefined, null]);
  await s.undoLast();
  const again = s.openAt(2)!.token;
  assert.notEqual(again, token);
  assert.deepEqual(ours(p), [[address(again)], [addonAddress(again)]], "both at the one new address");
});

test("the address follows the addon alone too, and an app may write it shorter", async () => {
  const s = await ready();
  const p = s.profiles[1];
  await (await s.give(2, "Two", "addon")).apply();
  const { token } = s.openAt(2)!;
  await s.undoLast();
  assert.deepEqual([ours(p), s.openAt(2)], [[[], []], undefined]);

  await (await s.give(2, "Two", "addon")).apply();
  assert.notEqual(s.openAt(2)!.token, token);
  const short = addonAddress(s.openAt(2)!.token).replace("/manifest.json", "");
  p.addons = p.addons!.map((r) => (r.url.startsWith(STREAMS) ? { ...r, url: short } : r));
  const { linkId } = s.at(2);
  const look = { do: "look", target: s.at(2), name: "Movies" };
  await (await s.run(look)).apply();
  assert.ok(s.openAt(2), "still in the list");
  await s.undoLast();
  assert.deepEqual(ours(p), [[], [short]], "a change about something else leaves it as written");
  await s.admin.call("PUT", `/admin/streams/${linkId}/2`, { lang: "en" });
  assert.equal(s.openAt(2)!.lang, "en");
});

test("a list is never emptied of what is not the family's", async () => {
  const s = await ready();
  const p = s.profiles[1];
  p.addons = [];
  await (await s.give(2, "", "addon")).apply();
  assert.deepEqual((await (await s.give(2, "", "plugin")).apply()).map((o) => o.status), ["done"], "its own row alone may go");
  assert.deepEqual([p.addons, p.plugins!.length], [[], 1]);

  // A copy has no such leave.
  p.addons = [addon("two.example", "Two")];
  s.profiles[2].sharesAddons = false;
  const copy = { do: "copy", from: s.at(3), targets: [s.at(2)], sections: ["addons"], how: "replace" };
  assert.equal((await s.run(copy)).plans[0].error, "would-empty");
  assert.equal((await s.run({ ...copy, sections: ["plugins"] })).plans[0].error, "would-empty");
});

test("a copy of the addon gets an address of its own, once, in both lists", async () => {
  const s = await ready();
  await (await s.give(1, "Two", "both")).apply();
  for (const how of ["replace", "add"]) {
    const copy = { do: "copy", from: s.at(1), targets: [s.at(2)], sections: ["addons", "plugins"], how };
    await (await s.run(copy)).apply();
    const [a, b] = [s.openAt(1)!.token, s.openAt(2)!.token];
    assert.notEqual(a, b);
    assert.deepEqual(ours(s.profiles[1]), [[address(b)], [addonAddress(b)]], how);
    assert.equal((await s.run(copy)).plans[0].token, undefined, how);
  }
});

test("what an order gives is checked, and an older one gives the plugin", async () => {
  const s = await ready();
  const { linkId } = s.at(2);
  for (const give of ["addon", { [`${linkId}/2`]: "all" }, { [`${linkId}/2`]: true }]) {
    assert.equal((await s.admin.call<{ error: string }>("POST", "/plan", { order: { do: "streams", targets: [s.at(2)], give } })).body.error, "bad-request");
  }
  await (await s.run({ do: "streams", targets: [s.at(2)] })).apply();
  assert.deepEqual(ours(s.profiles[1]).map((x) => x.length), [1, 0]);
});

test("shared lists: a profile takes only what its own list can hold, and profile 1's are left alone", async () => {
  const s = await ready();
  const shares = async (n: number) => { const v = await s.view(n); return [v.sharesPlugins, v.sharesAddons]; };
  assert.deepEqual([await shares(1), await shares(3), await shares(4)], [[false, false], [true, true], [false, true]]);
  assert.equal((await s.run({ do: "streams", targets: [s.at(3)] })).plans[0].error, "streams-shares");
  assert.deepEqual((await (await s.run({ do: "streams", targets: [s.at(4)] })).apply()).map((o) => o.status), ["done"]);
  assert.deepEqual([s.profiles[3].addons, s.profiles[3].plugins!.length], [undefined, 1]);

  // Each takes what its own list can hold, and no more.
  const errors = async (n: number) => { const out = []; for (const as of ["plugin", "addon", "both"] as const) out.push((await s.give(n, "", as)).plans[0].error); return out; };
  const no = "streams-shares";
  assert.deepEqual([await errors(3), await errors(4), await errors(5)], [[no, no, no], [undefined, no, no], [no, undefined, no]]);
  await (await s.give(5, "One", "addon")).apply();
  assert.deepEqual([s.profiles[4].plugins, on(s.profiles[4].addons)], [undefined, [["Secretary Streams", true], ["One", true]]]);
  assert.deepEqual([(await s.view(5)).has, (await s.view(4)).has, (await s.view(3)).has], ["addon", "plugin", null]);
  await s.remove(5);
  assert.deepEqual([on(s.profiles[4].addons), s.openAt(5)], [[["One", true]], undefined]);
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
