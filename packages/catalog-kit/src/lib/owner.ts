// Whose TV it is right now, "user:profile" of the signed-in Nuvio profile, and storage kept apart for each one
// (docs/nuvio-cloud.md, "Whose state"). Secretary says who it is (launcher cloud.ts) from the first import on and at
// every sign-in, sign-out and switch; the stores that hold a list in memory read theirs again through `onOwner`.
// Signed out, everything is under the plain keys, as before profiles were kept apart.

/** What storage has to do; localStorage on the TV. */
export interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** The first profile that used this TV: the plain keys an older Secretary (or a signed-out one) left are its own. */
const FIRST = "sectv.owner.first";
/** The profile whose lists an older Secretary last held (lib/cloud.ts). */
const LAST_HELD = "sectv.nuvio.owner";

const device: Store = {
  getItem(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      // Full or unavailable: it holds until the next start at most.
    }
  },
  removeItem(k) {
    try {
      localStorage.removeItem(k);
    } catch {
      // Nothing was kept.
    }
  },
};

function parse<T>(raw: string | null): T | null {
  try {
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

let now: string | null = null;
const listeners = new Set<() => void>();

export const currentOwner = (): string | null => now;

/** Whether this owner may take what was kept under the plain keys (and the repositories a build comes with). */
export const isFirstOwner = (o: string | null = now): boolean => o === null || parse<string>(device.getItem(FIRST)) === o;

export function setOwner(next: string | null): void {
  if (next && !device.getItem(FIRST)) {
    const held = parse<string>(device.getItem(LAST_HELD));
    // Another account's lists stay where they are: only a profile of this one can be the first.
    const mine = held && held.split(":")[0] === next.split(":")[0];
    device.setItem(FIRST, JSON.stringify(mine ? held : next));
  }
  if (next === now) return;
  now = next;
  for (const l of [...listeners]) l();
}

/** Calls `fn` after the owner changed; returns the unsubscribe. */
export function onOwner(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Asked now, answers later: is it still the same profile? For what comes back from the network. */
export function sameOwner(): () => boolean {
  const was = now;
  return () => now === was;
}

const keyOf = (owner: string, k: string) => `${k}@${owner}`;

/** `base` with each key kept for one profile: `who` is asked at every call, so give a fixed one to work across a switch. */
export function storeFor(who: () => string | null, base: Store = device): Store {
  return {
    getItem(k) {
      const o = who();
      if (!o) return base.getItem(k);
      const own = base.getItem(keyOf(o, k));
      if (own !== null || !isFirstOwner(o)) return own;
      const old = base.getItem(k);
      if (old === null) return null;
      base.setItem(keyOf(o, k), old);
      // Only once it is safely in its new place.
      if (base.getItem(keyOf(o, k)) === old) base.removeItem(k);
      return old;
    },
    setItem(k, v) {
      const o = who();
      base.setItem(o ? keyOf(o, k) : k, v);
    },
    removeItem(k) {
      const o = who();
      base.removeItem(o ? keyOf(o, k) : k);
      // Else the first profile would find the old one again.
      if (o && isFirstOwner(o)) base.removeItem(k);
    },
  };
}

/** Forgets everything kept for an account's profiles: it signed out of this TV. */
export function forgetUser(userId: string): void {
  try {
    const all = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k): k is string => k !== null);
    for (const k of all) {
      const raw = localStorage.getItem(k) ?? "";
      const first = (k === FIRST || k === LAST_HELD) && raw.startsWith(`"${userId}:`);
      // Some caches hold one profile's copy at a time, and name it first.
      if (first || k.slice(k.lastIndexOf("@")).startsWith(`@${userId}:`) || raw.startsWith(`{"owner":"${userId}:`)) localStorage.removeItem(k);
    }
  } catch {
    // Nothing was kept.
  }
}

const mine = storeFor(currentOwner);

/** As tv-kit's readJson and writeJson, for the profile that is watching. */
export const readMine = <T>(key: string): T | null => parse<T>(mine.getItem(key));
export const writeMine = (key: string, value: unknown): void => mine.setItem(key, JSON.stringify(value));

export interface OwnerKv {
  get<T>(key: string): T | null;
  set(key: string, value: unknown): void;
}

/** The storage of the profile watching now, for good: a sign-in renewed after a switch still lands with its owner. */
export function kvNow(): OwnerKv {
  const o = now;
  const s = storeFor(() => o);
  return { get: <T>(k: string) => parse<T>(s.getItem(k)), set: (k, v) => s.setItem(k, JSON.stringify(v)) };
}
