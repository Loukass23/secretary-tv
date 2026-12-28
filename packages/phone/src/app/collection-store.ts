// The profile's collections while they are being changed (docs/phone.md, "Collections"): what is shown follows the finger, and
// goes to Nuvio a moment after the last change, all in one write. Before that write the list is read again. A collection
// somebody else changed meanwhile is left as they made it, and the change here is given up and said so.
import { type Edit, find, fits, type RawList, same } from "./collections.ts";
import { createStore } from "./store.ts";

/** `moved`: changed elsewhere meanwhile. `full`: more than Nuvio's apps would read. */
export type Saving = "saved" | "waiting" | "saving" | "failed" | "moved" | "full";
export interface Version {
  at: number;
  /** What was done to it, in words. */
  what: string;
  /** The list as it was before. */
  list: RawList;
}
interface Change {
  what: string;
  /** The collection it is about; "" for the whole list. */
  id: string;
  edit: Edit;
}

export const WAIT_MS = 1200;
export const VERSIONS = 5;
/** What five versions of a large profile may take of the phone's storage, in characters. */
const VERSIONS_SIZE = 1_500_000;

export interface CollectionStoreDeps {
  /** The list on Nuvio now; null when it cannot be read. */
  pull(): Promise<RawList | null>;
  push(list: RawList): Promise<void>;
  versions: { get(): Version[]; set(v: Version[]): void };
  /** Each time the shown list changes, whoever changed it. */
  onShown(list: RawList): void;
  /** After each write. */
  onSaved(): void;
  now?: () => number;
}

export function createCollectionStore({ pull, push, versions, onShown, onSaved, now = Date.now }: CollectionStoreDeps) {
  /** The list as Nuvio last had it. */
  let base: RawList | null = null;
  let pending: Change[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  const shown = createStore<RawList | null>(null);
  const saving = createStore<Saving>("saved");

  const show = () => {
    const next = base && pending.reduce<RawList>((l, c) => c.edit(l), base);
    if (next === shown.get()) return;
    shown.set(next);
    if (next) onShown(next);
  };
  const giveUp = (n: number, why: Saving) => {
    pending = pending.slice(n);
    show();
    saving.set(why);
  };
  const remember = (what: string, list: RawList) => {
    const all = [{ at: now(), what, list }, ...versions.get()].slice(0, VERSIONS);
    while (all.length > 1 && JSON.stringify(all).length > VERSIONS_SIZE) all.pop();
    versions.set(all);
  };

  async function write(): Promise<void> {
    while (pending.length) {
      const todo = [...pending];
      saving.set("saving");
      let got: RawList | null;
      try {
        got = await pull();
      } catch {
        got = null;
      }
      if (!got) return saving.set("failed");
      const before = base;
      const moved = todo.some((c) => (c.id ? !same(find(got, c.id), before && find(before, c.id)) : !same(got, before)));
      base = got;
      if (moved) return giveUp(todo.length, "moved");
      const next = todo.reduce<RawList>((l, c) => c.edit(l), got);
      if (!fits(next)) return giveUp(todo.length, "full");
      if (!same(next, got)) {
        try {
          await push(next);
        } catch {
          show();
          return saving.set("failed");
        }
        remember([...new Set(todo.map((c) => c.what))].join(" · "), got);
        base = next;
        onSaved();
      }
      // What came in the meantime goes next.
      pending = pending.slice(todo.length);
      show();
    }
    saving.set("saved");
  }

  const flush = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    return (running ??= write().finally(() => (running = null)));
  };

  return {
    shown,
    saving,
    /** The list as it was just read from Nuvio. Changes that wait stay on top of it. */
    take(list: RawList): void {
      if (running || pending.length) return;
      base = list;
      show();
    },
    /** False while the list was never read: there is nothing to change yet. */
    change(what: string, id: string, edit: Edit): boolean {
      if (!base) return false;
      pending.push({ what, id, edit });
      show();
      if (saving.get() !== "saving") saving.set("waiting");
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), WAIT_MS);
      return true;
    },
    /** Writes at once what waits. Also the way to try again. */
    flush: () => (pending.length || running ? flush() : Promise.resolve()),
    /** Gives up what could not be written. */
    drop: () => giveUp(pending.length, "saved"),
    versions: () => versions.get(),
    /** Puts the whole list back as it was before a change; what it is now is kept in its turn. */
    putBack(v: Version, what: string): boolean {
      return this.change(what, "", () => v.list);
    },
  };
}
export type CollectionStore = ReturnType<typeof createCollectionStore>;
