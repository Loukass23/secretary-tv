// The Android TV shell (packages/android, docs/android.md): Secretary's page runs in its WebView, and what a Samsung TV
// answers through `tizen` and `webapis` goes through this bridge instead. The only file that touches
// `SecretaryAndroid` and `__secretaryAndroid`.

/** The object the shell adds to the page (MainActivity.kt, Host). */
interface Shell {
  /** JSON, `AndroidInfo`. */
  info(): string;
  /** One JSON message, `m` naming what it is for. */
  post(message: string): void;
}

export interface AndroidInfo {
  model: string;
  /** What its owner called it ("Living room TV"); a shell from before this has none. */
  name?: string;
  sdk: number;
  /** Under 2 GB of memory, like the Chromecast HD. */
  lowRam: boolean;
  /** Secretary is the device's home: its Home button opens it (HomeService.kt). */
  home?: boolean;
  /** It is switched on as the home, but Android does not run its service: Home opens the device's own (HomeRepair.kt). */
  homeStuck?: boolean;
  /** It may read what was left halfway in other apps (WatchNext.kt). */
  watching?: boolean;
  /** It understands speech for other apps (Speech.kt). */
  speech?: boolean;
  /** The remote's microphone button is Secretary's while it is on the screen (MicButton.kt). */
  micButton?: boolean;
  /** Android's own "Match content frame rate" lets the player change the screen's rate; a shell from before this does not say. */
  matchRate?: boolean;
  /** What the device, the screen and the sound output play now, in the words of core/src/caps.ts. */
  caps: string[];
}

export interface AndroidEvent {
  t: string;
  [field: string]: unknown;
}

type Scope = { SecretaryAndroid?: Shell; __secretaryAndroid?: (e: AndroidEvent) => void };
const scope = globalThis as Scope;

/** Set by a build (launcher/vite.config.ts), so that each device's package leaves out the other's code. */
declare const __TV_TARGET__: string | undefined;

/** In the Android shell. Constant in a build; tests and the desktop workbench look for the shell itself. */
export const isAndroid = (): boolean =>
  typeof __TV_TARGET__ !== "undefined" ? __TV_TARGET__ === "android" : typeof scope.SecretaryAndroid?.post === "function";

/** False in a Samsung TV's package alone: what only Android can use is left out there, and still tried by tests and the workbench. */
export const maybeAndroid = typeof __TV_TARGET__ === "undefined" || __TV_TARGET__ === "android";

/** What the shell knows of the device; null off Android. Read anew each time: earphones or a receiver change it. */
export function androidInfo(): AndroidInfo | null {
  try {
    return isAndroid() && scope.SecretaryAndroid ? (JSON.parse(scope.SecretaryAndroid.info()) as AndroidInfo) : null;
  } catch (err) {
    console.warn("[android] no device info", err);
    return null;
  }
}

const listeners = new Map<string, Set<(e: AndroidEvent) => void>>();

/** Calls `fn` for every event of kind `t` from the shell; returns the way to stop. */
export function onAndroid(t: string, fn: (e: AndroidEvent) => void): () => void {
  scope.__secretaryAndroid = (e) => {
    for (const f of [...(listeners.get(e.t) ?? [])]) f(e);
  };
  const set = listeners.get(t) ?? new Set();
  listeners.set(t, set.add(fn));
  return () => void set.delete(fn);
}

export function postAndroid(m: string, fields: Record<string, unknown> = {}): void {
  if (!isAndroid()) return;
  scope.SecretaryAndroid?.post(JSON.stringify({ ...fields, m }));
}

let lastId = 0;
/** Asks the shell for something and waits for its answer; rejects with its reason. */
export function askAndroid<T>(m: string, fields: Record<string, unknown> = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!isAndroid()) return reject(new Error("not on Android"));
    const id = ++lastId;
    const off = onAndroid("reply", (e) => {
      if (e.id !== id) return;
      off();
      if (typeof e.error === "string") reject(new Error(e.error));
      else resolve(e.value as T);
    });
    postAndroid(m, { ...fields, id });
  });
}
