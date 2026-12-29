import { test } from "node:test";
import assert from "node:assert/strict";
import { PREVIEW_LIST, previewListView } from "../src/glass/preview-list.ts";

const { row, gap, heading } = PREVIEW_LIST;
const stride = row + gap;
const plain = Array.from({ length: 20 }, () => ({}));

test("without headings the list scrolls as it did: the line in view with one after it, never past the ends", () => {
  // Room for six lines, as in Settings.
  const area = 648;
  const fits = Math.floor((area + gap) / stride);
  for (let at = 0; at < plain.length; at++) {
    const first = Math.max(0, Math.min(plain.length - fits, at - fits + 2));
    assert.equal(previewListView(plain, at, area).offset, first * stride, `line ${at}`);
  }
});

test("a heading takes its room over its line, and shows when its line is the first in view", () => {
  const items = [{ heading: "A" }, {}, {}, { heading: "B" }, {}, {}, {}, {}, {}, {}];
  const v = previewListView(items, 0, 648);
  assert.deepEqual(v.tops.slice(0, 5), [heading, heading + stride, heading + 2 * stride, 2 * heading + 3 * stride, 2 * heading + 4 * stride]);
  assert.equal(v.offset, 0);
  for (let at = 0; at < items.length; at++) {
    const { tops, offset, from, to } = previewListView(items, at, 648);
    const next = Math.min(items.length - 1, at + 1);
    assert.ok(tops[at] >= offset && tops[next] + row <= offset + 648, `line ${at} and the one after it are in view`);
    for (let i = 0; i < items.length; i++) if (tops[i] + row > offset && tops[i] < offset + 648) assert.ok(i >= from && i < to, `line ${i} is drawn`);
  }
  assert.deepEqual(previewListView([], -1, 648), { tops: [], first: 0, offset: 0, from: 0, to: 0 });
});
