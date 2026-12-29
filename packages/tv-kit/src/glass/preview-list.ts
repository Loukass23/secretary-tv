// Where the lines of a PreviewList are (pieces.tsx). Plain numbers, so it is tested without a DOM.

/** The list side of a `PreviewList`: its width, one line's height and the gap under it, the inner margin, the gap to the preview, the room of a heading between lines. */
export const PREVIEW_LIST = { listW: 640, row: 96, gap: 12, pad: 24, head: 64, split: 32, heading: 52 } as const;

/** Where each line is, and which are drawn: the line `at` in view with one line of room after it, never past the ends. */
export function previewListView(items: readonly { heading?: string }[], at: number, area: number) {
  const L = PREVIEW_LIST;
  const tops: number[] = [];
  let y = 0;
  for (const it of items) {
    if (it.heading) y += L.heading;
    tops.push(y);
    y += L.row + L.gap;
  }
  /** Where a line starts, its heading included. */
  const start = (i: number) => tops[i] - (items[i]?.heading ? L.heading : 0);
  const last = Math.min(items.length - 1, at + 1);
  let first = 0;
  while (first < last && tops[last] + L.row - start(first) > area) first++;
  const offset = items.length ? start(first) : 0;
  let to = first;
  while (to < items.length && start(to) < offset + area) to++;
  return { tops, first, offset, from: Math.max(0, first - 1), to: Math.min(items.length, to + 1) };
}
