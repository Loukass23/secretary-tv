import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Subscription } from "@secretary/youtube";
import type { Change, Outcome, Plan } from "../src/changes.ts";
import type { YoutubeView } from "../src/youtube.ts";
import type { FakeAccount } from "./fake-nuvio.ts";
import { uc } from "./fake-youtube.ts";
import { setup } from "./harness.ts";

const A = { id: uc(1), name: "The Harbour" };
const B = { id: uc(2), name: "Salt & Sea" };
const C = { id: uc(3), name: "Low Tide" };
const T = 1.7e12;
type As = Awaited<ReturnType<ReturnType<typeof setup>["admin"]>>;

async function ready(settings?: Record<string, unknown>) {
  const accounts: FakeAccount[] = [{ id: "home", profiles: [{ index: 1, name: "Parents", settings }, { index: 2, name: "Lea" }] }];
  const s = setup({ accounts });
  const admin = await s.admin();
  const { linkId } = await s.link(admin, "home");
  const at = (profile: number) => ({ linkId: linkId!, profile });
  const key = (n: number) => `${linkId}/${n}`;
  const order = (n: number, channels: unknown) => ({ do: "youtube", targets: [at(n)], channels: { [key(n)]: channels } });
  const plan = async (o: Record<string, unknown>, as: As = admin) => as.call<Plan[]>("POST", "/plan", { order: o });
  const go = async (o: Record<string, unknown>, as: As = admin) => {
    const [p] = (await plan(o, as)).body;
    const lines = p.lines.map((l) => `${l.what} ${l.name || `+${l.to}`}`);
    if (!p.token) return { lines, error: p.error, status: "nothing" };
    const [out] = (await as.call<Outcome[]>("POST", "/apply", { order: o, tokens: { [`${p.linkId}/${p.profile}`]: p.token } })).body;
    return { lines, error: out.error, status: out.status };
  };
  const stored = (n: number) => accounts[0].profiles[n - 1].settings;
  const views = async (as: As = admin) => (await as.call<YoutubeView[]>("GET", "/youtube?fresh=1")).body;
  const member = async (profile: number) => {
    const invite = await admin.call<{ url: string }>("POST", "/admin/invites", { name: "Lea", role: "member", lang: "fr" });
    const lea = await s.invited(invite.body.url, "lea");
    assert.equal((await admin.call("PUT", `/admin/members/${lea.id}/grants`, { grants: [at(profile)] })).status, 200);
    return lea;
  };
  return { ...s, admin, at, key, order, plan, go, stored, views, member };
}

test("a profile's channels are shown, applied, and undone", async () => {
  const s = await ready({ tv: { theme: "dark" }, "secretary-tv-youtube": { v: 1, follows: {}, later: {} } });
  assert.deepEqual(await s.go(s.order(1, [B, A])), { lines: ["add Salt & Sea", "add The Harbour"], error: undefined, status: "done" });
  assert.deepEqual(s.stored(1)!["secretary-youtube"], { v: 1, channels: [B, A] });
  assert.deepEqual((await s.go(s.order(1, [A, C]))).lines, ["add Low Tide", "remove Salt & Sea"]);
  assert.equal((await s.go(s.order(1, [C, { ...A, name: "Renamed since" }]))).status, "nothing", "the same channels are no change");
  const [last] = (await s.admin.call<Change[]>("GET", "/admin/changes")).body;
  assert.equal(last.reason, "youtube");
  assert.deepEqual((await s.go({ do: "undo", change: last.id })).lines, ["add Salt & Sea", "remove Low Tide"]);
  assert.deepEqual((await s.go(s.order(1, []))).lines, ["remove Salt & Sea", "remove The Harbour"]);
  assert.deepEqual(s.stored(1), { tv: { theme: "dark" }, "secretary-tv-youtube": { v: 1, follows: {}, later: {} }, "secretary-youtube": {} }, "nothing else was written");
});

test("a long import names a few channels and counts the rest", async () => {
  const s = await ready();
  const many = Array.from({ length: 300 }, (_, i) => ({ id: uc(100 + i), name: `Channel ${String(i).padStart(3, "0")}` }));
  const { lines, status } = await s.go(s.order(1, many));
  assert.deepEqual([lines.length, lines[0], lines.at(-1), status], [13, "add Channel 000", "add +288", "done"]);
});

test("what someone did on the TV is shown beside the list, and never written", async () => {
  const s = await ready({
    "secretary-youtube": { v: 1, channels: [A, B] },
    "secretary-tv-youtube": { v: 1, follows: { [A.id]: { on: true, at: T, name: A.name }, [B.id]: { on: false, at: T, name: B.name }, [C.id]: { on: true, at: T, name: C.name }, [uc(9)]: { on: false, at: T, name: "Gone" } } },
  });
  const [one, two] = await s.views();
  assert.deepEqual([one.state, one.channels, one.added, one.removed], ["ok", [A, B], [C], [B]]);
  assert.deepEqual([two.state, two.channels, two.added], ["ok", [], []]);
  const before = structuredClone(s.stored(1)!["secretary-tv-youtube"]);
  await s.go(s.order(1, [A]));
  assert.deepEqual(s.stored(1)!["secretary-tv-youtube"], before);
});

test("a child's profile gets no YouTube, by hand or by undo, and can be emptied", async () => {
  const s = await ready();
  await s.go(s.order(2, [A]));
  await s.go(s.order(2, []));
  const [emptied] = (await s.admin.call<Change[]>("GET", "/admin/changes")).body;
  await s.go(s.order(2, [A]));
  await s.admin.call("PUT", `/admin/tags/${s.at(2).linkId}/2`, { tags: ["kids"] });
  assert.equal((await s.views())[1].kids, true);
  assert.equal((await s.go(s.order(2, [A, B]))).error, "youtube-kids");
  assert.equal((await s.go(s.order(2, []))).status, "done");
  assert.equal((await s.go({ do: "undo", change: emptied.id })).status, "nothing");
  assert.deepEqual(s.stored(2)!["secretary-youtube"], {});
});

test("members see and change the channels of their own profiles only", async () => {
  const s = await ready();
  const lea = await s.member(2);
  assert.deepEqual((await s.views(lea)).map((v) => v.name), ["Lea"]);
  assert.equal((await s.go(s.order(2, [A]), lea)).status, "done");
  assert.equal((await s.plan(s.order(1, [A]), lea)).status, 403);
  const both = { do: "youtube", targets: [s.at(1), s.at(2)], channels: { [s.key(1)]: [A], [s.key(2)]: [A] } };
  assert.equal((await s.plan(both, lea)).status, 403);
  assert.equal((await s.browser().call("GET", "/youtube")).status, 401);
  assert.equal((await s.browser().call("GET", "/youtube/search?q=harbour")).status, 401);
});

test("a list that is not understood is refused whole", async () => {
  const s = await ready();
  for (const bad of [null, "x", [A, A], [A, { id: "nope", name: "x" }], [{ name: "x" }], { ...[A] }]) assert.equal((await s.plan(s.order(1, bad))).status, 400, JSON.stringify(bad));
  assert.equal((await s.plan({ do: "youtube", targets: [s.at(1)] })).status, 400);
  assert.equal((await s.plan({ do: "youtube", targets: [s.at(1)], channels: { [s.key(2)]: [A] } })).status, 400);
});

test("a server without the settings store says so, one that is down too", async () => {
  const s = await ready();
  s.nuvio.state.noSettings = true;
  assert.deepEqual((await s.views()).map((v) => v.state), ["none", "none"]);
  assert.equal((await s.go(s.order(1, [A]))).error, "no-settings-store");
  s.nuvio.state.noSettings = false;
  s.nuvio.state.fail = "settings_blob";
  assert.deepEqual((await s.views()).map((v) => v.state), ["unreachable", "unreachable"]);
});

test("search answers in the member's language, and is not endless", async () => {
  const s = await ready();
  const lea = await s.member(2);
  const found = await lea.call<{ name: string; handle: string; subscribers: string }[]>("GET", "/youtube/search?q=harbour");
  assert.deepEqual(found.body.map((c) => [c.name, c.handle, c.subscribers]), [["The Harbour", "@theharbour", "12 k abonnés"], ["Harbour Kids", "@harbourkids", "12 k abonnés"]]);
  assert.equal((await lea.call("GET", "/youtube/search?q=h")).status, 400);
  s.youtube.state.down = true;
  assert.deepEqual([(await lea.call("GET", "/youtube/search?q=harbour")).status, (await lea.call("GET", "/youtube/search?q=harbour")).body.error], [502, "youtube"]);
  s.youtube.state.down = false;
  let last = 200;
  for (let i = 0; i < 200 && last === 200; i++) last = (await lea.call("GET", "/youtube/search?q=harbour")).status;
  assert.equal(last, 429);
  assert.equal((await s.admin.call("GET", "/youtube/search?q=harbour")).status, 200, "one person's searches are not another's");
});

test("links, @names and ids become channels with their names", async () => {
  const s = await ready();
  const find = (links: unknown) => s.admin.call<{ channels: Subscription[]; missing: string[]; error?: string }>("POST", "/youtube/find", { links });
  const { body } = await find(["@theharbour", uc(2), uc(2), "@nobody", uc(99), "https://example.com/x"]);
  assert.deepEqual(body.channels.sort((a, b) => (a.id < b.id ? -1 : 1)), [A, B]);
  assert.deepEqual(body.missing.sort(), ["@nobody", uc(99), "https://example.com/x"].sort());
  for (const bad of [null, [], "x", [3], Array(26).fill("@a"), ["x".repeat(201)]]) assert.equal((await find(bad)).status, 400);
  s.youtube.state.down = true;
  assert.equal((await find(["@theharbour"])).body.error, "youtube", "a failure is not taken for a channel that is gone");
});

test("a database from before keeps its changes, and takes the new kind", async () => {
  const path = join(tmpdir(), `manager-youtube-${process.pid}.db`);
  try {
    const old = setup({ path });
    const admin = await old.admin();
    const { linkId } = await old.link(admin, "home");
    const look = { do: "look", target: { linkId, profile: 1 }, name: "Us" };
    const [p] = (await admin.call<Plan[]>("POST", "/plan", { order: look })).body;
    await admin.call("POST", "/apply", { order: look, tokens: { [`${linkId}/1`]: p.token } });
    old.db.close();
    const raw = new DatabaseSync(path);
    const { sql } = raw.prepare("SELECT sql FROM sqlite_master WHERE name = 'changes'").get() as { sql: string };
    const { user_version: version } = raw.prepare("PRAGMA user_version").get() as { user_version: number };
    raw.exec(`ALTER TABLE changes RENAME TO was; DROP INDEX changes_at; ${sql.replace(/"?changes"?/, "changes").replace(", 'youtube'", "")};`);
    raw.exec(`INSERT INTO changes SELECT * FROM was; DROP TABLE was; CREATE INDEX changes_at ON changes (at); PRAGMA user_version = ${version - 1};`);
    raw.close();
    const now = setup({ path });
    assert.deepEqual(now.db.all<{ reason: string }>("SELECT reason FROM changes").map((c) => c.reason), ["look"]);
    now.db.run("UPDATE changes SET reason = 'youtube'");
    now.db.close();
  } finally {
    for (const end of ["", "-wal", "-shm"]) rmSync(path + end, { force: true });
  }
});
