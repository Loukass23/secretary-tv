export interface Focus {
  row: number;
  col: number;
}

export type Dir = "left" | "right" | "up" | "down";

/**
 * Moves focus across rows of different lengths. Vertical moves keep the column,
 * clamped to the new row; empty rows are skipped. Returns the same object when
 * nothing moves, so callers can skip a re-render.
 */
export function move(lengths: readonly number[], at: Focus, dir: Dir): Focus {
  const rowLen = lengths[at.row] ?? 0;
  if (dir === "left") return at.col > 0 ? { row: at.row, col: at.col - 1 } : at;
  if (dir === "right") return at.col < rowLen - 1 ? { row: at.row, col: at.col + 1 } : at;
  const step = dir === "up" ? -1 : 1;
  for (let r = at.row + step; r >= 0 && r < lengths.length; r += step) {
    if (lengths[r] > 0) return { row: r, col: Math.min(at.col, lengths[r] - 1) };
  }
  return at;
}

/**
 * The column a vertical move lands on in a row of `length`: where that row was left (`remembered`), else its second
 * tile (or first). A row not visited yet rests at its start, and that tile is on the screen there: the row never sweeps
 * sideways as focus arrives on it.
 */
export function rowColumn(remembered: number | undefined, col: number, length: number): number {
  const last = Math.max(0, length - 1);
  if (remembered != null) return Math.min(remembered, last);
  return Math.min(col, 1, last);
}

/**
 * How far a run `size` long is moved so that what spans `at` to `at + w` is in the middle of a `view`, never past
 * either end: the first and the last rest at the edges, with no empty room beside them. The one scrolling rule of every
 * row: the home's cards, an opened card's titles, the catalog's rows, YouTube's.
 */
export const centreScroll = (at: number, w: number, view: number, size: number): number =>
  Math.round(Math.max(0, Math.min(at + w / 2 - view / 2, size - view)));

/**
 * A row of `n` tiles `w` wide, `stride` apart, with tile `i` in the middle of a `view`: how far it is moved, and which
 * tiles to draw: those in view, or in the `bleed` beside it (a row that runs on to the screen's edges), and one more on
 * each side, so none comes or goes on the screen.
 */
export function rowView(i: number, n: number, stride: number, w: number, view = 1760, bleed = 0): { shift: number; from: number; to: number } {
  const shift = centreScroll(Math.max(0, i) * stride, w, view, (n - 1) * stride + w);
  return {
    shift,
    from: Math.max(0, Math.floor((shift - bleed) / stride) - 1),
    to: Math.min(n, Math.ceil((shift + view + bleed) / stride) + 1),
  };
}

/** The slice of a row worth rendering: the focused card plus a margin each side. */
export function windowOf(col: number, length: number, before = 3, after = 9): [number, number] {
  return [Math.max(0, col - before), Math.min(length, col + after)];
}
