import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import type { Change, Order, Outcome, Plan } from "../src/changes.ts";
import type { AvatarView } from "../src/avatars.ts";
import { applyRules, linesOf, type Rule, type RuleBody, rulesFor, type Scope, sourceKey } from "../src/rules.ts";
import type { FakeAccount } from "./fake-nuvio.ts";
import { HOUR, setup, URL_ } from "./harness.ts";

const A = "https://a.example/KEY-A/manifest.json";
const B = "https://b.example/manifest.json";
const C = "https://c.example/KEY-C/manifest.json";
const saga = (id: string, title = id) => ({ id, title, folders: [], extra: { kept: true } });

const family = (): FakeAccount[] => [
  {
    id: "home",
    profiles: [
      { index: 1, name: "Parents", addons: [{ url: A, name: "A" }, { url: B, name: "B", enabled: false }], plugins: [{ url: "https://p.example/x", name: "P" }, { url: "https://p.example/dex", name: "Dex", repo_type: "ANDROID_DEX" }], collections: [saga("s1"), saga("s2")], keys: { mdblist: "MDB-SECRET" } },
      { index: 2, name: "Kids", sharesAddons: true, addons: [{ url: C, name: "Hidden" }], avatar_id: "cat" },
      { index: 3, name: "Empty" },
    ],
  },
];

async function world() {
  const accounts = family();
  const s = setup({ accounts });
  const admin = await s.admin();
  const link = (await s.link(admin, "home")).linkId!;
  const at = (profile: number) => ({ linkId: link, profile });
  type As = { call: typeof admin.call };
  const plan = async (order: Order | Record<string, unknown>, as: As = admin) => (await as.call<Plan[]>("POST", "/plan", { order })).body;
  const apply = async (order: Order | Record<string, unknown>, plans: Plan[], as: As = admin) =>
    (await as.call<Outcome[]>("POST", "/apply", { order, tokens: Object.fromEntries(plans.flatMap((p) => (p.token ? [[`${p.linkId}/${p.profile}`, p.token]] : []))) })).body;
  const go = async (order: Order | Record<string, unknown>, as: As = admin) => apply(order, await plan(order, as), as);
  const rule = async (body: Record<string, unknown>, scope: Scope = { type: "family" }) => (await admin.call("POST", "/admin/rules", { mode: "enforce", scope, ...body })).body as { id: string };
  const changes = async () => (await admin.call<Change[]>("GET", "/admin/changes")).body;
  const member = async (name: string, ...profiles: number[]) => {
    const m = await s.invited((await admin.call("POST", "/admin/invites", { name, role: "member" })).body.url as string, name);
    await admin.call("PUT", `/admin/members/${m.id}/grants`, { grants: profiles.map(at) });
    return m;
  };
  const [parents, kids, empty] = accounts[0].profiles;
  return { ...s, admin, link, at, plan, apply, go, rule, changes, member, parents, kids, empty };
}

test("addresses: one key for every way of writing the same one", () => {
  const same = ["https://A.example/x/manifest.json", "stremio://a.example/x/manifest.json", "http://a.example/x/", "a.example/x"];
  assert.equal(new Set(same.map(sourceKey)).size, 1);
  assert.notEqual(sourceKey("https://a.example/x"), sourceKey("https://a.example/X"));
  assert.notEqual(sourceKey("https://a.example/x?k=1"), sourceKey("https://a.example/x?k=2"));
});

test("rules: the narrowest one counts, off exempts, and a block beats a requirement beside it", () => {
  let n = 0;
  const r = (scope: Scope, mode: Rule["mode"], want: "required" | "blocked" = "required"): Rule => ({ id: String(++n), scope, mode, createdAt: n, body: { kind: "addon", url: A, name: "A", want, top: false } as RuleBody });
  const at = { linkId: "l", profile: 2, tags: new Set(["kids", "fr"] as const) };
  const everyone: Scope = { type: "family" }, kids: Scope = { type: "group", tag: "kids" }, fr: Scope = { type: "group", tag: "fr" }, one: Scope = { type: "profile", linkId: "l", profile: 2 };
  const ids = (...rules: Rule[]) => rulesFor(rules, at).map((x) => x.id);
  const wide = r(everyone, "enforce"), block = r(kids, "enforce", "blocked"), need = r(fr, "enforce"), off = r(one, "off"), other = r({ type: "profile", linkId: "l", profile: 3 }, "enforce");
  assert.deepEqual(ids(wide, other), [wide.id]);
  assert.deepEqual(ids(wide, need, block), [block.id]);
  assert.deepEqual(ids(wide, need, block, off), []);
  assert.deepEqual(ids(r(everyone, "off")), []);
});

test("rules: preview writes nothing; applying adds, blocks, orders and sets keys, and keeps the rest", async () => {
  const w = await world();
  await w.rule({ kind: "addon", url: C, name: "C", top: true });
  await w.rule({ kind: "addon", url: "https://a.example/KEY-A", want: "blocked" });
  await w.rule({ kind: "addon", url: B });
  await w.rule({ kind: "plugin", url: "https://p.example/new" });
  await w.rule({ kind: "key", provider: "mdblist", value: "NEW-SECRET" });
  const plans = await w.plan({ do: "rules" });
  assert.equal(w.nuvio.writes.length, 0);
  assert.doesNotMatch(JSON.stringify(plans), /KEY-|SECRET/);
  assert.deepEqual(plans[0].lines.map((l) => [l.section, l.what, l.name]), [
    ["addons", "add", "C"], ["addons", "on", "B"], ["addons", "remove", "A"], ["plugins", "add", "p.example"], ["keys", "change", "mdblist"],
  ]);
  assert.deepEqual((await w.apply({ do: "rules" }, plans)).map((o) => [o.name, o.status]), [["Parents", "done"], ["Kids", "done"], ["Empty", "done"]]);
  assert.deepEqual(w.parents.addons, [{ url: C, name: "C", enabled: true }, { url: B, name: "B", enabled: true }]);
  assert.deepEqual(w.parents.plugins?.map((p) => [p.name, p.repo_type]), [["P", "NUVIO_JS"], ["Dex", "ANDROID_DEX"], ["p.example", "NUVIO_JS"]]);
  assert.equal(w.parents.keys?.mdblist, "NEW-SECRET");
  assert.deepEqual(w.kids.addons, [{ url: C, name: "Hidden" }], "a profile that shares profile 1's addons keeps its own as it was");
  assert.ok(!w.nuvio.writes.some((x) => x.rpc === "sync_push_collections"), "untouched parts are not sent");

  const before = w.nuvio.writes.length;
  assert.ok((await w.plan({ do: "rules" })).every((p) => !p.token && !p.lines.length), "a second look finds nothing to do");
  await w.go({ do: "rules" });
  assert.equal(w.nuvio.writes.length, before);
  assert.doesNotMatch(JSON.stringify([(await w.admin.call("GET", "/admin/rules")).body, await w.changes(), (await w.admin.call("GET", "/admin/events")).body]), /KEY-|SECRET/);
  const raw = w.db.all("SELECT body FROM rules").concat(w.db.all("SELECT before, after FROM changes"));
  assert.ok(raw.every((r) => Object.values(r).every((v) => !/KEY-|SECRET/.test(Buffer.from(v as Uint8Array).toString("latin1")))), "sealed on disk");
});

test("apply: a profile changed since the preview is left alone", async () => {
  const w = await world();
  await w.rule({ kind: "addon", url: C, name: "C" });
  const plans = await w.plan({ do: "rules" });
  w.parents.addons!.push({ url: "https://phone.example/x", name: "Added on the phone" });
  const out = await w.apply({ do: "rules" }, plans);
  assert.deepEqual(out.map((o) => [o.name, o.error ?? o.status]), [["Parents", "changed-meanwhile"], ["Empty", "done"]]);
  assert.equal(w.parents.addons!.length, 3);
  assert.deepEqual(await w.apply({ do: "rules" }, [{ ...plans[0], token: "made-up" }]).then((o) => o[0].error), "changed-meanwhile");
});

test("reads that cannot be trusted stop everything: an empty answer the counts deny, or no answer", async () => {
  const w = await world();
  await w.rule({ kind: "addon", url: C, name: "C" });
  w.nuvio.state.lying = true;
  assert.equal((await w.plan({ do: "rules" }))[0].error, "nuvio");
  w.nuvio.state.lying = false;
  w.nuvio.state.fail = "sync_pull_collections";
  assert.ok((await w.plan({ do: "rules" })).every((p) => p.error === "nuvio" && !p.token));
  w.nuvio.state.fail = "";
  w.nuvio.revoke("home");
  assert.equal((await w.plan({ do: "look", target: w.at(1), name: "X" }))[0].error, "account-signed-out");
  assert.equal(w.nuvio.writes.length, 0);
});

test("undo: puts back exactly what was there, and only the parts that had changed", async () => {
  const w = await world();
  const was = structuredClone(w.parents);
  await w.rule({ kind: "addon", url: A, want: "blocked" });
  await w.rule({ kind: "key", provider: "tmdb", value: "T" });
  await w.go({ do: "rules" });
  const change = (await w.changes()).find((c) => c.name === "Parents")!;
  assert.deepEqual([change.status, change.reason, change.who], ["done", "rules", "lucas"]);
  w.parents.collections!.push(saga("made since"));
  const undo = { do: "undo", change: change.id };
  assert.deepEqual((await w.plan(undo))[0].lines.map((l) => [l.what, l.name]), [["add", "A"], ["remove", "tmdb"]]);
  assert.equal((await w.go(undo))[0].status, "done");
  assert.deepEqual(w.parents.addons, was.addons!.map((a) => ({ enabled: true, ...a })));
  assert.deepEqual(w.parents.keys, was.keys);
  assert.equal(w.parents.collections!.length, 3, "a collection made since stays");
  const [last, first] = (await w.changes()).filter((c) => c.name === "Parents");
  assert.equal(last.reason, "undo");
  assert.ok(first.undoneAt);
  assert.equal((await w.admin.call("POST", "/plan", { order: { do: "undo", change: "nope" } })).body.error, "not-found");
});

test("a write that fails part-way, or does not stick, is said so and can be undone", async () => {
  const w = await world();
  await w.rule({ kind: "addon", url: A, want: "blocked" });
  await w.rule({ kind: "key", provider: "tmdb", value: "T" });
  const order = { do: "rules", targets: [w.at(1)] };
  w.nuvio.state.fail = "sync_push_provider_credentials";
  assert.equal((await w.go(order))[0].error, "write-failed");
  w.nuvio.state.fail = "";
  assert.equal(w.parents.addons!.length, 1, "the first part went through");
  const [failed] = await w.changes();
  assert.equal(failed.status, "failed");
  assert.equal((await w.go({ do: "undo", change: failed.id }))[0].status, "done");
  assert.equal(w.parents.addons!.length, 2);

  w.nuvio.state.onWrite = () => void (w.parents.addons = [{ url: A, name: "A" }, { url: B, name: "B" }]);
  assert.equal((await w.go(order))[0].error, "not-kept");
  assert.equal((await w.changes())[0].status, "not-kept");
});

test("copy: add brings what is missing, replace makes it the same, and nothing is emptied", async () => {
  const w = await world();
  w.empty.collections = [saga("s2", "Mine")];
  const all = ["addons", "plugins", "collections", "keys"];
  const order = { do: "copy", from: w.at(1), targets: [w.at(1), w.at(2), w.at(3)], sections: all, how: "add" };
  const plans = await w.plan(order);
  assert.deepEqual(plans.map((p) => p.profile), [2, 3], "never onto itself");
  assert.ok((await w.apply(order, plans)).every((o) => o.status === "done"));
  assert.deepEqual(w.empty.addons!.map((a) => [a.url, a.enabled]), [[A, true], [B, false]]);
  assert.deepEqual((w.empty.collections as { title: string }[]).map((c) => c.title), ["Mine", "s1"], "its own version of a collection stays");
  assert.equal(w.empty.keys?.mdblist, "MDB-SECRET");
  assert.equal(w.empty.plugins!.find((p) => p.name === "Dex")?.repo_type, "ANDROID_DEX");
  assert.deepEqual(w.kids.addons, [{ url: C, name: "Hidden" }]);

  w.empty.plugins = [];
  const wipe = { do: "copy", from: w.at(3), targets: [w.at(1)], sections: ["plugins"], how: "replace" };
  assert.deepEqual((await w.plan(wipe)).map((p) => [p.error, p.token]), [["would-empty", undefined]]);
  const same = { do: "copy", from: w.at(3), targets: [w.at(1)], sections: ["collections"], how: "replace" };
  assert.equal((await w.go(same))[0].status, "done");
  assert.deepEqual((w.parents.collections as { title: string }[]).map((c) => c.title), ["Mine", "s1"]);
});

test("enforce: only enforced rules, silently right when nothing drifted, and it gives up a fight", async () => {
  const w = await world();
  const { changes } = w.services;
  const run = () => changes.enforce((action, detail) => w.services.log("Secretary Manager", action, detail));
  const paused = () => w.db.all<{ detail: string }>("SELECT detail FROM events WHERE action = 'rule-paused'").map((e) => e.detail);
  await w.rule({ kind: "addon", url: C, name: "C", mode: "suggest" });
  await run();
  assert.equal(w.nuvio.writes.length, 0, "a suggestion waits for someone");
  const { id } = await w.rule({ kind: "addon", url: B, name: "B" }, { type: "profile", linkId: w.link, profile: 3 });
  await run();
  await run();
  assert.deepEqual([w.nuvio.writes.length, w.empty.addons!.map((a) => a.url)], [1, [B]]);
  for (let i = 0; i < 6; i++) {
    w.empty.addons = [];
    w.clock.t += HOUR;
    await run();
  }
  assert.equal(w.nuvio.writes.length, 3);
  assert.deepEqual(paused(), ["home · Empty"], "said once");
  w.clock.t += 25 * HOUR;
  await run();
  assert.equal(w.empty.addons!.length, 1, "it tries again the next day");
  await w.admin.call("PATCH", `/admin/rules/${id}`, { mode: "off" });
  w.empty.addons = [];
  await run();
  assert.equal(w.empty.addons!.length, 0);
});

test("sharing: a rule can make a profile follow profile 1, never profile 1 itself", async () => {
  const w = await world();
  await w.rule({ kind: "sharing", addons: true, plugins: true });
  await w.go({ do: "rules" });
  assert.deepEqual([w.parents, w.kids, w.empty].map((p) => [!!p.sharesAddons, !!p.sharesPlugins]), [[false, false], [true, true], [true, true]]);
});

test("members: the look and the suggestions of their own profiles, and nothing else", async () => {
  const w = await world();
  await w.rule({ kind: "addon", url: B, name: "B", mode: "suggest" });
  const zoe = await w.member("zoe", 3);
  assert.equal((await w.go({ do: "look", target: w.at(3), name: "Zoé", color: "#112233" }, zoe))[0].status, "done");
  assert.deepEqual([w.empty.name, w.empty.color], ["Zoé", "#112233"]);
  assert.equal((await w.go({ do: "rules", targets: [w.at(3)] }, zoe))[0].status, "done");
  assert.equal(w.empty.addons!.length, 1);
  const [mine] = await w.changes();
  for (const order of [
    { do: "look", target: w.at(1), name: "Hacked" }, { do: "rules" }, { do: "rules", targets: [w.at(3), w.at(1)] }, { do: "undo", change: mine.id },
    { do: "copy", from: w.at(1), targets: [w.at(3)], sections: ["keys"], how: "add" },
  ]) {
    for (const path of ["/plan", "/apply"]) assert.deepEqual(await zoe.call("POST", path, { order, tokens: { [`${w.link}/1`]: "x" } }).then((r) => [r.status, r.body.error]), [403, "not-yours"], JSON.stringify(order));
  }
  for (const order of [null, { do: "look" }, { do: "look", target: w.at(3), color: "red" }, { do: "copy", from: w.at(1), targets: [], sections: ["keys"], how: "add" }, { do: "rules", targets: [{ linkId: "x", profile: 1 }] }]) {
    assert.equal((await w.admin.call("POST", "/plan", { order })).status, 400, JSON.stringify(order));
  }
});

test("rules: what an admin types is checked", async () => {
  const w = await world();
  const add = async (b: Record<string, unknown>) => (await w.admin.call("POST", "/admin/rules", { scope: { type: "family" }, ...b })).body;
  assert.equal((await add({ kind: "addon", url: "javascript:alert(1)" })).error, "bad-url");
  assert.equal((await add({ kind: "key", provider: "mdblist", value: " " })).error, "bad-key");
  assert.equal((await add({ kind: "key", provider: "toString", value: "x" })).error, "bad-request");
  assert.equal((await add({ kind: "addon", url: B, scope: { type: "group", tag: "x" } })).error, "bad-request");
  assert.equal((await add({ kind: "addon", url: B })).mode, "suggest", "a new rule never starts enforced by itself");
});

const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#c00" } }).composite([{ input: { create: { width: Math.floor(width / 2), height, channels: 3, background: "#00c" } }, left: Math.ceil(width / 2), top: 0 }]);

test("avatars: cropped, stripped and served to TVs; only gallery pictures go on a profile", async () => {
  const w = await world();
  const send = async (as: { cookie: string }, file: Uint8Array, query = "") => {
    const res = await w.app.request(`${URL_}/api/avatars${query}`, { method: "POST", headers: { origin: URL_, cookie: as.cookie, "x-manager-ip": "x" }, body: new Uint8Array(file) });
    return { status: res.status, body: (await res.json()) as AvatarView & { error?: string } };
  };
  const file = await photo(800, 400).withExif({ IFD0: { Make: "SECRET-CAMERA" } }).jpeg().toBuffer();
  const { body } = await send(w.admin, file, "?x=1&size=1&name=Red");
  assert.deepEqual([body.name, body.status, body.mine], ["Red", "ready", true]);
  assert.match(body.url, /^https:\/\/manager\.example\/avatars\/[0-9a-f]{32}\.webp$/);
  const res = await w.app.request(new URL(body.url).pathname);
  assert.deepEqual([res.status, res.headers.get("content-type"), res.headers.get("cross-origin-resource-policy")], [200, "image/webp", "cross-origin"]);
  const image = Buffer.from(await res.arrayBuffer());
  const meta = await sharp(image).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format, meta.exif], [512, 512, "webp", undefined]);
  const { data } = await sharp(image).extract({ left: 250, top: 250, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[2] > 150 && data[0] < 80, "the right half was chosen");

  assert.equal((await w.go({ do: "look", target: w.at(2), avatar: body.id }))[0].status, "done");
  assert.deepEqual([w.kids.avatar_url, w.kids.avatar_id], [body.url, null]);
  assert.equal((await w.go({ do: "undo", change: (await w.changes())[0].id }))[0].status, "done");
  assert.deepEqual([w.kids.avatar_url, w.kids.avatar_id], [null, "cat"], "back to the one from Nuvio's catalogue");
  assert.equal((await w.go({ do: "look", target: w.at(2), avatar: null }))[0].status, "done");
  assert.equal((await w.admin.call("POST", "/plan", { order: { do: "look", target: w.at(2), avatar: "https://evil.example/x.webp" } })).status, 409);

  for (const bad of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), Buffer.from("nope"), file.subarray(0, 300)]) assert.equal((await send(w.admin, bad)).body.error, "bad-image");
  assert.equal((await w.app.request("/avatars/..%2f.webp")).status, 404);
});

test("avatars: a child's upload waits for an admin, unseen by the others", async () => {
  const w = await world();
  await w.admin.call("PUT", `/admin/tags/${w.link}/2`, { tags: ["kids"] });
  const kid = await w.member("kid", 2);
  const zoe = await w.member("zoe", 3);
  const res = await w.app.request(`${URL_}/api/avatars`, { method: "POST", headers: { origin: URL_, cookie: kid.cookie, "x-manager-ip": "x" }, body: new Uint8Array(await photo(100, 100).png().toBuffer()) });
  const { id, status, url } = (await res.json()) as AvatarView;
  assert.equal(status, "waiting");
  assert.equal((await w.app.request(new URL(url).pathname)).status, 404);
  assert.deepEqual((await zoe.call("GET", "/avatars")).body, []);
  assert.equal((await zoe.call("DELETE", `/avatars/${id}`)).status, 404);
  const own = { do: "look", target: w.at(2), avatar: id };
  assert.equal((await kid.call("POST", "/plan", { order: own })).body.error, "avatar-waiting");
  assert.equal((await kid.call("POST", `/admin/avatars/${id}/approve`, {})).status, 403);
  assert.equal((await w.admin.call("POST", `/admin/avatars/${id}/approve`, {})).status, 200);
  assert.equal((await w.go(own, kid))[0].status, "done");
  assert.equal((await zoe.call("DELETE", `/avatars/${id}`)).body.error, "not-yours");
  assert.equal((await kid.call("DELETE", `/avatars/${id}`)).status, 200);
});

test("lines: a reorder is one line, and an address used as a name is not shown", () => {
  const s = { look: { name: "x", color: "#000000", avatarId: null, avatarUrl: null }, sharing: { addons: false, plugins: false }, addons: [{ url: A, name: A, enabled: true }, { url: B, name: null, enabled: true }], plugins: [], collections: [], keys: {} };
  assert.deepEqual(linesOf(s, { ...s, addons: [...s.addons].reverse() }), [{ section: "addons", what: "order", name: "" }]);
  assert.deepEqual(linesOf(s, { ...s, addons: [] }).map((l) => l.name), ["a.example", "b.example"]);
  assert.deepEqual(applyRules(s, [], 1), s);
});
