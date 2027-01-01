import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS, settingItems, settingNote } from "@secretary/catalog-kit/src/lib/settings.ts";
import { exitApp } from "@secretary/tv-kit";
import { FR } from "@secretary/tv-kit/src/texts/fr.ts";
import { tizenHtml } from "../../tv-kit/src/vite.ts";
import { launchApp, listApps, openYoutube, visibleApps } from "../src/apps.ts";
import { ANDROID_SETTINGS } from "../src/config.ts";
import { HEADER_PARTY, HEADER_PICTURE, headerItems } from "../src/nest-nav.ts";

const g = globalThis as { SecretaryAndroid?: unknown; __secretaryAndroid?: (e: unknown) => void };
afterEach(() => void delete g.SecretaryAndroid);

type Msg = { m: string; id?: number; app?: string; video?: string };
function shell(answer: (m: Msg) => object, info: object = {}) {
  const sent: Msg[] = [];
  g.SecretaryAndroid = {
    info: () => JSON.stringify(info),
    post(raw: string) {
      const m = JSON.parse(raw) as Msg;
      sent.push(m);
      if (m.id) queueMicrotask(() => g.__secretaryAndroid!({ t: "reply", id: m.id, ...answer(m) }));
    },
  };
  return sent;
}

test("android: apps are listed, opened and left through the shell", async () => {
  const apps = [{ id: "com.example.tv", name: "Example Service" }];
  const sent = shell((m) => ({ value: m.m === "apps" ? apps : [] }));
  assert.deepEqual(await listApps(), apps);
  await launchApp("com.example.tv");
  await launchApp(ANDROID_SETTINGS);
  exitApp();
  assert.deepEqual(sent.map((m) => [m.m, m.app]), [["apps", undefined], ["launch", "com.example.tv"], ["settings", undefined], ["exit", undefined]]);
});

test("android: an app that cannot be opened rejects with the shell's reason, and YouTube falls back to its app", async () => {
  const sent = shell((m) => (m.m === "launch" && m.app !== "com.example.gone" ? { value: [] } : { error: "cannot be opened" }));
  await assert.rejects(launchApp("com.example.gone"), /cannot be opened/);
  await openYoutube("v=abc%2D1");
  assert.deepEqual(sent.slice(1).map((m) => [m.m, m.video]), [["youtube", "abc-1"], ["launch", undefined]]);
});

test("android: package names and any app name pass, still without the hidden ones", () => {
  const raw = [{ id: "com.example.tv", name: "Example Service" }, { id: "com.example.b", name: "B" }];
  assert.deepEqual(visibleApps(raw, { pins: [], hide: ["com.example.b"], trusted: true }).map((a) => a.id), ["com.example.tv"]);
  assert.deepEqual(visibleApps(raw, { pins: [], hide: [] }), []);
});

test("android: Settings says whose the mic button is, and has no listening by itself", () => {
  const mic = (info: object) => {
    g.SecretaryAndroid = { info: () => JSON.stringify(info), post() {} };
    return settingItems("Home screen").find((i) => i.id === "home.mic")!.getValue(DEFAULT_SETTINGS);
  };
  assert.equal(mic({ speech: true, micButton: true }), "Secretary");
  assert.equal(mic({ speech: true, micButton: false }), "The device's assistant");
  assert.equal(mic({}), "No voice on this device");
  assert.ok(!settingItems("Home screen").some((i) => i.id === "home.listenOnFocus"));
  delete g.SecretaryAndroid;
  assert.ok(!settingItems("Home screen").some((i) => i.id === "home.mic"));
  assert.ok(settingItems("Home screen").some((i) => i.id === "home.listenOnFocus"));
});

test("android: voice settings say when a key is missing, and the picture button can be left out", () => {
  shell(() => ({}));
  assert.equal(settingNote("home.spokenReplies", { voice: { listen: true, speak: true } }), null);
  assert.match(settingNote("home.spokenReplies", { voice: { listen: true, speak: false } })!.sub, /NEST_GEMINI_API_KEY/);
  assert.equal(settingNote("home.reminders", { voice: { listen: false, speak: false } }), null);
  assert.ok(headerItems(true).includes(HEADER_PICTURE));
  assert.deepEqual(headerItems(false).filter((i) => !headerItems(true, false).includes(i)), [HEADER_PICTURE]);
  assert.ok(!headerItems(false, false).includes(HEADER_PARTY));
});

test("android: the Home button says when its service is switched on but not running", () => {
  const says = (info: object) => {
    shell(() => ({ value: [] }), info);
    const item = settingItems("Home screen").find((i) => i.id === "home.button")!;
    return [item.getValue(DEFAULT_SETTINGS), item.on!(DEFAULT_SETTINGS)];
  };
  assert.deepEqual(says({ home: false }), ["The device's own home", false]);
  assert.deepEqual(says({ home: true }), ["Secretary", true]);
  assert.deepEqual(says({ home: true, homeStuck: false }), ["Secretary", true]);
  const [stuck, on] = says({ home: true, homeStuck: true });
  assert.match(String(stuck), /not running/);
  assert.equal(on, false);
  assert.ok(String(stuck) in FR);
});

test("the page is built for each device: Samsung's script and the screen's own width, or neither", () => {
  const source = readFileSync(new URL("../index.html", import.meta.url), "utf8").replace(/<script type="module"[^>]*><\/script>/, "");
  const html = (target?: "android") => {
    const hook = tizenHtml(target).transformIndexHtml as unknown as { handler(s: string): string };
    return hook.handler(source);
  };
  assert.ok(html().includes('<script src="$WEBAPIS/webapis/webapis.js"></script>'));
  assert.ok(html().includes("width=device-width"));
  assert.ok(!html("android").includes("webapis.js"));
  assert.ok(html("android").includes('content="width=1920, user-scalable=no"'));
});
