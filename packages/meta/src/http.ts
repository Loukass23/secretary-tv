/** Keeps answers between runs (the manager's database). Values are JSON. */
export interface Cache {
  get(key: string): { at: number; value: unknown } | undefined;
  set(key: string, value: unknown): void;
}

export function memoryCache(now: () => number = Date.now): Cache {
  const m = new Map<string, { at: number; value: string }>();
  return {
    get: (k) => (m.has(k) ? { at: m.get(k)!.at, value: JSON.parse(m.get(k)!.value) } : undefined),
    set: (k, v) => void m.set(k, { at: now(), value: JSON.stringify(v) }),
  };
}

/** `status` 0: no answer at all. The message never has the address in it: that is where the key is. */
export class MetaError extends Error {
  readonly status: number;
  constructor(who: string, status: number) {
    super(`${who} ${status || "did not answer"}`);
    this.status = status;
  }
}

const HOUR = 3600_000;
export const TTL = { list: 6 * HOUR, title: 7 * 24 * HOUR, name: 30 * 24 * HOUR };
/** TMDB allows keeping its data for six months at most. Nothing here is served past one. */
export const MAX_AGE = 30 * 24 * HOUR;

/** Answers from the cache while fresh, asks once for callers that come together, and serves the old answer when the
 *  service is down. */
export function createCached(cache: Cache, now: () => number) {
  const asking = new Map<string, Promise<unknown>>();
  return function cached<T>(key: string, ttl: number, ask: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttl) return Promise.resolve(hit.value as T);
    const running = asking.get(key);
    if (running) return running as Promise<T>;
    const p = ask()
      .then((v) => {
        cache.set(key, v);
        return v;
      })
      .catch((e: unknown) => {
        const gone = e instanceof MetaError && e.status === 404;
        if (hit && !gone && now() - hit.at < MAX_AGE) return hit.value as T;
        throw e;
      })
      .finally(() => asking.delete(key));
    asking.set(key, p);
    return p;
  };
}

/** Runs `f` over the items, a few at a time, keeping their order. */
export async function pooled<T, R>(items: readonly T[], width: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await f(items[i]);
    }
  }));
  return out;
}
