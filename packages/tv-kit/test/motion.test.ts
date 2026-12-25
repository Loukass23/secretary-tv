// Every screen's CSS keeps to the motion and type tokens (glass/tokens.ts): focus has one speed and two sizes, and text
// is on the scale. The lab's own page is left out: it compares ways of drawing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const packages = fileURLToPath(new URL("../../", import.meta.url));
const sheets = ["tv-kit/src", "launcher/src", "catalog-kit/src"].flatMap((dir) =>
  readdirSync(join(packages, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".css") && !/(^|[\\/])lab[\\/]/.test(f))
    .map((f) => join(packages, dir, f)),
);

/** The plain rules of every sheet: `@keyframes` and other at-rules are not among them. */
const rules = sheets.flatMap((file) => {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/@[\w-]+[^{;]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ file: relative(packages, file).replace(/\\/g, "/"), selector: m[1].trim().replace(/\s+/g, " "), body: m[2] }));
});
const where = (r: { file: string; selector: string }) => `${r.file}: ${r.selector}`;

test("the sheets are read", () => {
  assert.ok(sheets.length > 10);
  assert.ok(rules.some((r) => r.selector === ".sg-tile.is-focus"));
});

test("what grows in focus grows by one of the two sizes", () => {
  const off = rules.filter((r) => /\.is-(focus|picked|lifted)\b/.test(r.selector) && /scale\(/.test(r.body) && !/scale\(var\(--sg-grow(-s)?\)\)/.test(r.body));
  assert.deepEqual(off.map(where), []);
});

test("and at the one speed of focus", () => {
  // What a focused rule moves, by its own class: the element whose transition says how fast.
  const movers = new Set(
    rules
      .filter((r) => /\.is-focus\b/.test(r.selector) && /transform:\s*scale/.test(r.body))
      .flatMap((r) => r.selector.split(","))
      .map((s) => s.trim().split(" ").at(-1)!.replace(/\.is-[\w-]+/g, "")),
  );
  assert.ok(movers.has(".sg-tile") && movers.has(".sg-btn"));
  const off = rules.filter(
    (r) => r.selector.split(",").some((s) => movers.has(s.trim().split(" ").at(-1)!)) && /transition:[^;]*transform/.test(r.body) && !/transform var\(--sg-fade\)/.test(r.body),
  );
  assert.deepEqual(off.map(where), []);
});

test("every text is on the type scale, but for the pictures made of text", () => {
  const drawn = [".nest-wc-now b", ".nest-wd-now b", ".cat-folder-emoji"];
  const off = rules.filter((r) => /font-size:\s*[\d.]+px/.test(r.body) && !drawn.includes(r.selector));
  assert.deepEqual(off.map(where), []);
});
