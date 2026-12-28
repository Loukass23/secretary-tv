// What is large and may be lost: earlier versions of a profile's collections. A phone gives a page a few megabytes for its
// settings, and the sign-in is among those, so this goes to the browser's file storage instead.
import { createStore } from "./store.ts";

const BOX = "secretary-attic";
const at = (key: string) => `/attic/${encodeURIComponent(key)}`;
const box = () => ("caches" in globalThis ? caches.open(BOX) : null);

/** One value, read once at the start and written behind each change. */
export function attic<T>(key: string, first: T) {
  const value = createStore(first);
  let touched = false;
  void Promise.resolve(box())
    .then((b) => b?.match(at(key)))
    .then((r) => r?.json())
    .then((v) => v !== undefined && !touched && value.set(v as T))
    .catch(() => {});
  return {
    value,
    get: value.get,
    set(v: T): void {
      touched = true;
      value.set(v);
      void Promise.resolve(box()).then((b) => b?.put(at(key), Response.json(v))).catch(() => {});
    },
  };
}

/** Forgets what is kept for an account that leaves this phone. */
export async function clearAttic(account: string): Promise<void> {
  const b = await box();
  for (const r of (await b?.keys()) ?? []) if (decodeURIComponent(new URL(r.url).pathname).startsWith(`/attic/${account}:`)) await b!.delete(r);
}
