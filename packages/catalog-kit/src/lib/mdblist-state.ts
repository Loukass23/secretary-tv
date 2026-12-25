// When MDBList was last read, for each profile. Apart from the tracker (lib/mdblist.ts), which only a profile with a key loads.
import { readMine, writeMine } from "./owner.ts";

export const LAST_PULL = "sectv.mdblist.lastPull";
export const LAST_LIST = "sectv.mdblist.lastList";
export const LAST_SYNC = "sectv.mdblist.lastSync";
/** MDBList's own time up to which its history was taken in; without it the whole history is read. */
export const CURSOR = "sectv.mdblist.cursor";

/** Makes the next sync look for changes without waiting (Settings › Accounts "Sync now"). */
export function mdblistPullSoon(): void {
  writeMine(LAST_PULL, 0);
  writeMine(LAST_LIST, 0);
}

/** Makes the next sync read the whole history: this TV's lists were cleared. */
export function mdblistStartOver(): void {
  writeMine(CURSOR, null);
  mdblistPullSoon();
}

export const mdblistLastSync = (): number => readMine<number>(LAST_SYNC) ?? 0;
