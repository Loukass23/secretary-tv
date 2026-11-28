import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToB64url } from "../src/auth.ts";
import type { StorageLike } from "../src/cf.ts";
import { FriendBox, friendCode, INVITE_TTL_MS, normalizeFriendCode, ONLINE_MS, publicCard, showFriendCode } from "../src/friends.ts";
import { createHandler, type Env, type FriendsAnswer } from "../src/service.ts";

const NUVIO = "https://nuvio.test";
const NOW = 1_800_000_000_000;
const enc = new TextEncoder();

function memoryStorage(): StorageLike {
  const data = new Map<string, unknown>();
  return {
    get: async <T>(k: string) => structuredClone(data.get(k)) as T | undefined,
    put: async (k: string, v: unknown) => void data.set(k, structuredClone(v)),
    deleteAll: async () => data.clear(),
    setAlarm: async () => {},
    deleteAlarm: async () => {},
  };
}

async function service() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1", alg: "ES256", use: "sig" };
  const sign = async (sub: string) => {
    const claims = { sub, aud: "authenticated", role: "authenticated", iss: `${NUVIO}/auth/v1`, exp: NOW / 1000 + 86_400 };
    const head = `${bytesToB64url(enc.encode(JSON.stringify({ alg: "ES256", kid: "k1", typ: "JWT" })))}.${bytesToB64url(enc.encode(JSON.stringify(claims)))}`;
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, enc.encode(head));
    return `${head}.${bytesToB64url(sig)}`;
  };
  const tokens = { ann: await sign("user-ann"), bo: await sign("user-bo") };
  const names = new Map([[tokens.ann, "Ann"], [tokens.bo, "Bo"]]);
  let now = NOW;
  const boxes = new Map<string, FriendBox>();
  const env = {
    NUVIO_URL: NUVIO,
    NUVIO_KEY: "pk",
    TICKET_SECRET: "test-secret",
    ROOMS: { idFromName: (n: string) => n, get: () => ({ fetch: async () => new Response("", { status: 500 }) }) },
    FRIENDS: {
      idFromName: (n: string) => n,
      get: (id: unknown) => {
        const name = String(id);
        if (!boxes.has(name)) boxes.set(name, new FriendBox({ storage: memoryStorage() }, undefined, () => now));
        const obj = boxes.get(name)!;
        return { fetch: (input: Request | string, init?: RequestInit) => obj.fetch(input instanceof Request ? input : new Request(input, init)) };
      },
    },
  } as Env;
  const f = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/jwks.json")) return new Response(JSON.stringify({ keys: [jwk] }));
    if (String(url).endsWith("/rpc/sync_pull_profiles")) {
      const auth = new Headers(init?.headers).get("Authorization")?.replace("Bearer ", "") ?? "";
      return new Response(JSON.stringify([{ profile_index: 1, name: names.get(auth), avatar_color_hex: "#112233" }]));
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  const handle = createHandler({ fetch: f, now: () => now });
  const as = (who: keyof typeof tokens) => async (path: string, body: object) => {
    const res = await handle(
      new Request(`https://party.test${path}`, { method: "POST", headers: { Authorization: `Bearer ${tokens[who]}` }, body: JSON.stringify({ profile: 1, ...body }) }),
      env,
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { ann: as("ann"), bo: as("bo"), tick: (ms: number) => void (now += ms) };
}

test("friend codes: stable per profile, eight code letters, forgiving to type", async () => {
  const a = await friendCode("s", "user-1:1");
  assert.match(a, /^[2-9A-HJKMNP-Z]{8}$/);
  assert.equal(await friendCode("s", "user-1:1"), a);
  assert.notEqual(await friendCode("s", "user-1:2"), a);
  assert.notEqual(await friendCode("other", "user-1:1"), a);
  assert.equal(normalizeFriendCode(showFriendCode(a).toLowerCase()), a);
  assert.equal(normalizeFriendCode("ABCD-EFG0"), null);
});

test("adding by code links both sides; each sees the other's card and what they watch", async () => {
  const { ann, bo } = await service();
  const annMe = (await ann("/friends/sync", {})).body as unknown as FriendsAnswer;
  const boMe = (await bo("/friends/sync", { watching: { title: "A show", contentId: "tt1:1:2" }, room: "k7qx2m" })).body as unknown as FriendsAnswer;
  assert.deepEqual(annMe.friends, []);
  assert.equal((await ann("/friends/add", { code: annMe.code })).status, 400, "not your own code");
  assert.equal((await ann("/friends/add", { code: "2222-2222" })).status, 404, "a code nobody has");
  const added = await ann("/friends/add", { code: showFriendCode(boMe.code) });
  assert.equal(added.status, 200);
  assert.equal(added.body.name, "Bo");
  const annSees = (await ann("/friends/sync", {})).body as unknown as FriendsAnswer;
  assert.deepEqual(annSees.friends.map((f) => [f.name, f.online, f.watching?.title, f.room]), [["Bo", true, "A show", "K7QX2M"]]);
  const boSees = (await bo("/friends/sync", {})).body as unknown as FriendsAnswer;
  assert.deepEqual(boSees.friends.map((f) => f.code), [annMe.code]);
});

test("invites reach friends only, and go once seen or after six hours", async () => {
  const { ann, bo, tick } = await service();
  const a = ((await ann("/friends/sync", {})).body as unknown as FriendsAnswer).code;
  const b = ((await bo("/friends/sync", {})).body as unknown as FriendsAnswer).code;
  assert.equal((await ann("/friends/invite", { code: b, room: "K7QX2M", title: "A film" })).status, 403);
  await ann("/friends/add", { code: b });
  assert.equal((await ann("/friends/invite", { code: b, room: "K7QX2M", title: "A film" })).status, 200);
  const got = ((await bo("/friends/sync", {})).body as unknown as FriendsAnswer).invites;
  assert.deepEqual(got.map((i) => [i.from, i.name, i.room, i.title]), [[a, "Ann", "K7QX2M", "A film"]]);
  assert.equal(((await bo("/friends/sync", { seenInvites: got[0].at })).body as unknown as FriendsAnswer).invites.length, 0);
  await ann("/friends/invite", { code: b, room: "K7QX2M", title: "Again" });
  tick(INVITE_TTL_MS + 1);
  assert.equal(((await bo("/friends/sync", {})).body as unknown as FriendsAnswer).invites.length, 0);
});

test("removing a friend unlinks both sides; offline friends show no watching line", async () => {
  const { ann, bo, tick } = await service();
  const b = ((await bo("/friends/sync", { watching: { title: "Late film" } })).body as unknown as FriendsAnswer).code;
  await ann("/friends/add", { code: b });
  tick(ONLINE_MS + 1);
  const seen = ((await ann("/friends/sync", {})).body as unknown as FriendsAnswer).friends[0];
  assert.deepEqual([seen.online, seen.watching], [false, undefined]);
  await ann("/friends/remove", { code: b });
  assert.deepEqual(((await bo("/friends/sync", {})).body as unknown as FriendsAnswer).friends, []);
  assert.equal(publicCard(undefined, NOW), null);
});
