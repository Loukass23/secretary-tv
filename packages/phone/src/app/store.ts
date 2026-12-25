import { useEffect, useState } from "preact/hooks";

/** A value and who wants to hear of it. */
export function createStore<T>(first: T) {
  let value = first;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      for (const l of [...listeners]) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}
export type Store<T> = ReturnType<typeof createStore<T>>;

export function useStore<T>(s: Store<T>): T {
  const [, draw] = useState(0);
  useEffect(() => s.subscribe(() => draw((n) => n + 1)), [s]);
  return s.get();
}
