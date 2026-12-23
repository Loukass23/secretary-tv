import { test } from "node:test";
import assert from "node:assert/strict";
import { createAccounts, listProfiles, memoryKv, type Session } from "../src/index.ts";

const config = { url: "https://nuvio.example.com", key: "k" };
const session = (userId: string, exp = Date.now() + 3600_000): Session => ({ access: `a-${userId}`, refresh: `r-${userId}`, exp, userId, anonymous: false });
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

test("the one account of an older Secretary is the first, and still watching the same profile", () => {
  const kv = memoryKv();
  kv.set("sectv.nuvio.session", session("u1"));
  kv.set("sectv.nuvio.profile", 3);
  for (const a of [createAccounts({ config, kv }), createAccounts({ config, kv })]) {
    assert.deepEqual([a.all().map((x) => x.id), a.activeId(), a.client().session.profile()], [["u1"], "u1", 3]);
  }
  assert.equal(kv.get("sectv.nuvio.session"), null);
});

test("an anonymous session left by a sign-in is not an account", () => {
  const kv = memoryKv();
  kv.set("sectv.nuvio.session", { ...session("anon"), anonymous: true });
  const a = createAccounts({ config, kv });
  assert.deepEqual([a.all(), a.client().session.signedIn()], [[], false]);
});

test("signing in adds an account but nobody watches as it until a profile is picked", () => {
  const kv = memoryKv();
  const a = createAccounts({ config, kv });
  a.select(a.adopt(session("u1")), 2);
  a.adopt(session("u2"));
  assert.deepEqual([a.activeId(), a.all().length], ["u1", 2]);
  a.select("u2", 4);
  a.select("u1", 2);
  const again = createAccounts({ config, kv });
  assert.equal(again.client().session.get()?.userId, "u1");
  assert.deepEqual(again.all().map((x) => x.client.session.profile()), [2, 4], "each remembers its own profile");
  a.adopt({ ...session("u2"), refresh: "newer" });
  assert.deepEqual([a.all().length, a.all()[1].client.session.get()?.refresh], [2, "newer"]);
});

test("a token renewed during a switch stays with its account", async () => {
  let answer!: (r: Response) => void;
  const kv = memoryKv();
  const a = createAccounts({ config, kv, fetch: () => new Promise((r) => (answer = r)) });
  a.adopt(session("u1", 0));
  a.adopt(session("u2"));
  a.select("u1", 1);
  const going = a.client().token();
  a.select("u2", 1);
  answer(json({ access_token: "new-u1", refresh_token: "new-r1", expires_in: 3600, user: { id: "u1" } }));
  await going;
  assert.equal(a.client().session.get()?.access, "a-u2");
  assert.equal(createAccounts({ config, kv }).all()[0].client.session.get()?.refresh, "new-r1");
});

test("a session Nuvio ended leaves the other account alone, and nobody watching as its own", async () => {
  const kv = memoryKv();
  const a = createAccounts({ config, kv, fetch: async () => json({ error_code: "refresh_token_not_found" }, 400) });
  a.adopt(session("u1", 0));
  a.adopt(session("u2"));
  a.select("u1", 3);
  let told = 0;
  a.subscribe(() => told++);
  await a.client().token();
  assert.deepEqual([a.activeId(), told, a.client().session.signedIn()], [null, 1, false]);
  assert.deepEqual(a.all().map((x) => x.client.session.signedIn()), [false, true]);
  a.select("u1", 1);
  assert.equal(a.activeId(), null, "it cannot be picked before signing in again");
});

test("signing one out keeps the others, and a renewal on its way is not kept", async () => {
  const kv = memoryKv();
  let renewed!: (r: Response) => void;
  const a = createAccounts({ config, kv, fetch: (u) => (String(u).includes("logout") ? Promise.reject(new TypeError("offline")) : new Promise((r) => (renewed = r))) });
  a.adopt(session("u1", 0));
  a.adopt(session("u2"));
  a.select("u1", 1);
  const going = a.client().token();
  await a.remove("u1");
  renewed(json({ access_token: "x", refresh_token: "y", expires_in: 3600, user: { id: "u1" } }));
  await going;
  assert.deepEqual([a.activeId(), a.all().map((x) => x.id), kv.get("sectv.nuvio.session#u1")], [null, ["u2"], null]);
});

test("asked at start, nobody watches yet but the last one is remembered", () => {
  const kv = memoryKv();
  const a = createAccounts({ config, kv });
  a.select(a.adopt(session("u1")), 2);
  const asked = createAccounts({ config, kv, ask: true });
  assert.deepEqual([asked.activeId(), asked.last, asked.client().session.signedIn()], [null, "u1", false]);
});

test("each account reads its own profiles", async () => {
  const seen: string[] = [];
  const a = createAccounts({ config, kv: memoryKv(), fetch: async (_u, init) => (seen.push((init?.headers as Record<string, string>).authorization), json([])) });
  a.adopt(session("u1"));
  a.adopt(session("u2"));
  await Promise.all(a.all().map((x) => listProfiles(x.client)));
  assert.deepEqual(seen.sort(), ["Bearer a-u1", "Bearer a-u2"]);
});
