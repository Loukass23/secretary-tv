// Talking to Secretary through an Android remote (docs/android.md, "Mic button"). The device's own speech service listens
// and tells the words as they are spoken (Speech.kt), so nothing is recorded here and no key is needed. On a Samsung TV
// the page records and transcribes for itself (voice.ts).
import { androidInfo, localeTag, maybeAndroid, onAndroid, postAndroid, tr } from "@secretary/tv-kit";

/** The service tells how loud it is several times a second: this long without a word from it, and it is gone. */
export const DEAD_MS = 12_000;

/** Why nothing was understood: the microphone is not allowed, the service was not reached, or anything else. */
export class SpeechError extends Error {
  readonly reason: "refused" | "network" | "failed";
  constructor(reason: SpeechError["reason"]) {
    super(reason);
    this.reason = reason;
  }
}

/** What the viewer reads for it. */
export const whyNot = (e: unknown): string =>
  e instanceof SpeechError && e.reason === "refused" ? tr("Microphone not allowed") : tr("Voice not available");

/** A listening under way, with what `listen()` (app.tsx) needs of a recording. */
export interface Hearing {
  /** No more to come: what was said so far is the answer. */
  stop(): void;
  cancel(): void;
  readonly cancelled: boolean;
  readonly heard: boolean;
  /** The words, or null when nothing was said or it was cancelled; rejects with a `SpeechError`. */
  done: Promise<string | null>;
}

export interface HearOptions {
  /** The microphone is open: what is said from now on is heard. */
  onReady?(): void;
  /** How loud it is, 0 to 1, and null at the end. */
  onLevel?(level: number | null): void;
  /** What was understood so far. */
  onWords?(text: string): void;
}

/** Whether this device understands speech for other apps. Never off Android. */
export const canHear = (): boolean => maybeAndroid && androidInfo()?.speech === true;

/** The service's decibels, about -2 in a quiet room to 10 for a voice at the remote. */
export const loudness = (db: number): number => Math.max(0, Math.min(1, (db + 2) / 12));

let last = 0;
let running: Hearing | null = null;

/** Listens until a pause in the speech. One at a time: a new one ends the one before. */
export function hear({ onReady, onLevel, onWords }: HearOptions = {}): Hearing {
  running?.cancel();
  const id = ++last;
  let over = false;
  let cancelled = false;
  let said = "";
  let watch: ReturnType<typeof setTimeout>;
  let finish!: (words: string | null) => void;
  let fail!: (e: SpeechError) => void;
  const done = new Promise<string | null>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const end = () => {
    over = true;
    clearTimeout(watch);
    off();
    if (running === hearing) running = null;
    onLevel?.(null);
  };
  const tell = (what: string) => postAndroid("speech", { do: what, id, lang: localeTag() });
  const alive = () => {
    clearTimeout(watch);
    watch = setTimeout(() => {
      tell("cancel");
      end();
      fail(new SpeechError("failed"));
    }, DEAD_MS);
  };
  const off = onAndroid("speech", (e) => {
    if (e.id !== id || over) return;
    const text = typeof e.text === "string" ? e.text.trim() : "";
    alive();
    if (e.on === "ready") onReady?.();
    else if (e.on === "level") onLevel?.(loudness(Number(e.db) || 0));
    else if (e.on === "words") {
      // It tells an empty guess at times, between two that were not.
      if (!text || text === said) return;
      said = text;
      onWords?.(text);
    } else if (e.on === "done" || (e.on === "error" && e.why === "silence")) {
      end();
      // Its last answer may come empty after words it was sure of.
      finish(text || said || null);
    } else if (e.on === "over") {
      cancelled = true;
      end();
      finish(null);
    } else if (e.on === "error") {
      end();
      fail(new SpeechError(e.why === "refused" || e.why === "network" ? e.why : "failed"));
    }
  });
  const hearing: Hearing = {
    stop: () => void (!over && tell("stop")),
    cancel() {
      if (over) return;
      cancelled = true;
      tell("cancel");
      end();
      finish(null);
    },
    get cancelled() {
      return cancelled;
    },
    get heard() {
      return said !== "";
    },
    done,
  };
  running = hearing;
  onLevel?.(0);
  tell("start");
  // While Android asks about the microphone nothing is told: the wait starts once it is open.
  return hearing;
}
