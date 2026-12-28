// The one place where the phone writes a profile's list of addons: it adds a line for one's own lists, and nothing else
// (docs/phone.md, "My lists"). Nuvio replaces the whole list at each write, so what is there is read first, sent back
// with the new line, and read once more.
import { type ListRow, listCounts, type NuvioClient, pullAddons, pushAddons } from "@secretary/nuvio";

export interface Lists {
  pull(): Promise<ListRow[]>;
  /** How many the server says there are; null when it does not say. */
  count(): Promise<number | null>;
  push(rows: ListRow[]): Promise<void>;
}
export const addonsOf = (c: NuvioClient, profile: number, origin: string): Lists => ({
  pull: () => pullAddons(c, profile),
  count: async () => (await listCounts(c, profile))?.addons ?? null,
  push: (rows) => pushAddons(c, profile, rows, origin),
});

/** Adds the address, last in the list. Throws, with nothing sent, when the list cannot be trusted to be whole. */
export async function addRow(a: Lists, url: string, name: string): Promise<ListRow[]> {
  const before = await a.pull();
  const there = before.find((r) => r.url === url);
  if (there?.enabled) return before;
  // An empty or a short answer may be a hiccup: writing on it would take the profile's addons away.
  if ((await a.count()) !== before.length) throw new Error("the list of addons is not whole");
  const next = there ? before.map((r) => (r === there ? { ...r, enabled: true } : r)) : [...before, { url, name, enabled: true, sort_order: Math.max(-1, ...before.map((r) => r.sort_order)) + 1 }];
  await a.push(next);
  const after = await a.pull();
  if (!next.every((r) => after.some((x) => x.url === r.url))) {
    await a.push(next);
    throw new Error("the list of addons did not come back whole");
  }
  return after;
}
