// Where the remote goes on the YouTube screens. Pure, so it is unit tested.

/** On the home: a tile of a row. The row is named, not counted: one can come above. */
export interface RowFocus {
  row: string;
  i: number;
  /** What it is on, when that can move along its row: new videos come in front of the others. */
  id?: string;
}
export interface RowLens {
  rows: readonly { key: string; n: number }[];
  /** Where the remote last was in each row. */
  last: Readonly<Record<string, number>>;
}

/** "up": out of the first row, to the tabs. */
export function stepRows(f: RowFocus, key: string, l: RowLens): RowFocus | "up" {
  const at = l.rows.findIndex((r) => r.key === f.row);
  const n = l.rows[at]?.n ?? 0;
  if (key === "Left") return f.i > 0 ? { ...f, i: f.i - 1 } : f;
  if (key === "Right") return f.i < n - 1 ? { ...f, i: f.i + 1 } : f;
  const into = (r: { key: string; n: number }): RowFocus => ({ row: r.key, i: Math.min(l.last[r.key] ?? 0, r.n - 1) });
  // A row with nothing yet is on its way: the remote waits for it, rather than land under it.
  if (key === "Down") return l.rows[at + 1]?.n ? into(l.rows[at + 1]) : f;
  if (key === "Up") {
    const over = l.rows.slice(0, Math.max(0, at)).filter((r) => r.n > 0).at(-1);
    return over ? into(over) : "up";
  }
  return f;
}

/** The place now of what the focus was put on; the same place once that is gone. */
export function onSame(f: RowFocus, items: readonly { id: string }[]): RowFocus {
  const at = f.id ? items.findIndex((x) => x.id === f.id) : -1;
  return { row: f.row, i: at < 0 ? f.i : at };
}

/** Keeps a focus on something that is there: a row can go, or get shorter. */
export function clampRows(f: RowFocus, l: RowLens): RowFocus {
  const r = l.rows.find((x) => x.key === f.row);
  if (r && r.n) return f.i < r.n ? f : { ...f, i: r.n - 1 };
  return { row: l.rows.find((x) => x.n)?.key ?? "", i: 0 };
}

/** On the channels: the groups over them, the subjects of the ideas under those, or a channel. */
export interface ChannelsFocus {
  area: "groups" | "subjects" | "grid";
  i: number;
}
export interface ChannelsLens {
  groups: number;
  /** 0 when they do not show. */
  subjects: number;
  channels: number;
  cols: number;
  /** The group and the subject on show: Up comes back to them. */
  group: number;
  subject: number;
}
export function stepChannels(f: ChannelsFocus, key: string, l: ChannelsLens): ChannelsFocus | "up" {
  const groups: ChannelsFocus = { area: "groups", i: l.group };
  const subjects: ChannelsFocus = l.subjects ? { area: "subjects", i: l.subject } : groups;
  if (f.area === "grid") {
    const to = stepGrid(f.i, key, l.channels, l.cols);
    return to === "up" ? subjects : { area: "grid", i: to };
  }
  const n = f.area === "groups" ? l.groups : l.subjects;
  if (key === "Left") return f.i > 0 ? { ...f, i: f.i - 1 } : f;
  if (key === "Right") return f.i < n - 1 ? { ...f, i: f.i + 1 } : f;
  if (key === "Up") return f.area === "subjects" ? groups : "up";
  if (key === "Down") return f.area === "groups" && l.subjects ? subjects : l.channels ? { area: "grid", i: 0 } : f;
  return f;
}

/** In a grid of `n` tiles; "up" out of its top. */
export function stepGrid(i: number, key: string, n: number, cols: number): number | "up" {
  if (key === "Left") return i % cols ? i - 1 : i;
  if (key === "Right") return i % cols < cols - 1 && i + 1 < n ? i + 1 : i;
  if (key === "Up") return i >= cols ? i - cols : "up";
  if (key === "Down") return i + cols < n ? i + cols : Math.floor(i / cols) < Math.floor((n - 1) / cols) ? n - 1 : i;
  return i;
}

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
