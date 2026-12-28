import { test } from "node:test";
import assert from "node:assert/strict";
import { AssistantUnavailable, speak, transcribe } from "../src/gemini.ts";

const clip = new Uint8Array([1, 2, 3]);
const refuse = (status: number) => (async () => new Response("{}", { status })) as typeof fetch;

test("a Gemini that refuses every model is told apart from a clip with no speech", async () => {
  await assert.rejects(() => transcribe(clip, "audio/wav", "k", refuse(402), true), AssistantUnavailable);
  await assert.rejects(() => transcribe(clip, "audio/wav", "k", (async () => { throw new Error("offline"); }) as typeof fetch, true), AssistantUnavailable);
  // Without strict it stays an empty transcript, as before.
  assert.equal(await transcribe(clip, "audio/wav", "k", refuse(402)), "");
});

test("a model that answers with nothing is no speech, not a missing assistant", async () => {
  const silent = (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [] } }] }), { status: 200 })) as typeof fetch;
  assert.equal(await transcribe(clip, "audio/wav", "k", silent, true), "");
});

test("the transcript drops dictation punctuation", async () => {
  const said = (text: string) => (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 })) as typeof fetch;
  assert.equal(await transcribe(clip, "audio/wav", "k", said("Remind me to water the plants."), true), "Remind me to water the plants");
  assert.equal(await transcribe(clip, "audio/wav", "k", said("“Play the movie Avatar!”"), true), "Play the movie Avatar");
});

test("speech drops emoji, and wraps Gemini's PCM in a WAV header", async () => {
  const sent: string[] = [];
  const f = (async (_url: string | URL | Request, init?: RequestInit) => {
    sent.push(String(init?.body));
    const inlineData = { mimeType: "audio/L16;codec=pcm;rate=24000", data: Buffer.from([1, 0, 2, 0]).toString("base64") };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData }] } }] }));
  }) as typeof fetch;
  const wav = await speak("🦅 Cinema stomp executed", "g-key", f);
  assert.ok(wav);
  assert.ok(!sent[0].includes("🦅") && sent[0].includes("Cinema stomp executed"));
  const v = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
  assert.equal(v.getUint32(24, true), 24000);
  assert.equal(v.getUint32(40, true), 4);
  assert.equal(await speak("🦅", "g-key", f), null);
});
