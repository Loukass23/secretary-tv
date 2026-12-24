// Which cards a profile's home shows, and keeping that with the profile (docs/nuvio-cloud.md, "Home settings"). The
// family manager writes one object on Nuvio, this TV writes another: a card is shown as the viewer chose, else as the
// manager did, else it is shown. Pure apart from the store and the client it is handed, so it is unit tested.
import { HOME_CARDS, MANAGER_SETTINGS, type NuvioClient, pullSettings, pushSettings, toHome, TV_SETTINGS } from "@secretary/nuvio";
import { KIDS_COLLECTION, MANAGED_KEY } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { ORDER_KEY } from "./card-order.ts";
import { APP_ORDER_KEY } from "./shelf.ts";
import { STYLES_KEY } from "./card-style.ts";
import { canRemove, HIDDEN_KEY, loadHidden } from "./home-cards.ts";
import { ROW_LOOKS_KEY } from "./row-look.ts";

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** On or off by card key, for the cards the viewer decided about; a collection's card (`nuvio:<id>`) too. */
export type Choice = Record<string, boolean>;

export const CHOICE_KEY = "nest.cardChoice";
/** Set while this TV has choices Nuvio has not got: a mark that changes with each choice. */
export const UNSENT_KEY = "nest.homeUnsent";

function read(store: Store, key: string): unknown {
  try {
    return JSON.parse(store.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

const toChoice = (raw: unknown): Choice =>
  raw && typeof raw === "object" && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, boolean] => canRemove(e[0]) && typeof e[1] === "boolean"))
    : {};

/** The viewer's choices; before there were any, the cards an older Secretary took off. */
export function loadChoice(store: Store): Choice {
  const raw = read(store, CHOICE_KEY);
  return raw ? toChoice(raw) : Object.fromEntries(loadHidden(store).map((k) => [k, false]));
}

export const saveChoice = (store: Store, choice: Choice): void => store.setItem(CHOICE_KEY, JSON.stringify(choice));

/** The manager's, as last read. */
export const loadManaged = (store: Store): Choice => ({ ...toHome(read(store, MANAGED_KEY) as Record<string, unknown> | null).cards });

/** The cards that are off, the viewer's choice first. */
export function hiddenCards(choice: Choice, managed: Choice): string[] {
  const off = HOME_CARDS.filter((k) => !(choice[k] ?? managed[k] ?? true));
  return [...off, ...Object.keys(choice).filter((k) => k.startsWith("nuvio:") && !choice[k])];
}

/** What a child's home may hold: the children's collection, what is in progress and My List. */
export const kidsCard = (key: string): boolean => key === "weather" || key === "cinema" || key === "shows" || key === `nuvio:${KIDS_COLLECTION}`;

/** What this TV keeps on Nuvio, and the key each part has here. */
const PARTS = { cards: CHOICE_KEY, order: ORDER_KEY, styles: STYLES_KEY, rowLooks: ROW_LOOKS_KEY, apps: APP_ORDER_KEY } as const;
type Part = keyof typeof PARTS;

function bundle(store: Store): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const p of Object.keys(PARTS) as Part[]) {
    const v = p === "cards" ? loadChoice(store) : read(store, PARTS[p]);
    if (v && Object.keys(v).length) out[p] = v;
  }
  return Object.keys(out).length ? { v: 1, ...out } : null;
}

let marks = 0;
/** The viewer changed something: it goes to Nuvio at the next `syncHome`, also after a restart. */
export const markUnsent = (store: Store): void => store.setItem(UNSENT_KEY, `${Date.now()}.${++marks}`);

/**
 * Brings the profile's home here and sends what changed on this TV. `store` is that profile's, whoever watches by the
 * time the answers come. Offline, or on a server without the settings store, the TV goes on with what it has.
 */
export async function syncHome(client: NuvioClient, profile: number, store: Store): Promise<void> {
  const [managed, kept] = await Promise.all([pullSettings(client, profile, MANAGER_SETTINGS), pullSettings(client, profile, TV_SETTINGS)]);
  // A server without the store has no children's profiles either: that is an answer too.
  store.setItem(MANAGED_KEY, JSON.stringify(managed ?? null));
  if (kept === undefined) return;
  const mark = store.getItem(UNSENT_KEY);
  const mine = bundle(store);
  // The first time, what this TV already had becomes the profile's.
  if (mark || (kept === null && mine)) {
    await pushSettings(client, profile, TV_SETTINGS, mine);
    // Something chosen meanwhile waits for the next one.
    if (store.getItem(UNSENT_KEY) === mark) store.setItem(UNSENT_KEY, "");
    return;
  }
  if (!kept) return;
  for (const p of Object.keys(PARTS) as Part[]) store.setItem(PARTS[p], JSON.stringify(kept[p] ?? (p === "order" || p === "apps" ? [] : {})));
}
