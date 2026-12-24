import { test } from "node:test";
import assert from "node:assert/strict";
import type { Outcome, Plan } from "../src/changes.ts";
import { createPace, PACE_MAX } from "../src/pace.ts";
import type { FakeAccount } from "./fake-nuvio.ts";
import { uc } from "./fake-youtube.ts";
import { setup } from "./harness.ts";

/** Time that passes only while somebody waits for it. */
function clock() {
  const c = { t: 1_000_000, naps: [] as number[] };
  return { c, now: () => c.t, sleep: async (ms: number) => { c.naps.push(ms); c.t += ms; } };
}
/** Refuses everybody for `block` ms once it was asked more than `limit` times in ten seconds, as Cloudflare does. */
function strict(f: typeof fetch, now: () => number, { limit, block, header }: { limit: number; block: number; header?: string }) {
  const s = { asked: [] as number[], until: -Infinity, refused: 0 };
  const g = (async (input: string, init: RequestInit) => {
    const t = now();
    s.asked = [...s.asked.filter((x) => t - x < 10_000), t];
    if (s.asked.length > limit) s.until = Math.max(s.until, t + block);
    if (t < s.until) {
      s.refused++;
      return new Response("<title>Access denied</title>Error 1015", { status: 429, headers: header ? { "retry-after": header } : {} });
    }
    return f(input, init);
  }) as typeof fetch;
  return { s, fetch: g };
}
const ok = (async () => new Response("{}")) as unknown as typeof fetch;

test("a few requests go out at once; many are spread, in their order", async () => {
  const { c, now, sleep } = clock();
  const order: string[] = [];
  const at: number[] = [];
  const f = createPace({ now, sleep, fetch: (async (u: string) => (order.push(u), at.push(now()), new Response("{}"))) as typeof fetch });
  await Promise.all(Array.from({ length: PACE_MAX }, (_, i) => f(`r${i}`)));
  assert.deepEqual(c.naps, []);
  await Promise.all(Array.from({ length: 100 }, (_, i) => f(`s${i}`)));
  assert.deepEqual(order.slice(PACE_MAX), Array.from({ length: 100 }, (_, i) => `s${i}`));
  for (const t of at) assert.ok(at.filter((x) => x >= t && x < t + 10_000).length <= PACE_MAX);
});

test("refused, everything waits once, then goes on at half the pace, and nothing is lost", async () => {
  const { c, now, sleep } = clock();
  const nuvio = strict(ok, now, { limit: 25, block: 12_000 });
  const said: string[] = [];
  const f = createPace({ now, sleep, fetch: nuvio.fetch, log: (l) => said.push(l) });
  const all = await Promise.all(Array.from({ length: 200 }, (_, i) => f(`r${i}`)));
  assert.ok(all.every((r) => r.status === 200));
  assert.deepEqual(said, ["Nuvio asks for fewer requests: quiet for 15 s"], "one refusal, though fifteen were on their way");
  assert.ok(nuvio.s.refused <= PACE_MAX - 25, String(nuvio.s.refused));
  assert.ok(c.t < 1_000_000 + 150_000);
});

test("how long Nuvio asks to wait is how long it waits", async () => {
  const { c, now, sleep } = clock();
  const f = createPace({ now, sleep, fetch: strict(ok, now, { limit: 1, block: 40_000, header: "42" }).fetch });
  await f("a");
  assert.equal((await f("b")).status, 200);
  assert.deepEqual(c.naps, [42_000]);
});

test("a Nuvio that goes on refusing is told as it is, after a while, and the next one still tries", async () => {
  const { c, now, sleep } = clock();
  let open = false;
  const f = createPace({ now, sleep, fetch: (async () => new Response("{}", { status: open ? 200 : 429 })) as unknown as typeof fetch });
  assert.equal((await f("a")).status, 429);
  assert.deepEqual(c.naps, [15_000, 30_000, 60_000]);
  open = true;
  assert.equal((await f("b")).status, 200);
});

test("the usual pace comes back when Nuvio has not complained for ten minutes", async () => {
  const { c, now, sleep } = clock();
  let first = true;
  const f = createPace({ now, sleep, fetch: (async () => (first ? ((first = false), new Response("", { status: 429 })) : new Response("{}"))) as unknown as typeof fetch });
  await f("a");
  c.t += 60_000;
  c.naps.length = 0;
  await Promise.all(Array.from({ length: PACE_MAX }, () => f("b")));
  assert.equal(c.naps.length, 1, "half the pace");
  c.t += 11 * 60_000;
  c.naps.length = 0;
  await Promise.all(Array.from({ length: PACE_MAX }, () => f("c")));
  assert.equal(c.naps.length, 0);
});

test("other answers and failures pass through, and hold nobody up", async () => {
  const { now, sleep } = clock();
  const f = createPace({ now, sleep, fetch: (async (u: string) => { if (u === "down") throw new TypeError("fetch failed"); return new Response("no", { status: 500 }); }) as typeof fetch });
  await assert.rejects(f("down"), /fetch failed/);
  assert.equal((await f("x")).status, 500);
  await assert.rejects(f("y", { signal: AbortSignal.abort(new Error("left")) }), /left/);
  assert.equal((await f("z")).status, 500);
});

const FAMILY = (): FakeAccount[] => [1, 2].map((a) => ({ id: `acc${a}`, profiles: [1, 2, 3, 4, 5, 6].map((index) => ({ index, name: `P${a}${index}` })) }));

async function wholeFamily(paced: boolean) {
  const { now, sleep, c } = clock();
  const accounts = FAMILY();
  let nuvio!: ReturnType<typeof strict>;
  const s = setup({ accounts, through: (f) => (nuvio = strict(f, now, { limit: 60, block: 30_000 }), paced ? createPace({ now, sleep, fetch: nuvio.fetch }) : nuvio.fetch) });
  const admin = await s.admin();
  const targets: { linkId: string; profile: number }[] = [];
  for (const a of accounts) {
    const { linkId } = await s.link(admin, a.id);
    for (const p of a.profiles) targets.push({ linkId: linkId!, profile: p.index });
  }
  // The sign-ins are behind us.
  c.t += 60_000;
  const key = (t: { linkId: string; profile: number }) => `${t.linkId}/${t.profile}`;
  const order = { do: "youtube", targets, channels: Object.fromEntries(targets.map((t) => [key(t), [{ id: uc(1), name: "The Harbour" }]])) };
  const start = c.t;
  const plans = (await admin.call<Plan[]>("POST", "/plan", { order })).body;
  const out = (await admin.call<Outcome[]>("POST", "/apply", { order, tokens: Object.fromEntries(plans.flatMap((p) => (p.token ? [[key(p), p.token]] : []))) })).body;
  const kept = accounts.flatMap((a) => a.profiles).filter((p) => p.settings?.["secretary-youtube"]).length;
  const writes = s.nuvio.writes.length;
  return { planned: plans.filter((p) => p.token).length, done: out.filter((o) => o.status === "done").length, kept, writes, refused: nuvio.s.refused, sec: Math.round((c.t - start) / 1000) };
}

test("a change to a family of twelve goes through where it was cut short before", async () => {
  const before = await wholeFamily(false);
  assert.ok(before.planned < 12 && before.refused > 0, JSON.stringify(before));
  const { sec, ...after } = await wholeFamily(true);
  assert.deepEqual(after, { planned: 12, done: 12, kept: 12, writes: 12, refused: 0 }, "each written once");
  assert.ok(sec < 120, `${sec} s`);
  console.log(`# whole family: ${sec} s, before: ${JSON.stringify(before)}`);
});
