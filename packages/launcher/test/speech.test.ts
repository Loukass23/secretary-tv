import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { setLanguage } from "@secretary/tv-kit";
import { canHear, DEAD_MS, hear, loudness, SpeechError, whyNot } from "../src/speech.ts";

type Msg = { m: string; do: string; id: number; lang: string };
const g = globalThis as { SecretaryAndroid?: unknown; __secretaryAndroid?: (e: unknown) => void };

/** The shell: what it was asked, and a way to answer as its speech service does (Speech.kt). */
function shell(info: object = { speech: true }) {
  const sent: Msg[] = [];
  g.SecretaryAndroid = { info: () => JSON.stringify(info), post: (raw: string) => void sent.push(JSON.parse(raw)) };
  return { sent, asked: () => sent.map((m) => m.do), tell: (on: string, fields: object = {}, id = sent.at(-1)!.id) => g.__secretaryAndroid!({ t: "speech", id, on, ...fields }) };
}
afterEach(() => {
  delete g.SecretaryAndroid;
  mock.timers.reset();
  setLanguage("en");
});

test("speech: only where the device says it understands it", () => {
  assert.equal(canHear(), false);
  shell({ speech: true });
  assert.equal(canHear(), true);
  shell({});
  assert.equal(canHear(), false, "a shell from before the microphone");
});

test("speech: the words come while they are said, then whole, in the language of the page", async () => {
  const s = shell();
  setLanguage("fr");
  const seen: unknown[] = [];
  const h = hear({ onReady: () => seen.push("ready"), onLevel: (v) => seen.push(v), onWords: (w) => seen.push(w) });
  assert.deepEqual(s.sent, [{ m: "speech", do: "start", id: s.sent[0].id, lang: "fr-FR" }]);
  s.tell("ready");
  s.tell("level", { db: 10 });
  s.tell("words", { text: "" });
  s.tell("words", { text: "je voudrais" });
  s.tell("words", { text: "je voudrais" });
  assert.equal(h.heard, true);
  s.tell("done", { text: "je voudrais rechercher un film " });
  assert.equal(await h.done, "je voudrais rechercher un film");
  assert.deepEqual(seen, [0, "ready", 1, "je voudrais", null]);
  assert.equal(h.cancelled, false);
});

test("speech: silence is no error, and words it was sure of are kept when its last answer is empty", async () => {
  const s = shell();
  const quiet = hear();
  s.tell("error", { why: "silence" });
  assert.equal(await quiet.done, null);
  assert.equal(quiet.cancelled, false);
  const cut = hear();
  s.tell("words", { text: "bonjour" });
  s.tell("error", { why: "silence" });
  assert.equal(await cut.done, "bonjour");
});

test("speech: what went wrong is told apart, and said", async () => {
  const s = shell();
  for (const [why, reason] of [["refused", "refused"], ["network", "network"], ["failed", "failed"], ["something new", "failed"]]) {
    const h = hear();
    s.tell("error", { why });
    await assert.rejects(h.done, (e: SpeechError) => e.reason === reason);
  }
  assert.equal(whyNot(new SpeechError("refused")), "Microphone not allowed");
  assert.equal(whyNot(new SpeechError("network")), "Voice not available");
});

test("speech: cancelled, left, or begun again, the one before ends without words and its late answers find nobody", async () => {
  const s = shell();
  const first = hear();
  const id = s.sent[0].id;
  const second = hear();
  assert.deepEqual(s.asked(), ["start", "cancel", "start"]);
  assert.equal(await first.done, null);
  assert.equal(first.cancelled, true);
  s.tell("done", { text: "too late" }, id);
  s.tell("words", { text: "pat patrouille" });
  second.stop();
  assert.deepEqual(s.asked(), ["start", "cancel", "start", "stop"]);
  s.tell("done", { text: "pat patrouille" });
  assert.equal(await second.done, "pat patrouille");
  second.cancel();
  second.stop();
  assert.equal(s.sent.length, 4, "nothing is asked of a listening that is over");
  const left = hear();
  s.tell("over");
  assert.equal(await left.done, null);
  assert.equal(left.cancelled, true);
});

test("speech: a service that goes silent is given up; while the viewer is asked about the microphone nothing runs out", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const s = shell();
  const h = hear();
  mock.timers.tick(DEAD_MS * 10);
  s.tell("ready");
  mock.timers.tick(DEAD_MS - 1);
  s.tell("level", { db: 0 });
  mock.timers.tick(DEAD_MS - 1);
  assert.deepEqual(s.asked(), ["start"]);
  mock.timers.tick(1);
  assert.deepEqual(s.asked(), ["start", "cancel"]);
  await assert.rejects(h.done, SpeechError);
});

test("speech: its decibels as the wave's height", () => {
  assert.equal(loudness(-2), 0);
  assert.equal(loudness(-40), 0);
  assert.equal(loudness(4), 0.5);
  assert.equal(loudness(20), 1);
});
