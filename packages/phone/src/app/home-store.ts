// The cards of the profile's home on the TV, changed from the phone (docs/nuvio-cloud.md, "Home settings"). The TV keeps them
// in one object on Nuvio with more in it (looks, the order of its apps): only the cards and their order are touched here, on
// the object as it is at that moment. The TV reads it again when it is told, and at every wake.
import { type Choice, everyCard, hiddenCards, type HomeCardRow, toChoice } from "@secretary/catalog-kit/src/lib/home/choice.ts";
import type { Saving } from "./collection-store.ts";
import { createStore } from "./store.ts";

type Obj = Record<string, unknown>;
type Edit = (o: Obj) => Obj;
export interface Entry {
  value: Obj | null;
  updatedAt: string | null;
}

export const orderOf = (o: Obj | null): string[] => (Array.isArray(o?.order) ? o.order.filter((k): k is string => typeof k === "string") : []);
export const choiceOf = (o: Obj | null): Choice => toChoice(o?.cards);

export const setCard = (key: string, on: boolean): Edit => (o) => ({ ...o, cards: { ...choiceOf(o), [key]: on } });
/** The whole row, as it was put; cards it does not know (another TV's) stay behind it. */
export const setOrder = (keys: readonly string[]): Edit => (o) => ({ ...o, order: [...keys, ...orderOf(o).filter((k) => !keys.includes(k))] });

export interface HomeRow extends HomeCardRow {
  on: boolean;
}
/** The cards in the order the TV shows them, those that are off in their place. */
export function homeRows(collections: readonly HomeCardRow[], entry: Obj | null, managed: Choice): HomeRow[] {
  const off = new Set(hiddenCards(choiceOf(entry), managed));
  return everyCard(collections, orderOf(entry)).map((c) => ({ ...c, on: !off.has(c.key) }));
}

export const WAIT_MS = 900;
const TRIES = 3;

export function createHomeStore({ pull, push, kept, onSaved }: {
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
    take(o: Obj | null): void {
      if (running || pending.length) return;
      base = o;
      kept.set(o);
      show();
    },
    change(edit: Edit): void {
      pending.push(edit);
      show();
      if (saving.get() !== "saving") saving.set("waiting");
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), WAIT_MS);
    },
    flush: () => (pending.length || running ? flush() : Promise.resolve()),
  };
}
