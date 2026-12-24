import { test } from "node:test";
import assert from "node:assert/strict";
import { returnFrom, type ReturnTv, watchReturn } from "../src/home-return.ts";
import { toInputs } from "../src/tv-inputs.ts";

/** A TV whose answers a test sets; `tick` is one round of the timer, with every answer in. */
function fake(over: Partial<{ shows: (boolean | null | undefined)[]; hub: (boolean | null)[] }> = {}) {
  const s = { hidden: true, source: "TV:1", back: 0, stopped: false, asked: 0 };
  let fn = () => {};
  const next = <T,>(l: T[] | undefined, none: T): T => (l?.length ? (l.length > 1 ? l.shift()! : l[0]) : none);
  const tv: ReturnTv = {
    shows: async () => (s.asked++, next(over.shows, undefined)),
    hubUp: async () => next(over.hub, null),
    source: () => s.source,
    hidden: () => s.hidden,
    comeBack: () => void s.back++,
    every: (f) => ((fn = f), () => void (s.stopped = true)),
  };
  const stop = watchReturn(tv);
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      fn();
      await new Promise((r) => setImmediate(r));
    }
  };
  return { s, tick, stop };
}

test("comes back once the app was seen and then says twice that it does not show", async () => {
  const t = fake({ shows: [true, true, false] });
  await t.tick(2);
  assert.equal(t.s.back, 0);
  // Both readings within one round: some apps say it for a second only.
  await t.tick();
  assert.deepEqual([t.s.back, t.s.stopped], [1, true]);
});

test("one stray answer in a film brings nothing over it", async () => {
  const t = fake({ shows: [true, false, true, true] });
  await t.tick(4);
  assert.equal(t.s.back, 0);
});

test("Smart Hub's view starting is a press of Home, also for an app the service does not know", async () => {
  const t = fake({ shows: [null], hub: [false, false, true] });
  await t.tick(3);
  assert.equal(t.s.back, 1);
  assert.equal(t.s.asked, 1);
  // Up already as the app opened: that is not a press.
  const u = fake({ shows: [null], hub: [true] });
  await u.tick(5);
  assert.equal(u.s.back, 0);
});

test("the viewer who changes the input stays there", async () => {
  const t = fake({ shows: [true, false] });
  await t.tick();
  t.s.source = "HDMI:2";
  await t.tick();
  assert.deepEqual([t.s.back, t.s.stopped], [0, true]);
});

test("an app that never came up, or a return by hand, ends the watch", async () => {
  const t = fake({ shows: [true] });
  t.s.hidden = false;
  await t.tick(51);
  assert.deepEqual([t.s.stopped, t.s.back], [true, 0]);
  const u = fake({ shows: [true] });
  await u.tick();
  u.s.hidden = false;
  await u.tick();
  assert.deepEqual([u.s.stopped, u.s.back], [true, 0]);
});

test("inputs: only HDMI ones, in port order, by the name the TV has", () => {
  assert.deepEqual(
    toInputs([{ type: "HDMI", number: 2 }, { type: "TV", number: 1 }, { type: "HDMI", number: 1, editName: "Console " }]),
    [{ id: "source:HDMI:1", label: "Console" }, { id: "source:HDMI:2", label: "HDMI 2" }],
  );
});

test("on the TV: comes back by an app control the TV accepts (it refuses undefined for a callback)", async () => {
  const g = globalThis as Record<string, unknown>;
  const launched: unknown[] = [];
  let hub = false;
  const strict = (f: unknown) => {
    if (typeof f !== "function" && f !== null) throw new TypeError("Cannot convert undefined to function.");
  };
  g.document = { visibilityState: "hidden" };
  g.XMLHttpRequest = class {
    onerror = () => {};
    open() {}
    send() {
      queueMicrotask(() => this.onerror());
    }
  };
  g.tizen = {
    ApplicationControl: class {},
    application: {
      getCurrentApplication: () => ({ appInfo: { id: "ScrtLaunch.Launcher" } }),
      getAppsContext: (ok: (l: { appId: string }[]) => void) => ok(hub ? [{ appId: "com.samsung.tv.homeupdateview" }] : []),
      launchAppControl: (_c: unknown, id: string, ok: unknown, err: unknown) => (strict(ok), strict(err), launched.push(id)),
      launch: () => {},
    },
  };
  try {
    returnFrom("3201606009684");
    await new Promise((r) => setTimeout(r, 500));
    hub = true;
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(launched, ["ScrtLaunch.Launcher"]);
  } finally {
    returnFrom(null);
    for (const k of ["document", "XMLHttpRequest", "tizen"]) delete g[k];
  }
});
