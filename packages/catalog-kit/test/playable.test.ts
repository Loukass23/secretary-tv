import { test } from "node:test";
import assert from "node:assert/strict";
import { type Debrid, pickFile } from "@secretary/core";
import { createPlayable } from "../src/lib/playable.ts";

const HASH = "a".repeat(40);
const PACK = [
  { id: 0, name: "Show.S01/Show.S01E01.mkv", size: 100 },
  { id: 1, name: "Show.S01/Show.S01E02.mkv", size: 110 },
  { id: 2, name: "Show.S01/Show.S01E03.mkv", size: 200 },
];
const service: Debrid = {
  id: "tb",
  label: "TorBox",
  checkCached: async () => new Set(),
  resolve: async (_hash, fileIdx, hint) => {
    const file = pickFile(PACK, fileIdx, hint);
    return file ? `https://cdn.example/${file.id}` : null;
  },
};

test("an episode of a season pack plays its own file, also in a browser without URLSearchParams.size", async () => {
  // Tizen 8's Chromium (108): the property came with 113.
  const size = Object.getOwnPropertyDescriptor(URLSearchParams.prototype, "size")!;
  for (const had of [true, false]) {
    if (!had) delete (URLSearchParams.prototype as { size?: number }).size;
    try {
      const playable = createPlayable(() => [service]);
      assert.equal(await playable(`debrid:tb:${HASH}?s=1&e=1`), "https://cdn.example/0", `size known: ${had}`);
      assert.equal(await playable(`debrid:tb:${HASH}?s=1&e=2`), "https://cdn.example/1", `size known: ${had}`);
      assert.equal(await playable(`debrid:tb:${HASH}`), "https://cdn.example/2", "a film: the largest");
      assert.equal(await playable("https://cdn.example/film.mkv"), "https://cdn.example/film.mkv");
    } finally {
      if (!had) Object.defineProperty(URLSearchParams.prototype, "size", size);
    }
  }
});
