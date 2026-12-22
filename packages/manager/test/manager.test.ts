import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nuvioConfig } from "@secretary/nuvio";
import { createApp, createServices } from "../src/app.ts";
import { NIGHTLY_KEPT } from "../src/backups.ts";
import { readConfig } from "../src/config.ts";
import { openDb } from "../src/db.ts";
import type { AccountView } from "../src/links.ts";
import { createVault } from "../src/vault.ts";
import { type FakeAccount, fakeNuvio } from "./fake-nuvio.ts";

const SECRET = "test-secret-".repeat(4);
const NUVIO = "https://nuvio.example";
const URL_ = "https://manager.example";
const HOUR = 3600_000;
const PASSWORD = "correct horse battery";

const ACCOUNTS: FakeAccount[] = [
  {
    id: "home",
    profiles: [
      { index: 1, name: "Parents", addons: [{ url: "https://addon.example/KEY-IN-PATH/manifest.json", name: "Catalog" }, { url: "https://other.example/x", name: "https://other.example/SECOND-KEY", enabled: false }],
        collections: [{ id: "c", title: "Sagas", folders: [{ id: "f", title: "Space", sources: [{ provider: "tmdb", tmdbSourceType: "COLLECTION", tmdbId: 10, mediaType: "MOVIE" }] }] }],
        keys: { mdblist: "MDB-KEY", tmdb: "" }, counts: { library: 4, inProgress: 2, watched: 9 } },
      { index: 2, name: "Kids", pin: true, sharesAddons: true, avatar_url: "http://insecure.example/a.png" },
    ],
  },
  { id: "away", profiles: [{ index: 1, name: "Grandma" }] },
];

function setup({ path = ":memory:", secret = SECRET }: { path?: string; secret?: string } = {}) {
  const clock = { t: Date.parse("2026-12-22T10:00:00Z") };
  const now = () => clock.t;
  const nuvio = fakeNuvio(NUVIO, ACCOUNTS, now);
  const vault = createVault(secret);
  const db = openDb(path, vault);
  const config = { nuvio: nuvioConfig(NUVIO, "pk"), publicUrl: URL_, webDir: join(tmpdir(), "no-web") };
  const services = createServices({ db, vault, config, fetch: nuvio.fetch, now, sleep: () => new Promise((r) => setTimeout(r, 1)) });
  const app = createApp({ db, config, services, now });

  /** A browser: keeps its cookie and calls the API as the web app does. */
  function browser(ip = "1.1.1.1") {
    let cookie = "";
    const call = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const res = await app.request(`${URL_}/api${path}`, {
        method,
        headers: { origin: URL_, cookie, "x-manager-ip": ip, "content-type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      return { status: res.status, body: (await res.json()) as T, set };
    };
    return { call, get cookie() { return cookie; } };
  }
  const invited = async (url: string, username: string) => {
    const b = browser();
    const r = await b.call("POST", "/invite/accept", { token: url.split("/").pop(), username, name: username, password: PASSWORD });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return Object.assign(b, { id: r.body.id as string });
  };
  const admin = () => invited(`#/invite/${services.members.setupToken()}`, "lucas");

  async function link(as: Awaited<ReturnType<typeof admin>>, account: string, extra: Record<string, unknown> = {}) {
    const p = await as.call<{ id: string; url: string }>("POST", "/admin/links", { label: account, ...extra });
    assert.equal(p.status, 200);
    nuvio.approve(p.body.url, account);
    for (;;) {
      const s = await as.call<{ state: string; linkId?: string }>("GET", `/admin/links/pending/${p.body.id}`);
      if (s.body.state !== "waiting") return { ...s.body, url: p.body.url };
      await new Promise((r) => setTimeout(r, 2));
    }
  }
  return { app, db, clock, nuvio, services, browser, invited, admin, link };
}

test("config: refuses a short secret, plain http away from home, and a path", () => {
  const ok = { MANAGER_SECRET: SECRET, MANAGER_URL: "https://m.example/" };
  assert.equal(readConfig(ok, "/").publicUrl, "https://m.example");
  assert.throws(() => readConfig({ ...ok, MANAGER_SECRET: "short" }, "/"), /MANAGER_SECRET/);
  assert.throws(() => readConfig({ ...ok, MANAGER_URL: "http://m.example" }, "/"), /https/);
  assert.throws(() => readConfig({ ...ok, MANAGER_URL: "https://m.example/app" }, "/"), /without a path/);
  assert.equal(readConfig({ MANAGER_SECRET: SECRET }, "/").publicUrl, "http://localhost:7100");
});

test("vault: opens only with the same secret, row and bytes", () => {
  const v = createVault(SECRET);
  const box = v.seal("hello", "link:1");
  assert.equal(v.open(box, "link:1").toString(), "hello");
  assert.throws(() => v.open(box, "link:2"));
  assert.throws(() => createVault(`${SECRET}x`).open(box, "link:1"));
  const bad = Uint8Array.from(box);
  bad[bad.length - 1] ^= 1;
  assert.throws(() => v.open(bad, "link:1"));
});

test("setup: one link makes the first admin, once", async () => {
  const s = setup();
  const token = s.services.members.setupToken()!;
  const admin = await s.invited(`/${token}`, "lucas");
  assert.equal((await admin.call("GET", "/me")).body.role, "admin");
  assert.equal(s.services.members.setupToken(), null);
  assert.equal((await s.browser().call("POST", "/invite/accept", { token, username: "eve", password: PASSWORD })).body.error, "invite-gone");
});

test("sign-in: cookie flags, wrong passwords, limits, and other sites", async () => {
  const s = setup();
  await s.admin();
  const b = s.browser("2.2.2.2");
  const ok = await b.call("POST", "/sign-in", { username: " Lucas ", password: PASSWORD });
  assert.equal(ok.status, 200);
  assert.match(ok.set!, /^__Host-manager=.*HttpOnly.*Secure.*SameSite=Lax/);
  assert.equal((await b.call("PATCH", "/me", { lang: "fr" }, { origin: "https://evil.example" })).body.error, "bad-origin");
  assert.equal((await b.call("PATCH", "/me", { lang: "fr" })).body.lang, "fr");
  assert.equal((await b.call("POST", "/sign-out")).status, 200);
  assert.equal((await b.call("GET", "/me")).status, 401);

  const guess = s.browser("3.3.3.3");
  for (let i = 0; i < 8; i++) assert.equal((await guess.call("POST", "/sign-in", { username: "lucas", password: "nope" })).body.error, "wrong-login");
  assert.equal((await guess.call("POST", "/sign-in", { username: "lucas", password: PASSWORD })).status, 429);
  assert.equal((await b.call("POST", "/sign-in", { username: "lucas", password: PASSWORD })).status, 200, "another address is not locked out");
  s.clock.t += 16 * 60_000;
  assert.equal((await guess.call("POST", "/sign-in", { username: "lucas", password: PASSWORD })).status, 200);
  s.clock.t += 31 * 24 * HOUR;
  assert.equal((await guess.call("GET", "/me")).status, 401, "sessions run out");
});

test("invites: validation, reset links sign the member out everywhere, and the last admin stays", async () => {
  const s = setup();
  const admin = await s.admin();
  const url = (await admin.call("POST", "/admin/invites", { name: "Zoé", role: "member", lang: "fr" })).body.url as string;
  const token = url.split("/").pop();
  assert.deepEqual((await s.browser().call("POST", "/invite/read", { token })).body, { name: "Zoé", lang: "fr", username: null });
  const err = async (b: object) => (await s.browser().call("POST", "/invite/accept", { token, name: "Zoé", username: "zoe", password: PASSWORD, ...b })).body.error;
  assert.equal(await err({ password: "short" }), "bad-password");
  assert.equal(await err({ username: "a b" }), "bad-username");
  assert.equal(await err({ username: "Lucas" }), "username-taken");
  const zoe = await s.invited(url, "zoe");

  const reset = (await admin.call("POST", `/admin/members/${zoe.id}/reset`)).body.url as string;
  assert.equal((await s.browser().call("POST", "/invite/read", { token: reset.split("/").pop() })).body.username, "zoe");
  assert.equal((await zoe.call("GET", "/me")).status, 200, "the old password works until the link is used");
  await s.invited(reset, "ignored");
  assert.equal((await zoe.call("GET", "/me")).status, 401);

  assert.equal((await admin.call("DELETE", `/admin/members/${admin.id}`)).body.error, "last-admin");
  assert.equal((await admin.call("DELETE", `/admin/members/${zoe.id}`)).status, 200);
  const late = (await admin.call("POST", "/admin/invites", { name: "Late", role: "member" })).body.url as string;
  s.clock.t += 8 * 24 * HOUR;
  assert.equal((await s.browser().call("POST", "/invite/read", { token: late.split("/").pop() })).body.error, "invite-gone");
});

test("linking: the dashboard shows the account, and no key or token ever reaches the browser", async () => {
  const s = setup();
  const admin = await s.admin();
  const linked = await s.link(admin, "home");
  assert.equal(linked.state, "linked");
  const [last] = (await admin.call<{ who: string; action: string; detail: string }[]>("GET", "/admin/events")).body;
  assert.deepEqual([last.who, last.action, last.detail], ["lucas", "linked", "home"]);
  assert.ok(linked.url.startsWith(`${NUVIO}/tv-login?code=`));
  const { body } = await admin.call<AccountView[]>("GET", "/accounts");
  assert.equal(body[0].state, "ok");
  const [parents, kids] = body[0].profiles;
  assert.deepEqual(parents.addons, [{ name: "Catalog", host: "addon.example", enabled: true }, { name: "other.example", host: "other.example", enabled: false }]);
  assert.deepEqual([parents.collections, parents.keys, parents.counts], [[{ title: "Sagas", folders: 1 }], ["mdblist"], { library: 4, inProgress: 2, watched: 9 }]);
  assert.deepEqual([kids.locked, kids.sharesAddons, kids.avatar], [true, true, null]);
  assert.doesNotMatch(JSON.stringify(body), /KEY|refresh|access_token|\.sig/);
  assert.doesNotMatch(Buffer.from(s.db.get<{ session: Uint8Array }>("SELECT session FROM links")!.session).toString("latin1"), /refresh|access/);

  const asked = s.nuvio.calls.length;
  await admin.call("GET", "/accounts");
  assert.equal(s.nuvio.calls.length, asked, "a second look within a minute asks nothing");
  await admin.call("GET", "/accounts?fresh=1");
  assert.ok(s.nuvio.calls.length > asked);
});

test("linking: the same account is linked again, not twice; another one is refused", async () => {
  const s = setup();
  const admin = await s.admin();
  const { linkId } = await s.link(admin, "home");
  s.nuvio.revoke("home");
  assert.equal((await admin.call<AccountView[]>("GET", "/accounts?fresh=1")).body[0].state, "signed-out");
  assert.equal((await s.link(admin, "away", { relink: linkId })).state, "other-account");
  assert.equal(s.nuvio.live("away"), 0, "the refused session is closed");
  assert.deepEqual(await s.link(admin, "home", { relink: linkId }).then((r) => [r.state, r.linkId]), ["linked", linkId]);
  const { body } = await admin.call<AccountView[]>("GET", "/accounts");
  assert.deepEqual(body.map((a) => a.state), ["ok"]);
});

test("accounts: Nuvio down is not signed out; unlinking ends only the manager's session", async () => {
  const s = setup();
  const admin = await s.admin();
  const { linkId } = await s.link(admin, "home");
  s.nuvio.state.down = true;
  assert.equal((await admin.call<AccountView[]>("GET", "/accounts?fresh=1")).body[0].state, "unreachable");
  s.nuvio.state.down = false;
  assert.equal((await admin.call<AccountView[]>("GET", "/accounts")).body[0].state, "ok");

  const other = s.services.links;
  const p = await other.start("tv");
  s.nuvio.approve(p.url, "home");
  const before = s.nuvio.live("home");
  other.cancel(p.id);
  assert.equal((await admin.call("DELETE", `/admin/links/${linkId}`)).body.error, "still-linked");
  assert.equal((await admin.call("POST", `/admin/links/${linkId}/unlink`)).status, 200);
  assert.equal(s.nuvio.live("home"), before - 1);
  assert.equal((await admin.call("DELETE", `/admin/links/${linkId}`)).status, 200);
  assert.deepEqual((await admin.call("GET", "/accounts")).body, []);
});

test("permissions: a member sees only the profiles given to them, and no admin route", async () => {
  const s = setup();
  const admin = await s.admin();
  const home = (await s.link(admin, "home")).linkId!;
  const away = (await s.link(admin, "away")).linkId!;
  const zoe = await s.invited((await admin.call("POST", "/admin/invites", { name: "Zoe", role: "member" })).body.url as string, "zoe");
  assert.deepEqual((await zoe.call("GET", "/accounts")).body, []);
  assert.equal((await admin.call("PUT", `/admin/members/${zoe.id}/grants`, { grants: [{ linkId: home, profile: 2 }] })).status, 200);
  const { body } = await zoe.call<AccountView[]>("GET", "/accounts");
  assert.deepEqual(body.map((a) => [a.id, a.profiles.map((p) => p.name)]), [[home, ["Kids"]]]);

  for (const [method, path] of [
    ["GET", "/admin/family"], ["GET", "/admin/events"], ["POST", "/admin/links"], ["POST", "/admin/invites"], ["GET", `/admin/links/${away}/backups`],
    ["POST", `/admin/links/${home}/backups`], ["DELETE", `/admin/links/${home}`], ["PUT", `/admin/members/${zoe.id}/grants`], ["POST", `/admin/members/${admin.id}/reset`],
  ]) {
    assert.deepEqual(await zoe.call(method, path, method === "GET" ? undefined : {}).then((r) => [r.status, r.body.error]), [403, "admins-only"], `${method} ${path}`);
    assert.equal((await s.browser().call(method, path, method === "GET" ? undefined : {})).status, 401, `${method} ${path} signed out`);
  }
  assert.equal((await admin.call("PUT", `/admin/members/${zoe.id}/grants`, { grants: [{ linkId: "nope", profile: 1 }] })).status, 400);
  assert.equal((await zoe.call<AccountView[]>("GET", "/accounts")).body.length, 1, "a refused change leaves the old one");
});

test("backups: encrypted, downloaded whole, nightly ones pruned and failures logged once", async () => {
  const s = setup();
  const admin = await s.admin();
  const { linkId } = await s.link(admin, "home");
  const made = await admin.call("POST", `/admin/links/${linkId}/backups`);
  assert.deepEqual(made.body.counts, { profiles: 2, addons: 2, collections: 0 });
  assert.doesNotMatch(Buffer.from(s.db.get<{ data: Uint8Array }>("SELECT data FROM backups")!.data).toString("latin1"), /KEY-IN-PATH/);
  const file = await admin.call<{ data: { addons: { url: string }[] } }>("GET", `/admin/links/${linkId}/backups/${made.body.id}`);
  assert.match(file.body.data.addons[0].url, /KEY-IN-PATH/, "the file itself is complete");

  const { backups } = s.services;
  await backups.nightly();
  assert.equal(backups.list(linkId!).length, 1, "today's is recent enough");
  for (let i = 0; i < NIGHTLY_KEPT + 3; i++) {
    s.clock.t += 24 * HOUR;
    await backups.nightly();
  }
  const kinds = backups.list(linkId!).map((b) => b.kind);
  assert.deepEqual([kinds.filter((k) => k === "nightly").length, kinds.filter((k) => k === "manual").length], [NIGHTLY_KEPT, 1]);

  s.clock.t += 24 * HOUR;
  s.nuvio.state.down = true;
  const failed: string[] = [];
  await backups.nightly((l) => failed.push(l));
  s.clock.t += HOUR;
  await backups.nightly((l) => failed.push(l));
  assert.deepEqual(failed, ["home"]);
  assert.equal((await admin.call("POST", `/admin/links/${linkId}/backups`)).body.error, "nuvio");
});

test("restart: links and logins survive on disk; another secret is refused and changes nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "manager-"));
  const path = join(dir, "manager.db");
  try {
    const a = setup({ path });
    const admin = await a.admin();
    await a.link(admin, "home");
    a.db.close();
    assert.throws(() => setup({ path, secret: `${SECRET}!` }), /MANAGER_SECRET/);
    const b = setup({ path });
    assert.equal(b.services.members.setupToken(), null);
    assert.ok(b.services.links.client(b.services.links.list()[0].id).session.signedIn());
    b.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("web files: only from the built app, with the security headers", async () => {
  const s = setup();
  const web = mkdtempSync(join(tmpdir(), "web-"));
  try {
    writeFileSync(join(web, "index.html"), "<p>hi</p>");
    const app = createApp({ db: s.db, config: { publicUrl: URL_, webDir: web }, services: s.services });
    const page = await app.request("/");
    assert.equal(await page.text(), "<p>hi</p>");
    assert.match(page.headers.get("content-security-policy")!, /script-src 'self'/);
    for (const p of ["/..%2f..%2fpackage.json", "/%2e%2e/manager.db", "/nope.js"]) assert.equal((await app.request(p)).status, 404, p);
    assert.ok(readFileSync(join(web, "index.html")));
  } finally {
    rmSync(web, { recursive: true, force: true });
  }
});
