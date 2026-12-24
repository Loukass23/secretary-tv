// Where the remote goes on the YouTube screens. Pure, so it is unit tested.

/** On the home: the buttons over the rows ("bar"), or a tile of a row. The row is named, not counted: one can come above. */
export interface RowFocus {
  row: string;
  i: number;
}
export interface RowLens {
  /** The buttons over the rows. */
  bar: number;
  rows: readonly { key: string; n: number }[];
  /** Where the remote last was in each row. */
  last: Readonly<Record<string, number>>;
}
export const BAR = "bar";

/** "header": up and out of the screen. */
export function stepRows(f: RowFocus, key: string, l: RowLens): RowFocus | "header" {
  const at = l.rows.findIndex((r) => r.key === f.row);
  const n = f.row === BAR ? l.bar : (l.rows[at]?.n ?? 0);
  if (key === "Left") return f.i > 0 ? { ...f, i: f.i - 1 } : f;
  if (key === "Right") return f.i < n - 1 ? { ...f, i: f.i + 1 } : f;
  const into = (r: { key: string; n: number }): RowFocus => ({ row: r.key, i: Math.min(l.last[r.key] ?? 0, r.n - 1) });
  if (key === "Down") return l.rows[at + 1] ? into(l.rows[at + 1]) : f;
  if (key === "Up") return f.row === BAR ? "header" : at > 0 ? into(l.rows[at - 1]) : { row: BAR, i: 0 };
  return f;
}

/** Keeps a focus on something that is there: a row can go, or get shorter. */
export function clampRows(f: RowFocus, l: RowLens): RowFocus {
  if (f.row === BAR) return f.i < l.bar ? f : { row: BAR, i: 0 };
  const r = l.rows.find((x) => x.key === f.row);
  if (r && r.n) return f.i < r.n ? f : { ...f, i: r.n - 1 };
  return l.rows[0] ? { row: l.rows[0].key, i: 0 } : { row: BAR, i: 0 };
}

/** In a grid of `n` tiles; "up" out of its top. */
export function stepGrid(i: number, key: string, n: number, cols: number): number | "up" {
  if (key === "Left") return i % cols ? i - 1 : i;
  if (key === "Right") return i % cols < cols - 1 && i + 1 < n ? i + 1 : i;
  if (key === "Up") return i >= cols ? i - cols : "up";
  if (key === "Down") return i + cols < n ? i + cols : Math.floor(i / cols) < Math.floor((n - 1) / cols) ? n - 1 : i;
  return i;
}

/** How far a row of tiles is moved: the focused one stays in view with the one before it, never past the ends. */
export const rowOffset = (i: number, n: number, stride: number, w: number): number => Math.max(0, Math.min((i - 1) * stride, n * stride - w));

/** Over the video: nothing picked, the buttons, or the videos to go on with. */
export interface WatchFocus {
  area: "video" | "buttons" | "more";
  i: number;
}
export function stepWatch(f: WatchFocus, key: string, buttons: number, more: number): WatchFocus {
  const n = f.area === "buttons" ? buttons : more;
  if (f.area !== "video") {
    if (key === "Left") return f.i > 0 ? { ...f, i: f.i - 1 } : f;
    if (key === "Right") return f.i < n - 1 ? { ...f, i: f.i + 1 } : f;
  }
  if (key === "Down") return f.area === "video" ? { area: "buttons", i: 0 } : f.area === "buttons" && more ? { area: "more", i: 0 } : f;
  if (key === "Up") return f.area === "more" ? { area: "buttons", i: 0 } : { area: "video", i: 0 };
  return f;
}
