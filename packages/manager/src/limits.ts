/** Counts tries by key over a sliding window, in memory: a restart forgets them, which is fine for one server. */
export function createLimiter({ max, windowMs, now = Date.now }: { max: number; windowMs: number; now?: () => number }) {
  const seen = new Map<string, number[]>();
  return {
    /** Records a try; false when the key is over its limit. */
    take(key: string): boolean {
      const since = now() - windowMs;
      if (seen.size > 5000) for (const [k, v] of seen) if (v[v.length - 1] <= since) seen.delete(k);
      const list = (seen.get(key) ?? []).filter((t) => t > since);
      const ok = list.length < max;
      if (ok) list.push(now());
      seen.set(key, list);
      return ok;
    },
    clear: (key: string) => void seen.delete(key),
  };
}
