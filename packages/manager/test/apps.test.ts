import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Outcome, Plan } from "../src/changes.ts";
import type { AccountView } from "../src/links.ts";
import type { FakeAccount } from "./fake-nuvio.ts";
import { setup } from "./harness.ts";

const str = (value: string) => ({ type: "string", value });
const bool = (value: boolean) => ({ type: "boolean", value });
/** A TV entry as nuvio-native-legacy leaves it beside the official app's sections. */
const TV = () => ({
  version: 1,
  features: {
    theme_settings: { selected_theme: str("OCEAN") },
    player_settings: { subtitle_size: { type: "int", value: 140 }, preferred_audio_language: str("en"), skip_intro_enabled: bool(true) },
  },
  c_settings_v1: { values: { c_heroSectionEnabled: 1 }, store0: "ab" },
  c_devices_v1: { "tv/one": { values: { c_socialLocal: 0, c_p2pLocal: 0, c_escolherFonteManual: 0, c_qualidade: 2 }, files: { file7: "736563726574" } } },
});
const MOBILE = () => ({ version: 4, features: { theme_settings: { amoled_enabled: bool(true) }, player_settings: { hold_to_speed_value: { type: "float", value: 2 } }, meta_screen_settings_payload: "{\"a\":1}" } });

async function ready(settings: Record<string, unknown> | undefined = { tv: TV(), mobile: MOBILE() }) {
  const list: FakeAccount[] = [{ id: "home", profiles: [{ index: 1, name: "Parents", settings }, { index: 2, name: "Lea" }] }];
  const s = setup({ accounts: list });
  const admin = await s.admin();
  const { linkId } = await s.link(admin, "home");
  const key = (n: number) => `${linkId}/${n}`;
  const order = (n: number, preset: string, apps = ["tv", "mobile"]) => ({ do: "apps", targets: [{ linkId, profile: n }], preset: { [key(n)]: preset }, apps });
  const plan = async (o: Record<string, unknown>) => (await admin.call<Plan[]>("POST", "/plan", { order: o })).body;
  const apply = async (o: Record<string, unknown>, plans: Plan[]) => (await admin.call<Outcome[]>("POST", "/apply", { order: o, tokens: Object.fromEntries(plans.flatMap((p) => (p.token ? [[`${p.linkId}/${p.profile}`, p.token]] : []))) })).body;
  const run = async (o: Record<string, unknown>) => {
    const plans = await plan(o);
    return { lines: plans[0].lines, out: await apply(o, plans) };
  };
  const lastChange = async () => (await admin.call<{ id: string; reason: string; status: string }[]>("GET", "/admin/changes")).body[0];
  return { ...s, admin, linkId, order, plan, apply, run, lastChange, profiles: list[0].profiles };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

test("a preset changes its settings in both apps, by each one's names, and nothing else", async () => {
  const s = await ready();
  const { out } = await s.run(s.order(1, "french"));
  assert.equal(out[0].status, "done", JSON.stringify(out));
  const { tv, mobile } = s.profiles[0].settings as Any;
  assert.deepEqual([tv.features.player_settings.subtitle_preferred_language, mobile.features.player_settings.preferred_subtitle_language], [str("fr"), str("fr")]);
  assert.equal(tv.features.player_settings.preferred_subtitle_language, undefined);
  assert.deepEqual(tv.features.player_settings.stream_auto_play_mode, str("FIRST_STREAM"));
  assert.deepEqual([tv.features.trakt_settings.show_meta_comments, mobile.features.trakt_comments_settings.comments_enabled], [bool(false), bool(false)]);
  // The rest of both entries, as it was.
  assert.deepEqual([tv.version, tv.features.theme_settings, tv.features.player_settings.subtitle_size, tv.c_settings_v1], [1, TV().features.theme_settings, { type: "int", value: 140 }, TV().c_settings_v1]);
  assert.deepEqual([mobile.version, mobile.features.theme_settings, mobile.features.player_settings.hold_to_speed_value, mobile.features.meta_screen_settings_payload], [4, MOBILE().features.theme_settings, { type: "float", value: 2 }, "{\"a\":1}"]);
  assert.equal((await s.plan(s.order(1, "french")))[0].token, undefined, "a second time changes nothing");
});

test("nuvio-native-legacy's switches change where they are, and none is added", async () => {
  const s = await ready();
  await s.run(s.order(1, "french"));
  const tv = (s.profiles[0].settings as Any).tv;
  assert.deepEqual(tv.c_devices_v1["tv/one"], { values: { c_socialLocal: 1, c_p2pLocal: 1, c_escolherFonteManual: 1, c_qualidade: 2 }, files: { file7: "736563726574" } });
  await s.run(s.order(1, "english-dub"));
  assert.equal((s.profiles[0].settings as Any).tv.c_devices_v1["tv/one"].values.c_escolherFonteManual, 0, "0 is on: picked by hand");
});

test("a profile whose apps never saved anything gets an entry of its own", async () => {
  const s = await ready();
  assert.equal((await s.run(s.order(2, "english-dub"))).out[0].status, "done");
  const { tv, mobile } = s.profiles[1].settings as Any;
  assert.deepEqual([tv.version, mobile.version], [1, 4]);
  assert.deepEqual([tv.features.player_settings.preferred_audio_language, tv.features.player_settings.secondary_preferred_audio_language], [str("en"), str("original")]);
  assert.deepEqual(tv.features.player_settings.stream_auto_play_mode, str("MANUAL"));
  assert.equal(tv.c_devices_v1, undefined);
});

test("only the chosen app is written", async () => {
  const s = await ready();
  await s.run(s.order(1, "french", ["mobile"]));
  assert.deepEqual((s.profiles[0].settings as Any).tv, TV());
});

test("the lines say what goes from what to what, once for both apps", async () => {
  const s = await ready();
  const [p] = await s.plan(s.order(1, "french"));
  const of = (name: string) => p.lines.filter((l) => l.name === name).map((l) => [l.from, l.to, l.on]);
  assert.deepEqual(of("subtitles"), [["", "fr", ["tv", "mobile"]]]);
  assert.deepEqual(of("audio"), [["en", "fr", ["tv"]], ["", "fr", ["mobile"]]]);
  assert.deepEqual(of("p2p"), [["true", "false", ["native"]]]);
  assert.ok(!JSON.stringify(p).includes("tv/one") && !JSON.stringify(p).includes("736563726574"), "no TV id, none of its files");
});

test("undo puts back what the change made, not what someone chose since", async () => {
  const s = await ready();
  await s.run(s.order(1, "french"));
  const change = await s.lastChange();
  assert.equal(change.reason, "apps");
  const p = s.profiles[0].settings as Any;
  // On the TV since: bigger subtitles, and another theme.
  p.tv.features.player_settings.subtitle_size = { type: "int", value: 180 };
  p.tv.features.theme_settings.selected_theme = str("ROSE");
  const undo = await s.run({ do: "undo", change: change.id });
  assert.equal(undo.out[0].status, "done", JSON.stringify(undo.out));
  const { tv, mobile } = s.profiles[0].settings as Any;
  assert.deepEqual(tv.features.player_settings, { ...TV().features.player_settings, subtitle_size: { type: "int", value: 180 } });
  assert.deepEqual(tv.features.theme_settings.selected_theme, str("ROSE"));
  assert.deepEqual(tv.c_devices_v1, TV().c_devices_v1);
  assert.deepEqual(mobile.features.player_settings, MOBILE().features.player_settings);
});

test("a device that saves meanwhile is not written over", async () => {
  const s = await ready();
  const o = s.order(1, "french", ["tv"]);
  const plans = await s.plan(o);
  (s.profiles[0].settings as Any).tv.features.player_settings.preferred_audio_language = str("de");
  assert.equal((await s.apply(o, plans))[0].error, "changed-meanwhile");
  // Something this does not manage is no reason to stop, and is kept.
  const again = await s.plan(o);
  (s.profiles[0].settings as Any).tv.features.theme_settings.selected_theme = str("ROSE");
  s.profiles[0].settingsAt = { tv: "later" };
  assert.equal((await s.apply(o, again))[0].status, "done");
  assert.deepEqual((s.profiles[0].settings as Any).tv.features.theme_settings.selected_theme, str("ROSE"));
});

test("the write says which version it read; a server without that call gets the plain one", async () => {
  const s = await ready();
  await s.run(s.order(1, "french", ["tv"]));
  assert.deepEqual(s.nuvio.writes.map((w) => [w.rpc, w.body.p_expected_updated_at]), [["sync_push_profile_settings_blob_guarded", "2026-01-01T00:00:00+00:00"]]);
  s.nuvio.state.noGuard = true;
  assert.equal((await s.run(s.order(1, "english-dub", ["tv"]))).out[0].status, "done");
  assert.equal(s.nuvio.writes.at(-1)!.rpc, "sync_push_profile_settings_blob");
});

test("a child's profile takes the child's settings only, without lists nobody checked", async () => {
  const s = await ready();
  await s.admin.call("PUT", `/admin/tags/${s.linkId}/2`, { tags: ["kids"] });
  assert.equal((await s.plan(s.order(2, "french")))[0].error, "apps-kids");
  assert.equal((await s.run(s.order(2, "french-child"))).out[0].status, "done");
  const { tv, mobile } = s.profiles[1].settings as Any;
  for (const x of [tv, mobile]) for (const k of ["more_like_this", "credits", "productions", "networks", "collections"]) assert.deepEqual(x.features.tmdb_settings[`tmdb_use_${k}`], bool(false), k);
  assert.deepEqual(tv.features.player_settings.post_play_recommendations_enabled, bool(false));
});

test("the dashboard shows the settings, and says when a server keeps none", async () => {
  const s = await ready();
  const view = async () => (await s.admin.call<AccountView[]>("GET", "/accounts?fresh=1")).body[0].profiles[0].apps;
  const apps = await view();
  assert.deepEqual(apps!.audio, [{ place: "tv", value: "en" }, { place: "mobile", value: null }]);
  assert.deepEqual(apps!.p2p, [{ place: "native", value: true }]);
  s.nuvio.state.noSettings = true;
  assert.equal(await view(), null);
  assert.equal((await s.plan(s.order(1, "french")))[0].error, "no-settings-store");
});

test("only known presets and apps, and only an admin", async () => {
  const s = await ready();
  const good = s.order(1, "french");
  for (const bad of [{ ...good, preset: {} }, { ...good, preset: { [`${s.linkId}/1`]: "loud" } }, { ...good, apps: [] }, { ...good, apps: ["secretary"] }, { ...good, preset: null }]) {
    assert.equal((await s.admin.call("POST", "/plan", { order: bad })).status, 400, JSON.stringify(bad));
  }
  const invite = await s.admin.call<{ url: string }>("POST", "/admin/invites", { name: "Lea", role: "member", lang: "en" });
  const lea = await s.invited(invite.body.url, "lea");
  assert.equal((await lea.call("POST", "/plan", { order: good })).status, 403);
});

test("a database from before keeps its changes, and takes the new kind", async () => {
  const dir = mkdtempSync(join(tmpdir(), "manager-"));
  const path = join(dir, "manager.db");
  try {
    const s = setup({ path, accounts: [{ id: "home", profiles: [{ index: 1, name: "Parents" }] }] });
    const admin = await s.admin();
    const { linkId } = await s.link(admin, "home");
    const order = { do: "home", targets: [{ linkId, profile: 1 }], cards: { [`${linkId}/1`]: { anime: false } } };
    const plans = (await admin.call<Plan[]>("POST", "/plan", { order })).body;
    await admin.call("POST", "/apply", { order, tokens: { [`${linkId}/1`]: plans[0].token } });
    s.db.close();
    // Back to how the version before this one left it.
    const raw = new DatabaseSync(path);
    const { user_version: version } = raw.prepare("PRAGMA user_version").get() as { user_version: number };
    const { sql } = raw.prepare("SELECT sql FROM sqlite_master WHERE name = 'changes'").get() as { sql: string };
    raw.exec("ALTER TABLE changes RENAME TO was; DROP INDEX changes_at;");
    raw.exec(sql.replace(", 'apps'", "").replace(/CREATE TABLE "?changes"?/, "CREATE TABLE changes"));
    raw.exec(`INSERT INTO changes SELECT * FROM was; DROP TABLE was; CREATE INDEX changes_at ON changes (at); PRAGMA user_version = ${version - 1};`);
    raw.close();
    const again = setup({ path });
    const rows = again.db.all<{ reason: string }>("SELECT reason FROM changes");
    assert.deepEqual(rows.map((r) => r.reason), ["home"]);
    assert.match(again.db.get<{ sql: string }>("SELECT sql FROM sqlite_master WHERE name = 'changes'")!.sql, /'apps'/);
    again.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
