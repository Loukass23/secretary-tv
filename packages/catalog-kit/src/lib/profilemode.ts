// Whether the profile that is watching is a child's (docs/launcher.md, "Kids mode"). The family manager says so in the
// profile's settings on Nuvio (docs/nuvio-cloud.md, "Home settings"); Secretary keeps its answer for each profile and
// every screen asks here. It fails closed: a profile whose settings were never read is "unknown", and shows nothing yet.
import { readJson, writeJson } from "@secretary/tv-kit";
import type { AddonState } from "./addons.ts";
import { currentOwner, storeFor } from "./owner.ts";

/** The manager's object as last read: absent until it was, "null" when there is none. */
export const MANAGED_KEY = "nest.managedHome";
export type ProfileMode = "open" | "kids" | "unknown";

const mine = storeFor(currentOwner);

export function profileMode(): ProfileMode {
  if (!currentOwner()) return "open";
  const raw = mine.getItem(MANAGED_KEY);
  if (raw === null) return "unknown";
  try {
    return (JSON.parse(raw) as { kids?: unknown } | null)?.kids === true ? "kids" : "open";
  } catch {
    return "unknown";
  }
}

/** Only what was picked for children may show. */
export const kidsMode = (): boolean => profileMode() !== "open";

/** The one collection a child's profile gets. */
export const KIDS_COLLECTION = "sectv:kids";
/** The addon that serves it (packages/edge LISTS_ID): on a child's address it lists, finds and describes nothing else. */
const LISTS = "org.secretary.edge";
/** Whether an addon's lists, search and title pages may be used by the profile that is watching. Streams are not asked. */
export const listsAllowed = (a: Pick<AddonState, "manifest">): boolean => !kidsMode() || a.manifest?.id === LISTS;

const LOCK = "nest.kidsLock";
/** A child was the last to watch: until another profile is picked, the way out is "Who's watching?" and nothing else. */
export const kidsLocked = (): boolean => readJson<boolean>(LOCK) === true;
/** Kept in step with who is watching. */
export function keepKidsLock(): void {
  if (!currentOwner()) return;
  const mode = profileMode();
  if (mode !== "unknown" && kidsLocked() !== (mode === "kids")) writeJson(LOCK, mode === "kids");
}
