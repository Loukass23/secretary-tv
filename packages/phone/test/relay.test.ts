import { test } from "node:test";
import assert from "node:assert/strict";
import type { ObjectState, Socket } from "../src/relay/cf.ts";
import { Codes } from "../src/relay/codes.ts";
import { hashOf, TvLink } from "../src/relay/link.ts";
import { passToMdblist } from "../src/relay/mdblist.ts";
import { type Asked, CLOSE, MESSAGE_MAX, OFFER_MS, PHONES_MAX, randomKey, type PhoneInfo } from "../src/relay/protocol.ts";

const TV = randomKey();

function storage() {
  const kept = new Map<string, unknown>();
  let alarm = 0;
  return {
    kept,
    alarmAt: () => alarm,
    get: async <T>(k: string) => structuredClone(kept.get(k)) as T | undefined,
    put: async (k: string, v: unknown) => void kept.set(k, structuredClone(v)),
    delete: async (k: string) => kept.delete(k),
    deleteAll: async () => kept.clear(),
    list: async <T>() => new Map(kept) as Map<string, T>,
    setAlarm: async (at: number) => void (alarm = at),
  };
}

interface FakeSocket extends Socket {
  got: Record<string, unknown>[];
  closed: number | null;
}

/** A relay for one TV, as Workers would run it. */
function relay() {
  let clock = 1_000_000;
  const now = () => clock;
  const codes = new Codes({ storage: storage() }, undefined, now);
  const env = { CODES: { idFromName: () => 0, get: () => codes } };
  const store = storage();
  const sockets: FakeSocket[] = [];
  const state: ObjectState = {
    storage: store,
    acceptWebSocket: (ws) => void sockets.push(ws as FakeSocket),
    getWebSockets: () => sockets.filter((s) => s.closed === null),
    setWebSocketAutoResponse() {},
  };
  let link = new TvLink(state, env, now);
  const open = () => {
    let kept: unknown = null;
    const ws: FakeSocket = { got: [], closed: null, send: (d) => void ws.got.push(JSON.parse(d)), close: (code = 1000) => void (ws.closed = code), serializeAttachment: (v) => void (kept = structuredClone(v)), deserializeAttachment: () => kept };
    link.accept(ws, TV);
    return ws;
  };
  const say = (ws: FakeSocket, m: unknown) => link.webSocketMessage(ws, typeof m === "string" ? m : JSON.stringify(m));
  const key = randomKey();
  return {
    store, open, say, codes,
    pass: (ms: number) => void (clock += ms),
    /** The object went to sleep and woke up: nothing in memory is left. */
    sleep: () => void (link = new TvLink(state, env, now)),
    async tv(k = key, name = "Kino") {
      const ws = open();
      await say(ws, { hello: "tv", key: k, name });
      return ws;
    },
    async offer(tv: FakeSocket) {
      await say(tv, { offer: true });
      return tv.got.at(-1) as { offer: string; short: string; until: number };
    },
    pair: async (code: string, name = "Pixel") => {
      const res = await link.fetch(new Request("https://link/pair", { method: "POST", body: JSON.stringify({ code, name }) }));
      return { status: res.status, body: (await res.json()) as { phone: string; key: string; tv: string; error?: string } };
    },
    async phone(p: { phone: string; key: string }) {
      const ws = open();
      await say(ws, { hello: "phone", phone: p.phone, key: p.key });
      return ws;
    },
    async leave(ws: FakeSocket) {
      ws.closed ??= 1001;
      await link.webSocketClose(ws);
    },
    alarm: () => link.alarm(),
  };
}
const search = (n: number, text = "dune"): { m: Asked } => ({ m: { do: "search", text, n } });
const phones = (tv: FakeSocket) => (tv.got.filter((m) => m.phones).at(-1)?.phones ?? []) as PhoneInfo[];

test("a phone pairs with the code on the TV, then each hears the other", async () => {
  const r = relay();
  const tv = await r.tv();
  const { offer } = await r.offer(tv);
  const p = await r.pair(offer);
  assert.equal(p.status, 200);
  assert.equal(p.body.tv, "Kino");
  const phone = await r.phone(p.body);
  assert.deepEqual(phone.got[0], { tv: { name: "Kino", here: true } });
  assert.deepEqual(phones(tv).map((x) => [x.name, x.here]), [["Pixel", true]]);

  await r.say(phone, search(1));
  assert.deepEqual(tv.got.at(-1), { from: p.body.phone, m: { do: "search", text: "dune", n: 1 } });
  await r.say(tv, { m: { say: "done", n: 1, ok: true } });
  assert.deepEqual(phone.got.at(-1), { m: { say: "done", n: 1, ok: true } });
});

test("a code pairs once, and not after ten minutes", async () => {
  const r = relay();
  const tv = await r.tv();
  const first = await r.offer(tv);
  assert.equal((await r.pair(first.offer)).status, 200);
  assert.equal((await r.pair(first.offer)).status, 410);
  const late = await r.offer(tv);
  r.pass(OFFER_MS + 1);
  assert.equal((await r.pair(late.offer)).status, 410);
  assert.equal(phones(tv).length, 1);
});

test("a newer code ends the one before, and five wrong ones end the offer", async () => {
  const r = relay();
  const tv = await r.tv();
  const old = await r.offer(tv);
  const next = await r.offer(tv);
  assert.equal((await r.pair(old.offer)).status, 403);
  for (let i = 0; i < 4; i++) await r.pair(randomKey());
  assert.equal((await r.pair(next.offer)).status, 410);
});

test("the short code gives the long one, once", async () => {
  const r = relay();
  const tv = await r.tv();
  const { offer, short } = await r.offer(tv);
  const find = async (s: string) => (await r.codes.fetch(new Request("https://codes/find", { method: "POST", body: JSON.stringify({ short: s }) }))).json();
  assert.deepEqual(await find(`${short.slice(0, 4)}-${short.slice(4)}`.toUpperCase()), { tv: TV, code: offer });
  assert.deepEqual(await find(short), { error: "expired" });
  assert.deepEqual(await find("nonsense!"), { error: "expired" });
  const { short: late } = await r.offer(tv);
  r.pass(OFFER_MS + 1);
  assert.deepEqual(await find(late), { error: "expired" });
});

test("guessing short codes is slowed down for everybody", async () => {
  const r = relay();
  const ask = async () => (await r.codes.fetch(new Request("https://codes/find", { method: "POST", body: JSON.stringify({ short: randomKey(8) }) }))).status;
  for (let i = 0; i < 60; i++) assert.equal(await ask(), 404);
  assert.equal(await ask(), 429);
  r.pass(60_001);
  assert.equal(await ask(), 404);
});

test("a phone removed on the TV is let go and cannot come back", async () => {
  const r = relay();
  const tv = await r.tv();
  const p = (await r.pair((await r.offer(tv)).offer)).body;
  const phone = await r.phone(p);
  await r.say(tv, { drop: p.phone });
  assert.equal(phone.closed, CLOSE.unknown);
  assert.deepEqual(phones(tv), []);
  assert.equal((await r.phone(p)).closed, CLOSE.unknown);
});

test("nobody gets in without the right key", async () => {
  const r = relay();
  const tv = await r.tv();
  const p = (await r.pair((await r.offer(tv)).offer)).body;
  assert.equal((await r.phone({ phone: p.phone, key: randomKey() })).closed, CLOSE.unknown);
  assert.equal((await r.phone({ phone: randomKey(), key: p.key })).closed, CLOSE.unknown);
  assert.equal((await r.phone({ phone: "__proto__", key: p.key })).closed, CLOSE.unknown);
  assert.equal((await r.tv(randomKey())).closed, CLOSE.unknown, "another TV under the same id");
  assert.equal(tv.closed, null);
  const mute = r.open();
  await r.say(mute, search(1));
  assert.equal(mute.closed, CLOSE.bad, "asks before it said who it is");
  assert.equal(tv.got.filter((m) => m.from).length, 0);
});

test("a phone can only ask what a phone may ask", async () => {
  const r = relay();
  const tv = await r.tv();
  const p = (await r.pair((await r.offer(tv)).offer)).body;
  const phone = await r.phone(p);
  const before = tv.got.length;
  await r.say(phone, { offer: true });
  await r.say(phone, { drop: p.phone });
  await r.say(phone, { m: { do: "eval", text: "1", n: 1 } });
  await r.say(phone, { m: { say: "done", n: 1, ok: true } });
  assert.equal(tv.got.length, before);
  assert.equal(phone.closed, null);
});

test("what is kept opens nothing: keys and the code are hashes", async () => {
  const r = relay();
  const tv = await r.tv();
  const p = (await r.pair((await r.offer(tv)).offer)).body;
  const { offer } = await r.offer(tv);
  await r.say(await r.phone(p), search(1, "a very private search"));
  const kept = JSON.stringify([...r.store.kept]);
  for (const secret of [p.key, offer, "private"]) assert.ok(!kept.includes(secret));
  assert.ok(kept.includes(await hashOf(p.key)));
});

test("a phone hears that the TV left, came back, and is told when nobody is there", async () => {
  const r = relay();
  const tv = await r.tv();
  const p = (await r.pair((await r.offer(tv)).offer)).body;
  const phone = await r.phone(p);
  await r.leave(tv);
  assert.deepEqual(phone.got.at(-1), { tv: { name: "Kino", here: false } });
  await r.say(phone, search(7));
  assert.deepEqual(phone.got.at(-1), { m: { say: "done", n: 7, ok: false, why: "away" } });
  await r.tv();
  assert.deepEqual(phone.got.at(-1), { tv: { name: "Kino", here: true } });
});

test("the same TV or phone again takes the place of its last line", async () => {
  const r = relay();
  const tv = await r.tv();
  const p = (await r.pair((await r.offer(tv)).offer)).body;
  const phone = await r.phone(p);
  const again = await r.phone(p);
  assert.equal(phone.closed, CLOSE.replaced);
  await r.leave(phone);
  assert.deepEqual(phones(tv).map((x) => x.here), [true]);
  const tv2 = await r.tv();
  assert.equal(tv.closed, CLOSE.replaced);
  await r.leave(tv);
  assert.deepEqual(again.got.at(-1), { tv: { name: "Kino", here: true } }, "the old line's end is not the TV's");
  await r.say(again, search(2));
  assert.equal((tv2.got.at(-1) as { from: string }).from, p.phone);
});

test("it goes on after a sleep", async () => {
  const r = relay();
  const tv = await r.tv();
  const p = (await r.pair((await r.offer(tv)).offer)).body;
  const phone = await r.phone(p);
  r.sleep();
  await r.say(phone, search(3));
  assert.equal((tv.got.at(-1) as { m: Asked }).m.n, 3);
});

test("too long, too much and nonsense end the line", async () => {
  const r = relay();
  const tv = await r.tv();
  const p = (await r.pair((await r.offer(tv)).offer)).body;
  const long = await r.phone(p);
  await r.say(long, "x".repeat(MESSAGE_MAX + 1));
  assert.equal(long.closed, CLOSE.bad);
  const odd = await r.phone(p);
  await r.say(odd, "{");
  assert.equal(odd.closed, CLOSE.bad);
  const fast = await r.phone(p);
  for (let i = 0; i < 59; i++) await r.say(fast, search(i));
  assert.equal(fast.closed, null);
  await r.say(fast, search(60));
  assert.equal(fast.closed, CLOSE.busy);
  const steady = await r.phone(p);
  for (let i = 0; i < 200; i++, r.pass(60)) await r.say(steady, search(i));
  assert.equal(steady.closed, null);
});

test("a TV takes twelve phones", async () => {
  const r = relay();
  const tv = await r.tv();
  for (let i = 0; i < PHONES_MAX; i++) assert.equal((await r.pair((await r.offer(tv)).offer)).status, 200);
  assert.equal((await r.pair((await r.offer(tv)).offer)).status, 409);
});

test("a TV nobody uses is forgotten", async () => {
  const r = relay();
  const tv = await r.tv();
  await r.pair((await r.offer(tv)).offer);
  r.pass(100 * 86_400_000);
  await r.tv();
  r.pass(150 * 86_400_000);
  await r.alarm();
  assert.ok(r.store.kept.size > 0, "seen 150 days ago");
  r.pass(60 * 86_400_000);
  await r.alarm();
  assert.equal(r.store.kept.size, 0);
});

test("only the few MDBList changes go through, from the app's own page", async () => {
  const seen: string[] = [];
  const f = (async (url: string) => (seen.push(url), Response.json({ added: 1 }))) as unknown as typeof fetch;
  const ask = (path: string, { origin = "https://app.example.com", key = "abcdefghij1234", method = "POST" } = {}) =>
    passToMdblist(new Request(`https://app.example.com/mdblist${path}`, { method, headers: { origin, "x-mdblist-key": key }, ...(method === "POST" && { body: "{}" }) }), path, f);
  assert.equal((await ask("/watchlist/items/add")).status, 200);
  assert.deepEqual(seen, ["https://api.mdblist.com/watchlist/items/add?apikey=abcdefghij1234"]);
  assert.equal((await ask("/user")).status, 404);
  assert.equal((await ask("/../lists")).status, 404);
  assert.equal((await ask("/sync/watched", { origin: "https://elsewhere.example.com" })).status, 403);
  assert.equal((await ask("/sync/watched", { key: "a b" })).status, 400);
  assert.equal((await ask("/sync/watched", { method: "GET" })).status, 404);
  assert.equal(seen.length, 1);
});
