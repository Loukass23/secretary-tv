import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DEFAULT_SETTINGS, type DashboardSettings, LANGUAGES, languageLabel, SETTING_ITEMS, SETTING_TAB_BLURB, SETTING_TABS, voiceSettingNote } from "@secretary/catalog-kit/src/lib/settings.ts";
import { LANG_NAME } from "@secretary/catalog-kit/src/lib/language.ts";
import { ACCENTS, DISPLAY_FONTS, TEXT_SIZES, TYPE_STYLES } from "@secretary/tv-kit/src/glass/tokens.ts";
import { setLanguage } from "@secretary/tv-kit";
import { FR } from "@secretary/tv-kit/src/texts/fr.ts";
import { ROW_SHAPE_LABEL } from "../src/row-look.ts";
import { READY_GROUPS } from "../src/youtube/channel-lists.ts";

// Every text of a screen that is drawn in French has its French (docs/language.md).
const PACKAGES = ["launcher", "catalog-kit", "tv-kit", "assistant"];
const files = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(new URL(`${e.name}/`, dir)) : /\.tsx?$/.test(e.name) ? [new URL(e.name, dir)] : []));
const sources = PACKAGES.flatMap((p) => files(new URL(`../../${p}/src/`, import.meta.url)))
  .filter((f) => !f.pathname.includes("/texts/"))
  .map((f) => ({ name: f.pathname.split("/packages/")[1], code: readFileSync(f, "utf8") }));
const TEXT = String.raw`"((?:[^"\\]|\\.)*)"`;
const inCode = sources.flatMap(({ name, code }) => {
  const one = [...code.matchAll(new RegExp(String.raw`\btr\(\s*${TEXT}`, "g"))].map((m) => m[1]);
  const many = [...code.matchAll(new RegExp(String.raw`\btrn\([^"]*?,\s*${TEXT},\s*${TEXT}`, "g"))].flatMap((m) => [m[1], m[2]]);
  return [...one, ...many].map((raw) => ({ name, text: JSON.parse(`"${raw}"`) as string }));
});

/** What `tr` is handed from tables: Settings draws each line's own words, YouTube its ready groups. */
function fromTables(): string[] {
  const out: string[] = [...READY_GROUPS, ...Object.values(ROW_SHAPE_LABEL), ...SETTING_TABS, ...Object.values(SETTING_TAB_BLURB), ...LANGUAGES.map(languageLabel)];
  for (const t of [ACCENTS, DISPLAY_FONTS, TEXT_SIZES, TYPE_STYLES]) out.push(...Object.values(t).map((x) => x.label));
  for (const item of SETTING_ITEMS) {
    out.push(item.label, item.description);
    let s: DashboardSettings = DEFAULT_SETTINGS;
    for (let i = 0; i < 24; i++) {
      out.push(item.getValue(s), ...(item.choices?.(s).items ?? []));
      s = item.cycle(s, 1);
    }
    const note = voiceSettingNote(item.id, { listen: false, speak: false });
    if (note) out.push(note.sub, note.value);
  }
  return [...new Set(out)];
}
/** Names that are the same everywhere, and values made of a translated text and a number. */
const asIs = (s: string) => Object.values(LANG_NAME).includes(s) || Object.keys(FR).some((k) => k.includes("{") && new RegExp(`^${k.replace(USE, "").split(/\{\w+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+")}$`).test(s));
const USE = / \[[a-z]+\]$/;

afterEach(() => setLanguage("en"));

test("every text in the code has its French", () => {
  assert.ok(inCode.length > 80, `only ${inCode.length} found: has tr() changed its shape?`);
  assert.deepEqual(inCode.filter((x) => !(x.text in FR)).map((x) => `${x.name}: ${x.text}`), []);
});

test("every line, value and choice of Settings has its French", () => {
  assert.deepEqual(fromTables().filter((s) => !(s in FR) && !asIs(s)), []);
});

test("no French is left for a text that is gone", () => {
  const used = new Set([...inCode.map((x) => x.text), ...fromTables()]);
  const all = sources.map((s) => s.code).join("\n");
  assert.deepEqual(Object.keys(FR).filter((k) => !used.has(k) && !all.includes(JSON.stringify(k))), []);
});

test("both languages fill the same blanks, and none is empty", () => {
  const holes = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
  for (const [en, fr] of Object.entries(FR)) {
    assert.ok(fr.trim(), en);
    assert.deepEqual(holes(fr), holes(en), en);
    assert.doesNotMatch(fr, / [:;?!»%]|« /, `${en}: a line could break before the sign`);
  }
});

test("Settings speaks French once it is picked", () => {
  setLanguage("fr", FR);
  const line = (id: string, s = DEFAULT_SETTINGS) => SETTING_ITEMS.find((i) => i.id === id)!.getValue(s);
  assert.equal(line("playback.startAfter"), "5 secondes");
  assert.equal(line("playback.maxSizeGb"), "Aucune limite");
  assert.equal(line("playback.require"), "Aucun");
  assert.equal(line("general.language"), "Automatique (English)");
  const language = SETTING_ITEMS.find((i) => i.id === "general.language")!;
  assert.deepEqual([language.ownWords, language.choices!(DEFAULT_SETTINGS).items], [true, ["Automatique", "Français", "English"]], "found by whoever reads only one of them");
  assert.equal(line("playback.audioLangs"), "Automatique (Anglais)");
});
