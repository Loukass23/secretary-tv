import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { rowsFor } from "@secretary/catalog-kit/src/lib/cinemeta.ts";
import { langName } from "@secretary/catalog-kit/src/player/tracks.ts";
import { ACCENTS, FONTS, MOTION, NIGHT, PAGE_BG, RADII } from "@secretary/tv-kit/src/glass/tokens.ts";
import { FR } from "../src/app/fr.ts";

const files = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(new URL(`${e.name}/`, dir)) : /\.tsx?$/.test(e.name) && e.name !== "fr.ts" ? [new URL(e.name, dir)] : []));
const code = files(new URL("../src/app/", import.meta.url)).map((f) => readFileSync(f, "utf8")).join("\n");
const css = readFileSync(new URL("../src/app/style.css", import.meta.url), "utf8");

test("the phone has the TV's colours, corners, movement and faces", () => {
  const root = new Map([...css.slice(css.indexOf(":root {"), css.indexOf("\n}", css.indexOf(":root {"))).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
  const same = (name: string, v: string) => root.has(name) && assert.equal(root.get(name), v, name);
  for (const [k, v] of Object.entries(NIGHT)) same(`--sg-${k}`, v);
  for (const [k, v] of Object.entries(RADII)) same(`--sg-r-${k}`, v);
  for (const [k, v] of Object.entries(MOTION)) same(`--sg-${k}`, v);
  same("--sg-font-body", FONTS.body);
  same("--sg-font-display", FONTS.display);
  assert.deepEqual([root.get("--sg-accent"), root.get("--sg-accent-ink"), root.get("--page")], [ACCENTS.ember.hex, ACCENTS.ember.ink, PAGE_BG.night]);
  assert.ok([...root.keys()].filter((k) => k.startsWith("--sg-")).length > 14);
});

const TEXT = String.raw`"((?:[^"\\]|\\.)*)"`;
/** What `tr` is handed from elsewhere: names of lists and kinds, what the TV calls its fields, and why a sign-in there failed. */
const FROM_TABLES = [...(["movie", "series", "anime"] as const).flatMap((k) => rowsFor(k).map((r) => r.title)), "Film", "Show", "Anime"];
const TOLD = ["Search films, shows and anime", "Search YouTube", "Ask Secretary", "New reminder", "Party code", "Friend code", "This TV's name", "Text", "The code ran out or was refused.", "The service did not answer."];
/** The languages the TV names on its tracks (catalog-kit player/tracks.ts). */
const SPOKEN = [...new Set(["en", "fr", "es", "de", "it", "pt", "ja", "ko", "hi", "ru", "zh", "ar", "nl", "pl", "tr"].map((c) => langName(c).name))];

test("every text has its French, and no French is left over", () => {
  const used = new Set([...FROM_TABLES, ...TOLD, ...SPOKEN]);
  for (const m of code.matchAll(new RegExp(String.raw`\btr\(\s*${TEXT}`, "g"))) used.add(JSON.parse(`"${m[1]}"`));
  for (const m of code.matchAll(new RegExp(String.raw`\btrn\((?:[^"]|\n)*?,\s*${TEXT},\s*${TEXT}`, "g"))) for (const t of [m[1], m[2]]) used.add(JSON.parse(`"${t}"`));
  assert.ok(used.size > 150, `only ${used.size} found: has tr() changed its shape?`);
  assert.deepEqual([...used].filter((t) => !(t in FR)), []);
  assert.deepEqual(Object.keys(FR).filter((t) => !used.has(t)), []);
});

test("both languages fill the same blanks, and signs stay with their word", () => {
  const holes = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
  for (const [en, fr] of Object.entries(FR)) {
    assert.ok(fr.trim(), en);
    assert.deepEqual(holes(fr), holes(en), en);
    assert.doesNotMatch(fr, / [:;?!»%]|« /, en);
  }
});
