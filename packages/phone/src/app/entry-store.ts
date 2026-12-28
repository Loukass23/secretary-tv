// One object of a profile's settings on Nuvio (docs/nuvio-cloud.md, "Home settings"), changed from the phone: the TV's home
// (home-store.ts) and one's own lists (own-lists.ts). Others write it too, so a change is never the whole object: it is made
// again on what is there at that moment.
import type { Saving } from "./collection-store.ts";
import { createStore } from "./store.ts";

export type Obj = Record<string, unknown>;
export type Edit = (o: Obj) => Obj;
export interface Entry {
  value: Obj | null;
  updatedAt: string | null;
}

export const WAIT_MS = 900;
const TRIES = 3;

/** The changes made here go out together a moment after the last one, each made to the entry as it is by then. */
export function createEntryStore({ pull, push, kept, onSaved }: {
  /** Undefined on a server without such settings; throws when it cannot be read. */
  pull(): Promise<Entry | undefined>;
  /** False when somebody wrote since `updatedAt`. */
  push(value: Obj, updatedAt: string | null): Promise<boolean>;
  /** The last reading, for a start without a network. */
  kept: { get(): Obj | null; set(o: Obj | null): void };
  onSaved(): void;
}) {
  let base: Obj | null = kept.get();
  let pending: Edit[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  /** Goes up with each change and each write: a reading that began before one is older than what is here. */
  let turn = 0;
  const shown = createStore<Obj | null>(base);
  const saving = createStore<Saving>("saved");
  const show = () => shown.set(pending.length ? pending.reduce<Obj>((o, e) => e(o), base ?? {}) : base);

  async function write(): Promise<void> {
    saving.set("saving");
    for (let i = 0; pending.length && i < TRIES; ) {
      const todo = [...pending];
      let entry: Entry | undefined;
      try {
        entry = await pull();
        if (!entry) break;
        const next = todo.reduce<Obj>((o, e) => e(o), { v: 1, ...entry.value });
        // A TV wrote in between: read again, and make the same change to that.
        if (!(await push(next, entry.updatedAt))) {
          i++;
          continue;
        }
        base = next;
        turn++;
      } catch {
        break;
      }
      pending = pending.slice(todo.length);
      kept.set(base);
      show();
      onSaved();
    }
    saving.set(pending.length ? "failed" : "saved");
  }
  const flush = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    return (running ??= write().finally(() => (running = null)));
  };
  return {
    shown,
    saving,
    /** Reads it again. What was changed meanwhile, or waits to be sent, is newer than the answer and stays. */
    async read(): Promise<void> {
      const at = turn;
      const e = await pull();
      if (!e || at !== turn || running || pending.length) return;
      base = e.value;
      kept.set(base);
      show();
    },
    change(edit: Edit): void {
      turn++;
      pending.push(edit);
      show();
      if (saving.get() !== "saving") saving.set("waiting");
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), WAIT_MS);
    },
    flush: () => (pending.length || running ? flush() : Promise.resolve()),
  };
}
