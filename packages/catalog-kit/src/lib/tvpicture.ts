// The TV's picture mode read and set on the TV itself (docs/smartthings.md, "Picture mode"): the header's Picture button, the moods
// and the player's Colour style go through here. Samsung's
// `webapis.settings` answers for the item "picturemode" with what the TV's own menu shows ({ osdName: "Eco", value })
// and follows the remote within a second or two, where SmartThings' `samsungvd.pictureMode` never moves on the
// reference TV. Setting it takes the value of the mode's entry in the item's list. Each call is synchronous and costs
// about 16 ms on the TV, so it is read on load, when Secretary comes back to the screen and on each press, never per frame.

/** The part of Samsung's `webapis.settings` used here. */
export interface TvSettings {
  getItemValue(id: string): { osdName?: string; value?: number } | null;
  getItemDataList(id: string): { osdName?: string; value?: number }[] | null;
  setItemValue(id: string, value: string): boolean;
}

const ITEM = "picturemode";

/** `webapis.settings` when this TV has it. */
export function tvSettings(): TvSettings | null {
  const s = (globalThis as { webapis?: { settings?: Partial<TvSettings> } }).webapis?.settings;
  return s && typeof s.getItemValue === "function" && typeof s.setItemValue === "function" && typeof s.getItemDataList === "function" ? (s as TvSettings) : null;
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The picture mode the TV shows now, by its menu name; undefined without the API or when it refuses. */
export function readTvPicture(s: TvSettings | null = tvSettings()): string | undefined {
  if (!s) return undefined;
  try {
    const v = s.getItemValue(ITEM);
    return typeof v?.osdName === "string" && v.osdName ? v.osdName : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Sets the picture mode on the TV; true when the TV reads back the mode asked for. The list holds each name several
 * times, once per kind of source (the high 16 bits of the value: 65536 is the TV's own apps here), so the entry of the
 * current source's kind is the one set.
 */
export function setTvPicture(mode: string, s: TvSettings | null = tvSettings()): boolean {
  if (!s) return false;
  try {
    const now = s.getItemValue(ITEM);
    const list = s.getItemDataList(ITEM) ?? [];
    const kind = typeof now?.value === "number" ? Math.floor(now.value / 65536) : -1;
    const named = list.filter((e) => typeof e.osdName === "string" && key(e.osdName) === key(mode) && typeof e.value === "number");
    const hit = named.find((e) => Math.floor(e.value! / 65536) === kind) ?? named[0];
    if (!hit) return false;
    if (!s.setItemValue(ITEM, String(hit.value))) return false;
    return key(readTvPicture(s) ?? "") === key(mode);
  } catch {
    return false;
  }
}

/**
 * The mode the TV is in and all it offers for the current source, in its menu's words and order; null where there is nothing to choose.
 * Two calls to the TV, so it is asked when a list opens and after a change, not at each drawing of it.
 */
export function tvPictures(s: TvSettings | null = tvSettings()): { now: string; all: string[] } | null {
  if (!s) return null;
  try {
    const now = s.getItemValue(ITEM);
    if (!now?.osdName || typeof now.value !== "number") return null;
    const kind = Math.floor(now.value / 65536);
    const all = [...new Set((s.getItemDataList(ITEM) ?? []).filter((e) => typeof e.value === "number" && Math.floor(e.value / 65536) === kind).flatMap((e) => e.osdName || []))];
    return all.length > 1 && all.includes(now.osdName) ? { now: now.osdName, all } : null;
  } catch {
    return null;
  }
}
