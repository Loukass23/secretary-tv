// Which cards of the home a profile sees, and in what order, by the rules the TV and the phone app share
// (docs/nuvio-cloud.md, "Home settings"). Pure: the TV keeps its answers in launcher/src/home-prefs.ts, the phone sends
// its own straight to Nuvio (packages/phone home-cards.ts).
import { HOME_CARDS } from "@secretary/nuvio";
import { KIDS_COLLECTION } from "../profilemode.ts";
import { canRemove, ELEMENTS } from "./cards.ts";
import { applyOrder } from "./order.ts";

/** On or off by card key, for the cards the viewer decided about; a collection's card (`nuvio:<id>`) too. */
export type Choice = Record<string, boolean>;

export const toChoice = (raw: unknown): Choice =>
  raw && typeof raw === "object" && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, boolean] => canRemove(e[0]) && typeof e[1] === "boolean"))
    : {};

/** The cards that are off, the viewer's choice first. */
export function hiddenCards(choice: Choice, managed: Choice): string[] {
  const off = HOME_CARDS.filter((k) => !(choice[k] ?? managed[k] ?? true));
  return [...off, ...Object.keys(choice).filter((k) => k.startsWith("nuvio:") && !choice[k])];
}

/** What a child's home may hold: the children's collection, what is in progress and My List. */
export const kidsCard = (key: string): boolean => key === "weather" || key === "cinema" || key === "shows" || key === `nuvio:${KIDS_COLLECTION}`;

export interface HomeCardRow {
  key: string;
  label: string;
}

/** The cards that stand after the collections, where the viewer moved none. */
const AFTER = ["home", "reminders", "apps"];

/**
 * Every card that can be moved or taken off, in the order the TV's row has them (launcher app.tsx `buildRow`), the
 * collections (pinned ones first) between YouTube and the lights, then in the viewer's order.
 */
export function everyCard(collections: readonly HomeCardRow[], order: readonly string[]): HomeCardRow[] {
  const own = ELEMENTS.map(({ key, label }) => ({ key: key as string, label: label as string }));
  return applyOrder([...own.filter((e) => !AFTER.includes(e.key)), ...collections, ...own.filter((e) => AFTER.includes(e.key))], order);
}
