import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SETTINGS, settingNote } from "@secretary/catalog-kit/src/lib/settings.ts";
import { appsOnCard } from "../src/apps.ts";
import { alertsShown, listenWay, mayListen, remindersShown, speaksReply } from "../src/features.ts";

const on = DEFAULT_SETTINGS.home;

test("features: every one is on by default, as before the switches", () => {
  assert.deepEqual(on, { appsAs: "card", hiddenApps: [], reminders: true, homeAlerts: true, spokenReplies: true, listenOnFocus: true, returnHome: true, otherApps: true });
});

test("features: reminders off, the card, the bell and the greeting get none", () => {
  const items = [{ id: "1" }, { id: "2" }];
  assert.deepEqual(remindersShown(on, items), items);
  assert.deepEqual(remindersShown({ reminders: false }, items), []);
});

test("features: home notifications off, nothing is toasted or kept", () => {
  const news = [{ text: "The vacuum finished" }];
  assert.deepEqual(alertsShown(on, news), news);
  assert.deepEqual(alertsShown({ homeAlerts: false }, news), []);
});

test("features: spoken replies follow a voice question only while on and with a speech key", () => {
  assert.equal(speaksReply(on, true), true);
  assert.equal(speaksReply(on, false), false);
  assert.equal(speaksReply({ spokenReplies: false }, true), false);
  assert.equal(speaksReply(on, true, false), false);
});

test("features: listening on focus off waits for OK or mic; without a voice key, voice is off altogether", () => {
  assert.equal(mayListen(on, true), true);
  assert.equal(mayListen({ listenOnFocus: false }, true), false);
  assert.equal(mayListen({ listenOnFocus: false }, false), true);
  assert.equal(mayListen(on, true, false), false);
  assert.equal(mayListen(on, false, false), false);
});

test("features: the microphone key goes to the assistant, and on a child's profile never further than the search", () => {
  const tv = { auto: false, kids: false, hears: false, hasKey: true };
  assert.equal(listenWay(on, tv), "room");
  assert.equal(listenWay(on, { ...tv, auto: true }), "room");
  assert.equal(listenWay({ listenOnFocus: false }, { ...tv, auto: true }), null);
  assert.equal(listenWay(on, { ...tv, hasKey: false }), "keyboard");
  assert.equal(listenWay(on, { ...tv, kids: true }), null);
  // An Android remote: needs no key, and is never opened by focus alone.
  assert.equal(listenWay(on, { ...tv, hears: true, hasKey: false }), "remote");
  assert.equal(listenWay(on, { ...tv, hears: true, auto: true }), null);
  for (const hasKey of [true, false]) {
    assert.equal(listenWay(on, { auto: false, kids: true, hears: true, hasKey }), "search");
    assert.equal(listenWay(on, { auto: true, kids: true, hears: true, hasKey }), null);
  }
});

test("Settings › Home screen says why voice or spoken replies are off without a key", () => {
  assert.equal(settingNote("home.listenOnFocus", {}), null);
  assert.equal(settingNote("home.listenOnFocus", { voice: { listen: true, speak: false } }), null);
  assert.match(settingNote("home.listenOnFocus", { voice: { listen: false, speak: false } })?.sub ?? "", /NEST_GEMINI_API_KEY|NEST_GROQ_API_KEY/);
  assert.equal(settingNote("home.listenOnFocus", { voice: { listen: false, speak: false } })?.value, "Needs a key");
  assert.match(settingNote("home.spokenReplies", { voice: { listen: true, speak: false } })?.sub ?? "", /NEST_GEMINI_API_KEY/);
  assert.equal(settingNote("domotics.cinemaAutoDim", { smartThings: false })?.value, "Needs SmartThings");
  assert.equal(settingNote("domotics.cinemaAutoDim", { smartThings: true }), null);
  assert.equal(settingNote("home.reminders", { voice: { listen: false, speak: false } }), null);
});

test("apps card: hidden apps and Secretary's own places are left out, a new app shows", () => {
  const apps = [
    { id: "settings.tv", name: "Settings" },
    { id: "AAAAAAAAAA.guide", name: "User Guide" },
    { id: "111299001912", name: "YouTube" },
    { id: "BBBBBBBBBB.music", name: "Music" },
  ];
  const hidden = ["AAAAAAAAAA.guide", "111299001912"];
  assert.deepEqual(appsOnCard(apps, hidden, ["settings.tv"]).map((a) => a.name), ["Music"]);
  const later = [...apps, { id: "CCCCCCCCCC.photos", name: "Photos" }];
  assert.deepEqual(appsOnCard(later, hidden, ["settings.tv"]).map((a) => a.name), ["Music", "Photos"]);
  assert.equal(appsOnCard(apps, []).length, 4);
});
