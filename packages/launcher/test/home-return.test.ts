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

/** The globals `returnFrom` finds on a Samsung TV. `tv.front` is the app on the screen, undefined on a TV that does not say. */
function onTv(tv: { front?: string; view?: boolean; shows?: boolean; asked?: number }) {
  const g = globalThis as Record<string, unknown>;
  const launched: unknown[] = [];
  /** Questions to the TV's service that wait for their answer. */
  let waiting = 0;
  // It refuses undefined for a callback, as the TV does.
  const strict = (f: unknown) => {
    if (typeof f !== "function" && f !== null) throw new TypeError("Cannot convert undefined to function.");
  };
  g.document = { visibilityState: "hidden" };
  g.XMLHttpRequest = class {
    status = 200;
    responseText = "";
    onload = () => {};
    onerror = () => {};
    open() {}
    send() {
      tv.asked = (tv.asked ?? 0) + 1;
      waiting++;
      this.responseText = JSON.stringify({ visible: tv.shows });
      setImmediate(() => {
        waiting--;
        if (tv.shows === undefined) this.onerror();
        else this.onload();
      });
    }
  };
  // The clock of the watch, which only `rounds` moves on: with a real one, a busy computer mixes up what comes first.
  const clocks = new Set<{ onmessage(): void }>();
  g.Worker = class {
    onmessage = () => {};
    constructor() {
      clocks.add(this);
    }
    terminate() {
      clocks.delete(this);
    }
  };
  if ("front" in tv) g.webapis = { appcommon: { getForegroundAppId: () => tv.front } };
  g.tizen = {
    ApplicationControl: class {},
    tvwindow: { getSource: () => ({ type: "HDMI", number: 2 }) },
    application: {
      getCurrentApplication: () => ({ appInfo: { id: "ScrtLaunch.Launcher" } }),
      getAppsContext: (ok: (l: { appId: string }[]) => void) => ok(tv.view ? [{ appId: "com.samsung.tv.homeupdateview" }] : []),
      launchAppControl: (_c: unknown, id: string, ok: unknown, err: unknown) => (strict(ok), strict(err), launched.push(id)),
      launch: () => {},
    },
  };
  return {
    launched,
    /** That many rounds of the clock, each over once the TV has answered all it was asked. */
    async rounds(n: number) {
      for (let i = 0; i < n; i++) {
        for (const c of [...clocks]) c.onmessage();
        do await new Promise((r) => setImmediate(r));
        while (waiting);
      }
    },
    off() {
      returnFrom(null);
      for (const k of ["document", "XMLHttpRequest", "tizen", "webapis", "Worker"]) delete g[k];
      assert.equal(clocks.size, 0, "no clock is left running");
    },
  };
}
const YOUTUBE = "9Ur5IzDKqV.TizenYouTube";
const HUB = "com.samsung.tv.csfs";

test("on the TV: Smart Hub on the screen after the app is a press of Home, though the app still counts as showing", async () => {
  const tv = { front: "ScrtLaunch.Launcher", shows: true };
  const t = onTv(tv);
  try {
    returnFrom(YOUTUBE);
    await t.rounds(1);
    tv.front = "com.samsung.tv.cobalt-yt";
    await t.rounds(2);
    assert.deepEqual(t.launched, []);
    tv.front = HUB;
    await t.rounds(1);
    assert.deepEqual(t.launched, ["ScrtLaunch.Launcher"]);
  } finally {
    t.off();
  }
});

test("on the TV: another input, or Smart Hub from before the app came up, brings nothing back", async () => {
  const tv = { front: HUB, shows: true };
  const t = onTv(tv);
  try {
    returnFrom(YOUTUBE);
    await t.rounds(2);
    tv.front = "com.samsung.tv.cobalt-yt";
    await t.rounds(1);
    tv.front = "org.tizen.tv-viewer";
    await t.rounds(2);
    assert.deepEqual(t.launched, []);
  } finally {
    t.off();
  }
});

test("on a TV that does not say what is on the screen, Smart Hub's view starting still counts", async () => {
  const tv: { view: boolean; shows?: boolean } = { view: false };
  const t = onTv(tv);
  try {
    returnFrom("rJeHak5zRg.Spotify");
    await t.rounds(1);
    tv.view = true;
    await t.rounds(1);
    assert.deepEqual(t.launched, ["ScrtLaunch.Launcher"]);
  } finally {
    t.off();
  }
});
