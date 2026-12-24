// The last few things searched for, kept for each profile; films and YouTube each have a list.
import { currentOwner, storeFor } from "@secretary/catalog-kit/src/lib/owner.ts";

const MAX = 7;
const mine = storeFor(currentOwner);

export function recentSearches(key: string) {
  const save = (list: string[]): string[] => {
    if (list.length) mine.setItem(key, JSON.stringify(list));
    else mine.removeItem(key);
    return list;
  };
  return {
    load(): string[] {
      try {
        const parsed = JSON.parse(mine.getItem(key) ?? "[]") as unknown;
        return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 1).slice(0, MAX) : [];
      } catch {
        return [];
      }
    },
    add(list: readonly string[], term: string): string[] {
      const t = term.trim();
      return save(t.length < 2 ? [...list] : [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, MAX));
    },
    clear: () => save([]),
  };
}
