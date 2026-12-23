// "Who's watching?" (account.tsx): a row for each account, its profiles then Sign out, and the Add account button under
// them all. Pure, so it is unit tested.

export interface PickerAt {
  /** The account's row; the number of accounts is the button's. */
  row: number;
  col: number;
}

/** `cols`: how many tiles each row holds, in order. `button`: whether Add account is under them. */
export function pickerStep(at: PickerAt, key: string, cols: readonly number[], button = true): PickerAt {
  const row = key === "Up" ? Math.max(0, at.row - 1) : key === "Down" ? Math.min(cols.length - (button ? 0 : 1), at.row + 1) : at.row;
  const col = at.col + (key === "Left" ? -1 : key === "Right" ? 1 : 0);
  return { row, col: Math.max(0, Math.min((cols[row] ?? 1) - 1, col)) };
}

/** Accounts shown at once; more of them scroll. */
export const ROWS_SHOWN = 2;
/** The first row shown, so that the one in focus is. */
export const firstRow = (row: number, rows: number): number => Math.max(0, Math.min(row, rows - 1) - ROWS_SHOWN + 1);

/** The width of a tile, so that a row of them fits. */
export const tileWidth = (tiles: number, width: number, gap: number, max: number): number =>
  Math.min(max, Math.floor((width + gap) / Math.max(1, tiles)) - gap);
