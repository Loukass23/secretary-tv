// A make-believe speech service for the screens that listen to an Android remote (launcher/src/speech.ts): it takes a
// moment to open the microphone, as a real one, then "hears" a sentence word by word.
import { onAndroid } from "@secretary/tv-kit";

export const SENTENCE = { en: "find me a funny film for tonight", fr: "trouve-moi un film drôle pour ce soir" } as const;
export const TITLE_SAID = { en: "play the quiet harbour", fr: "mets the quiet harbour" } as const;

const OPEN_MS = 700;
const WORD_MS = 380;

/** Tells `sentence` from its first word on: `ready`, its words so far, then `done`. Returns the way to stop. */
export function speakSlowly(sentence: string, tell: (on: "ready" | "level" | "words" | "done", text: string, level: number) => void): () => void {
  const words = sentence.split(" ");
  const timers: ReturnType<typeof setTimeout>[] = [];
  const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  at(OPEN_MS, () => tell("ready", "", 0));
  words.forEach((_, i) => at(OPEN_MS + 900 + i * WORD_MS, () => tell("words", words.slice(0, i + 1).join(" "), 0)));
  const end = OPEN_MS + 900 + words.length * WORD_MS + 700;
  for (let t = OPEN_MS + 700; t < end - 600; t += 80) at(t, () => tell("level", "", 0.35 + 0.6 * Math.abs(Math.sin(t / 130))));
  at(end, () => tell("done", sentence, 0));
  return () => timers.forEach(clearTimeout);
}

/** Puts an Android shell there that hears `sentence` whenever it is asked to listen; returns the way to take it away. */
export function fakeSpeech(sentence: () => string): () => void {
  const w = window as { SecretaryAndroid?: unknown; __secretaryAndroid?: (e: object) => void };
  let stop = () => {};
  w.SecretaryAndroid = {
    info: () => JSON.stringify({ model: "Workbench", sdk: 34, lowRam: false, caps: [], speech: true, micButton: true }),
    post(raw: string) {
      const m = JSON.parse(raw) as { m: string; do?: string; id?: number };
      if (m.m !== "speech") return;
      stop();
      if (m.do !== "start") return;
      stop = speakSlowly(sentence(), (on, text, level) => w.__secretaryAndroid?.({ t: "speech", id: m.id, on, text, db: level * 12 - 2 }));
    },
  };
  // The page's side of the bridge, for a shell that came after it.
  onAndroid("none", () => {});
  return () => {
    stop();
    delete w.SecretaryAndroid;
  };
}
