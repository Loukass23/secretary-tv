// The cards of the profile's home on the TV, changed from the phone (docs/nuvio-cloud.md, "Home settings"). The TV keeps them
// in one object on Nuvio with more in it (looks, the order of its apps): only the cards and their order are touched here, on
// the object as it is at that moment. The TV reads it again when it is told, and at every wake.
import { type Choice, everyCard, hiddenCards, type HomeCardRow, toChoice } from "@secretary/catalog-kit/src/lib/home/choice.ts";
import type { Edit, Obj } from "./entry-store.ts";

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
