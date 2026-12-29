import assert from "node:assert/strict";
import { test } from "node:test";

const data = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => data.get(k) ?? null,
  setItem: (k: string, v: string) => void data.set(k, v),
  removeItem: (k: string) => void data.delete(k),
};

const { brightness, cycleMode, DEFAULT_NIGHT, nightFromDim, nightLayer, nightOf, nightOn, nightTurns, stepNight, switchNight } = await import("../src/lib/night.ts");
const { filmLevel, nightLines, nightNow, nightSaid, pressMode, pressNight, setRoomLight } = await import("../src/lib/nightswitch.ts");
const { DEFAULT_SETTINGS, hourLabel, loadSettings, saveSettings, SETTING_ITEMS } = await import("../src/lib/settings.ts");
const { setOwner } = await import("../src/lib/owner.ts");
type Night = import("../src/lib/night.ts").NightSettings;

const n = (patch: Partial<Night> = {}): Night => ({ ...DEFAULT_NIGHT, ...patch });
const at = (h: number, m = 0, day = 10) => new Date(2027, 0, day, h, m);
const DEVICE = "sectv:settings:device:v1";
const MINE = "sectv:settings:v1";

test("by the hour, over midnight or not; the room's light where there is a sensor, else the hours", () => {
  const night = n({ mode: "auto" });
  assert.deepEqual([21, 22, 3, 6, 7, 12].map((h) => nightOn(night, at(h), null)), [false, true, true, true, false, false]);
  assert.deepEqual([12, 13, 14, 15].map((h) => nightOn(n({ mode: "auto", from: 13, to: 15 }), at(h), null)), [false, true, true, false]);
  const room = n({ mode: "auto", follows: "room" });
  assert.equal(nightOn(room, at(23), 80), false, "a lit room at night");
  assert.equal(nightOn(room, at(12), 5), true, "a dark one by day");
  assert.deepEqual([nightOn(room, at(23), null), nightOn(room, at(12), null)], [true, false]);
  // The hours do not look at the sensor.
  assert.equal(nightOn(night, at(12), 5), false);
});

test("switched by hand against the hours, it holds until they change next, then the hours have it again", () => {
  const off = switchNight(n({ mode: "auto" }), false, at(23), null);
  assert.deepEqual([nightOn(off, at(23, 30), null), nightOn(off, at(6, 59, 11), null)], [false, false]);
  assert.equal(nightOn(off, at(22, 0, 11), null), true, "the next evening");
  const early = switchNight(n({ mode: "auto" }), true, at(20), null);
  assert.deepEqual([nightOn(early, at(21, 59), null), nightOn(early, at(23), null), nightOn(early, at(7, 0, 11), null)], [true, true, false]);
  // Back to what the hours say: nothing to hold.
  assert.equal(switchNight(off, true, at(23, 5), null).hold, null);
  // With no hours, a switch.
  assert.deepEqual([switchNight(n(), true, at(12), null).mode, switchNight(n({ mode: "on" }), false, at(12), null).mode], ["on", "off"]);
  // Held by a clock that was years ahead: not for years.
  assert.equal(nightOn(n({ mode: "auto", hold: { on: true, until: new Date(2035, 0, 1).getTime() } }), at(12), null), false);
});

test("it says when it changes by itself", () => {
  const hours = n({ mode: "auto" });
  assert.equal(nightTurns(hours, at(23), null)?.getTime(), at(7, 0, 11).getTime());
  assert.equal(nightTurns(hours, at(12), null)?.getTime(), at(22).getTime());
  // On early: it goes on through 22:00, until the morning.
  assert.equal(nightTurns(switchNight(hours, true, at(20), null), at(20), null)?.getTime(), at(7, 0, 11).getTime());
  assert.equal(nightTurns(switchNight(hours, false, at(23), null), at(23), null)?.getTime(), at(22, 0, 11).getTime());
  assert.deepEqual([nightTurns(n(), at(23), null), nightTurns(n({ mode: "on" }), at(23), null), nightTurns(n({ mode: "auto", follows: "room" }), at(23), 5)], [null, null, null]);
  assert.deepEqual([hourLabel(7, "24h"), hourLabel(0, "12h"), hourLabel(22, "12h")], ["07:00", "12 AM", "10 PM"]);
});

test("a step is 10%, from 20% to off, and OK goes between off and the night's own level", () => {
  const step = (night: Night, dir: -1 | 0 | 1) => stepNight(night, dir, at(12), null);
  assert.equal(brightness(step(n(), -1), at(12), null), 90);
  assert.equal(brightness(step(n(), 0), at(12), null), 60);
  assert.equal(brightness(step(n({ mode: "on", level: 20 }), -1), at(12), null), 20);
  assert.equal(brightness(step(n({ mode: "on", level: 90 }), 1), at(12), null), 100);
  assert.deepEqual(step(n(), 1), n(), "off already");
  // A lone step in the day, with hours: on until they change, at the new level.
  const early = step(n({ mode: "auto" }), -1);
  assert.deepEqual([early.mode, early.level, early.hold?.on], ["auto", 90, true]);
});

test("walking up to 100% turns it off and keeps the night's own level", () => {
  setOwner("u:1");
  setRoomLight(null);
  saveSettings({ ...DEFAULT_SETTINGS, night: n({ mode: "on", level: 40 }) });
  let t = at(12).getTime();
  const press = (dir: -1 | 0 | 1, film = false) => pressNight(dir, film, new Date((t += 300)));
  for (let i = 0; i < 6; i++) press(1);
  assert.deepEqual([loadSettings().night.mode, loadSettings().night.level], ["off", 40]);
  press(0);
  assert.equal(nightNow().level, 40);
  // Set and left there: that is the night's level now.
  press(1);
  t += 60_000;
  press(0);
  press(0);
  assert.equal(nightNow().level, 50);
});

test("over a film that night mode leaves alone, a darker press takes films in at the night's level", () => {
  saveSettings({ ...DEFAULT_SETTINGS, night: n({ mode: "on", level: 50, films: false }) });
  assert.deepEqual([nightNow().level, filmLevel()], [50, 100]);
  pressNight(1, true);
  assert.equal(loadSettings().night.films, false, "brighter than it is: nothing to do");
  pressNight(-1, true);
  assert.deepEqual([loadSettings().night.films, filmLevel()], [true, 50]);
});

test("the moon goes off, on, automatic and round again, and says what it was set to", () => {
  saveSettings({ ...DEFAULT_SETTINGS, night: n() });
  const say = (h: number) => nightSaid(loadSettings(), at(h));
  assert.equal(say(12), "Night mode off");
  pressMode(1);
  assert.deepEqual([loadSettings().night.mode, say(12)], ["on", "Night mode on · 60%"]);
  pressMode(1);
  assert.deepEqual([loadSettings().night.mode, say(12), say(23)], ["auto", "Night mode automatic · off until 22:00", "Night mode automatic · on until 07:00"]);
  pressMode(1);
  assert.equal(loadSettings().night.mode, "off");
  pressMode(-1);
  assert.equal(loadSettings().night.mode, "auto", "Left goes the other way");
  // The room's light has no hour to tell.
  setRoomLight(5);
  saveSettings({ ...DEFAULT_SETTINGS, night: n({ mode: "auto", follows: "room" }) });
  assert.equal(say(12), "Night mode automatic");
  setRoomLight(null);
  // What was switched by hand goes with the mode it was in.
  const held = switchNight(n({ mode: "auto" }), false, at(23), null);
  assert.equal(cycleMode(cycleMode(cycleMode(held, 1), 1), 1).hold, null);
});

test("over a film that is left alone, turning the mode on takes films in, and its two lines say what the film gets", () => {
  const left = n({ mode: "on", level: 50, films: false });
  assert.deepEqual([nightLines(left, true).map((l) => l.value), nightLines(left, false).map((l) => l.value)], [["100%", "On"], ["50%", "On"]]);
  assert.deepEqual(nightLines(left, false).map((l) => l.meter), [0.5, undefined]);
  saveSettings({ ...DEFAULT_SETTINGS, night: n({ films: false }) });
  pressMode(1);
  assert.equal(loadSettings().night.films, false, "from the header films stay as they were");
  saveSettings({ ...DEFAULT_SETTINGS, night: n({ films: false }) });
  pressMode(1, true);
  assert.equal(loadSettings().night.films, true);
});

test("in Settings the brightness is a slider: the arrows stop at its ends, OK goes round", () => {
  const level = SETTING_ITEMS.find((i) => i.id === "night.level")!;
  const set = (l: number) => ({ ...DEFAULT_SETTINGS, night: n({ level: l }) });
  assert.deepEqual([level.cycle(set(60), -1).night.level, level.cycle(set(60), 1).night.level], [50, 70]);
  assert.deepEqual([level.cycle(set(20), -1).night.level, level.cycle(set(90), 1).night.level, level.cycle(set(90), 1, true).night.level], [20, 90, 20]);
  assert.equal(level.meter!(set(60)), 0.6);
});

test("one flat layer looks the same as the tint with the dark over it, and there is none at 100%", () => {
  assert.equal(nightLayer(100, "off").opacity, 0);
  assert.deepEqual(nightLayer(60, "off"), { background: "rgb(0, 0, 0)", opacity: 0.4 });
  const shown = (level: number, warm: Night["warm"], v: number) => {
    const l = nightLayer(level, warm);
    return l.background.match(/\d+/g)!.map((c) => v * (1 - l.opacity) + Number(c) * l.opacity);
  };
  for (const [warm, tint] of [["light", 0.07], ["strong", 0.14]] as const) {
    const want = (v: number) => [255, 122, 26].map((c) => (v * (1 - tint) + c * tint) * 0.6);
    for (const v of [0, 128, 255]) shown(60, warm, v).forEach((got, i) => assert.ok(Math.abs(got - want(v)[i]) < 1, `${warm} ${v}: ${got} for ${want(v)[i]}`));
    // Black stays close to it: a film's bars never glow.
    assert.ok(Math.max(...shown(60, warm, 0)) < 24);
  }
  // Every level is darker than the one before.
  const white = [90, 80, 70, 60, 50, 40, 30, 20].map((l) => shown(l, "light", 255)[1]);
  assert.deepEqual(white, [...white].sort((a, b) => b - a));
});

test("night mode is the TV's: every profile has it, and Dim from before it carries over as it was", () => {
  data.clear();
  setOwner("u:1");
  data.set(DEVICE, JSON.stringify({ cinemaAutoDim: false, moodBackground: true }));
  assert.deepEqual(loadSettings().night, DEFAULT_NIGHT);
  assert.deepEqual(["low", "medium", "high", "auto", "off", undefined].map((d) => { const x = nightFromDim(d); return x && [x.mode, x.level, x.warm, x.films]; }), [["on", 80, "off", false], ["on", 60, "off", false], ["on", 40, "off", false], ["auto", 60, "off", false], null, null]);
  const mineKey = () => [...data.keys()].find((k) => k.includes(MINE))!;
  saveSettings(loadSettings());
  data.set(DEVICE, JSON.stringify({ cinemaAutoDim: false, moodBackground: true }));
  data.set(mineKey(), JSON.stringify({ general: { dim: "high" } }));
  assert.deepEqual([loadSettings().night.mode, loadSettings().night.level], ["on", 40]);
  // It is the TV's from that moment: another profile that saves something of its own leaves it on.
  setOwner("u:3");
  saveSettings(loadSettings());
  assert.deepEqual([loadSettings().night.mode, loadSettings().night.level, loadSettings().domotics.moodBackground], ["on", 40, true]);
  setOwner("u:1");
  // Once saved on this TV, the old setting says nothing any more, whoever is on.
  saveSettings({ ...loadSettings(), night: n({ mode: "auto", level: 30 }) });
  data.set(mineKey(), JSON.stringify({ general: { dim: "high" } }));
  assert.deepEqual([loadSettings().night.mode, loadSettings().night.level], ["auto", 30]);
  setOwner("u:2");
  assert.deepEqual([loadSettings().night.mode, loadSettings().night.level], ["auto", 30]);
});

test("a saved field that makes no sense is the default, and its two hours are never the same", () => {
  assert.deepEqual(nightOf({ mode: "never", follows: 1, level: 55, warm: 3, films: "x", from: 24, to: -1, hold: { on: "yes" } }), DEFAULT_NIGHT);
  assert.deepEqual(nightOf(null), DEFAULT_NIGHT);
  const from = SETTING_ITEMS.find((i) => i.id === "night.from")!;
  let s = { ...DEFAULT_SETTINGS, night: n({ from: 6, to: 7 }) };
  s = from.cycle(s, 1);
  assert.equal(s.night.from, 8);
  assert.equal(from.cycle(s, -1).night.from, 6);
  assert.equal(from.cycle({ ...s, night: n({ from: 23 }) }, 1).night.from, 0);
});
