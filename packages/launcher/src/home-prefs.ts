// Keeping which cards a profile's home shows with the profile (docs/nuvio-cloud.md, "Home settings"). The
// family manager writes one object on Nuvio, this TV writes another: a card is shown as the viewer chose, else as the
// manager did, else it is shown. Pure apart from the store and the client it is handed, so it is unit tested.
import { MANAGER_SETTINGS, type NuvioClient, pullSettings, pushSettings, toHome, TV_SETTINGS } from "@secretary/nuvio";
import { HIDDEN_KEY, loadHidden } from "@secretary/catalog-kit/src/lib/home/cards.ts";
import { type Choice, toChoice } from "@secretary/catalog-kit/src/lib/home/choice.ts";
import { ORDER_KEY } from "@secretary/catalog-kit/src/lib/home/order.ts";
import { MANAGED_KEY } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { APP_ORDER_KEY } from "./shelf.ts";
import { STYLES_KEY } from "./card-style.ts";
import { ROW_LOOKS_KEY } from "./row-look.ts";

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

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

/** The viewer's choices; before there were any, the cards an older Secretary took off. */
export function loadChoice(store: Store): Choice {
  const raw = read(store, CHOICE_KEY);
  return raw ? toChoice(raw) : Object.fromEntries(loadHidden(store).map((k) => [k, false]));
}

export const saveChoice = (store: Store, choice: Choice): void => store.setItem(CHOICE_KEY, JSON.stringify(choice));

/** The manager's, as last read. */
export const loadManaged = (store: Store): Choice => ({ ...toHome(read(store, MANAGED_KEY) as Record<string, unknown> | null).cards });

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
