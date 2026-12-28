import { test } from "node:test";
import assert from "node:assert/strict";
import { Bell, type Note, readWanted, SHOWS_MAX } from "../src/relay/bell.ts";
import { Codes } from "../src/relay/codes.ts";
import { isPusher, Signer } from "../src/relay/push.ts";
import { randomKey } from "../src/relay/protocol.ts";
import worker from "../src/relay/worker.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PUSH = "https://fcm.googleapis.com/fcm/send/abc:def";
const START = Date.UTC(2026, 11, 28, 12);
const show = (n: number) => `tt999000${String(n).padStart(3, "0")}`;

function storage() {
  const kept = new Map<string, unknown>();
  let alarm = 0;
  return {
    kept, alarmAt: () => alarm,
    get: async <T>(k: string) => structuredClone(kept.get(k)) as T | undefined,
    put: async (k: string, v: unknown) => void kept.set(k, structuredClone(v)),
    delete: async (k: string) => kept.delete(k),
    deleteAll: async () => kept.clear(),
    list: async <T>() => new Map(kept) as Map<string, T>,
    setAlarm: async (at: number) => void (alarm = at),
  };
}

/** The whole Worker with bells in memory, a catalog of air dates and a pusher that write down what they are asked. */
function site() {
  let clock = START;
  const now = () => clock;
  const dates = new Map<string, { name: string; videos: { season: number; episode: number; released: string }[] } | number>();
  const asked: string[] = [];
  const pushes: { to: string; headers: Record<string, string> }[] = [];
  let pusher = 201;
  const net = (async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return pushes.push({ to: url, headers: init.headers as Record<string, string> }), new Response(null, { status: pusher });
    const id = /\/meta\/series\/(tt\d+)\.json$/.exec(url)![1];
    asked.push(id);
    const d = dates.get(id);
    return typeof d === "object" ? Response.json({ meta: d }) : new Response("", { status: d ?? 404 });
  }) as unknown as typeof fetch;
  const codes = new Codes({ storage: storage() }, undefined, now);
  const signer = new Signer({ storage: storage() }, undefined, now);
  const [CODES, SIGNER] = [{ idFromName: () => 0, get: () => codes }, { idFromName: () => 0, get: () => signer }];
  const bells = new Map<unknown, { bell: Bell; store: ReturnType<typeof storage> }>();
  const at = (id: unknown) => {
    if (!bells.has(id)) {
      const store = storage();
      bells.set(id, { store, bell: new Bell({ storage: store }, { CODES, SIGNER }, now, net) });
    }
    return bells.get(id)!;
  };
  const env = { CODES, SIGNER, LINKS: CODES, SHELVES: CODES, BELLS: { idFromName: (n: string) => n, get: (id: unknown) => at(id).bell }, ASSETS: { fetch: async () => new Response("page") } };
  const app = "https://app.example.com";
  const [address, key] = [randomKey(), randomKey()];
  const post = (path: string, body: unknown = "", { k = key, origin = app } = {}) => worker.fetch(new Request(`${app}/alerts/${path}`, { method: "POST", headers: { origin, "x-alerts-key": k }, body: typeof body === "string" ? body : JSON.stringify(body) }), env);
  return {
    dates, asked, pushes, at, post, address, now,
    pusher: (status: number) => void (pusher = status),
    want: (more: Record<string, unknown> = {}) => post(address, { push: PUSH, shows: [show(1), show(2)], hour: 19, zone: "Europe/Paris", lang: "en", ...more }),
    note: async () => (await (await post(`${address}/note`)).json()) as Partial<Note>,
    key: async () => (await (await worker.fetch(new Request(`${app}/alerts/key`), env)).json()) as { key: string },
    /** Runs the alarms that are due until `to`. */
    async until(to: number) {
      const { store, bell } = at(address);
      for (let i = 0; i < 50 && store.kept.size && store.alarmAt() <= to; i++) {
        clock = Math.max(clock, store.alarmAt());
        const before = store.alarmAt();
        await bell.alarm();
        if (store.alarmAt() === before) break;
      }
      clock = Math.max(clock, to);
    },
  };
}
const airing = (name: string, ...days: number[]) => ({ name, videos: days.map((d, i) => ({ season: 1, episode: i + 1, released: new Date(START + d * DAY).toISOString() })) });

test("once a day at its hour the bell looks, and rings only when something came out", async () => {
  const s = site();
  s.dates.set(show(1), airing("Low Tide", -7, 0.1, 7.1));
  s.dates.set(show(2), airing("Foxglove", -3, 4));
  assert.equal((await s.want()).status, 200);
  assert.equal(s.at(s.address).store.alarmAt(), Date.UTC(2026, 11, 28, 18), "seven in the evening in Paris");
  await s.until(START + 0.5 * DAY);
  assert.equal(s.pushes.length, 1);
  assert.equal(s.pushes[0].to, PUSH);
  assert.deepEqual(await s.note(), { title: `{${show(1)}}`, body: "New: season 1, episode 2", to: `#/t/series/${show(1)}`, show: show(1), names: { [show(1)]: "Low Tide" } });
  assert.deepEqual(await s.note(), {}, "given once");
  await s.until(START + 3.5 * DAY);
  assert.equal(s.pushes.length, 1, "nothing for three days");
  await s.until(START + 4.5 * DAY);
  assert.equal(s.pushes.length, 2);
  assert.equal((await s.note()).show, show(2));
});

test("what a pusher gets says nothing of what it is about, and is signed for that pusher alone", async () => {
  const s = site();
  s.dates.set(show(1), airing("Low Tide", 0.1));
  await s.want({ lang: "fr" });
  await s.until(START + DAY / 2);
  const { headers } = s.pushes[0];
  assert.deepEqual(Object.keys(headers).sort(), ["authorization", "content-length", "topic", "ttl", "urgency"]);
  const [, token, open] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(headers.authorization)!;
  assert.equal(open, (await s.key()).key);
  const [head, body, signed] = token.split(".");
  const said = JSON.parse(Buffer.from(body, "base64url").toString()) as { aud: string; sub: string; exp: number };
  assert.deepEqual([said.aud, said.sub], ["https://fcm.googleapis.com", "https://app.example.com"], "the site itself, and nobody's address");
  assert.ok(said.exp > s.now() / 1000 - 12 * 3600 && said.exp < s.now() / 1000 + 24 * 3600);
  const k = await crypto.subtle.importKey("raw", Buffer.from(open, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, Buffer.from(signed, "base64url"), new TextEncoder().encode(`${head}.${body}`)));
  assert.equal((await s.note()).body, "Nouveau\u00a0: saison 1, épisode 1");
});

test("the signing key is one, however many ask first, and stays inside", async () => {
  const store = storage();
  const signer = new Signer({ storage: store });
  const keys = await Promise.all([1, 2, 3].map(async () => ((await (await signer.fetch(new Request("https://signer/key"))).json()) as { key: string }).key));
  assert.equal(new Set(keys).size, 1);
  assert.equal(Buffer.from(keys[0], "base64url").length, 65);
  const again = new Signer({ storage: store });
  assert.deepEqual(await (await again.fetch(new Request("https://signer/key"))).json(), { key: keys[0] });
  const s = site();
  assert.deepEqual(Object.keys(await s.key()), ["key"]);
});

test("a phone that was off hears of all of it once it is back", async () => {
  const s = site();
  s.dates.set(show(1), airing("Low Tide", 0.1, 1.1));
  s.dates.set(show(2), airing("Foxglove", 1.1));
  await s.want();
  await s.until(START + 0.5 * DAY);
  await s.until(START + 1.5 * DAY);
  assert.equal(s.pushes.length, 2);
  const note = await s.note();
  assert.deepEqual([note.title, note.body, note.to], ["New episodes of 2 shows", `{${show(1)}}, {${show(2)}}`, "#/alerts"]);
});

test("dates that do not come are asked for the next day, and an episode added late is told of once", async () => {
  const s = site();
  s.dates.set(show(1), 500);
  s.dates.set(show(2), airing("Foxglove", -8));
  await s.want();
  await s.until(START + 0.5 * DAY);
  assert.equal(s.pushes.length, 0);
  s.dates.set(show(1), airing("Low Tide", 0.1));
  s.dates.set(show(2), airing("Foxglove", -8, 0.2));
  await s.until(START + 1.5 * DAY);
  assert.deepEqual(Object.keys((await s.note()).names!), [show(1), show(2)]);
  // Its date moved: still the same episode.
  s.dates.set(show(1), airing("Low Tide", 1.9));
  await s.until(START + 3.5 * DAY);
  assert.equal(s.pushes.length, 1);
});

test("many shows are looked at in several goes, with one message at the end", async () => {
  const s = site();
  const shows = Array.from({ length: SHOWS_MAX }, (_, i) => show(i));
  for (const id of shows) s.dates.set(id, airing(id, 0.1));
  await s.want({ shows });
  const { bell, store } = s.at(s.address);
  await s.until(store.alarmAt() - 1);
  await bell.alarm();
  assert.deepEqual([s.asked.length, s.pushes.length], [40, 0], "a Worker may ask only so many addresses at once");
  await s.until(START + 0.5 * DAY);
  assert.deepEqual([s.asked.length, s.pushes.length, (await s.note()).title], [SHOWS_MAX, 1, `New episodes of ${SHOWS_MAX} shows`]);
  assert.equal(store.alarmAt(), Date.UTC(2026, 11, 29, 18));
});

test("a show switched off is not looked at, and one that comes back starts anew", async () => {
  const s = site();
  s.dates.set(show(1), airing("Low Tide", 0.1, 1.1));
  await s.want({ shows: [show(2)] });
  await s.until(START + 1.5 * DAY);
  assert.deepEqual([...new Set(s.asked)], [show(2)]);
  await s.want({ shows: [show(1)] });
  await s.until(START + 2.5 * DAY);
  assert.equal(s.pushes.length, 0, "what came out while it was off is not news");
});

test("a pusher that is busy is asked again, and a phone that is gone is forgotten", async () => {
  const s = site();
  s.dates.set(show(1), airing("Low Tide", 0.1, 1.1));
  await s.want();
  s.pusher(503);
  await s.until(START + 0.5 * DAY);
  assert.equal(s.pushes.length, 3, "three times, ten minutes apart");
  assert.equal(s.at(s.address).store.alarmAt(), Date.UTC(2026, 11, 29, 18));
  s.pusher(410);
  await s.until(START + 1.5 * DAY);
  assert.equal(s.at(s.address).store.kept.size, 0);
  assert.equal((await s.post(`${s.address}/note`)).status, 404);
});

test("only the app's own page and the key that made a bell reach it", async () => {
  const s = site();
  assert.equal((await s.post(s.address, "{}", { origin: "https://elsewhere.example.com" })).status, 404);
  assert.equal((await s.want()).status, 200);
  for (const path of ["", "/note", "/test", "/off"]) assert.equal((await s.post(s.address + path, "", { k: randomKey() })).status, 403, path);
  assert.equal((await s.post(`${s.address}/token`)).status, 404);
  assert.equal((await s.post("short/note")).status, 404);
  assert.equal((await s.post(`${s.address}/off`)).status, 200);
  assert.equal(s.at(s.address).store.kept.size, 0);
});

test("a try-out arrives, not too often, and leaves the real news where it is", async () => {
  const s = site();
  s.dates.set(show(1), airing("Low Tide", 0.1));
  await s.want();
  await s.until(START + 0.5 * DAY);
  const tried = await s.post(`${s.address}/test`);
  assert.deepEqual([tried.status, await tried.json()], [200, { ok: true, dates: true }]);
  assert.equal((await s.post(`${s.address}/test`)).status, 429);
  assert.deepEqual([(await s.note()).to, (await s.note()).show], ["#/alerts", show(1)]);
});

test("a bell nobody renews is forgotten, and new ones are given out sparingly", async () => {
  const s = site();
  await s.want();
  await s.until(START + 199 * DAY);
  assert.ok(s.at(s.address).store.kept.size);
  await s.until(START + 202 * DAY);
  assert.equal(s.at(s.address).store.kept.size, 0);
  const t = site();
  const wanted = { push: PUSH, shows: [], hour: 1, zone: "UTC", lang: "en" };
  const got = [];
  for (let i = 0; i < 32; i++) got.push((await t.post(randomKey(), wanted)).status);
  assert.deepEqual([got.filter((x) => x === 200).length, got.at(-1)], [30, 429]);
});

test("what a phone wants is checked, and only browsers' own pushers are ever called", () => {
  const good = { push: PUSH, shows: [show(1), show(1)], hour: 7, zone: "Asia/Kolkata", lang: "fr", more: 1 };
  assert.deepEqual(readWanted(good), { push: PUSH, shows: [show(1)], hour: 7, zone: "Asia/Kolkata", lang: "fr" });
  for (const bad of [null, "x", { ...good, hour: 24 }, { ...good, hour: 1.5 }, { ...good, zone: "Mars/Base" }, { ...good, zone: undefined }, { ...good, lang: "de" }, { ...good, shows: ["kitsu:1"] }, { ...good, shows: Array(SHOWS_MAX + 1).fill(show(1)) }, { ...good, push: "https://example.com/x" }]) assert.equal(readWanted(bad), null);
  for (const yes of [PUSH, "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) assert.ok(isPusher(yes), yes);
  for (const nope of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.example.com/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://192.0.2.1/x", "https://evilpush.apple.com/x", 5]) assert.ok(!isPusher(nope), String(nope));
});
