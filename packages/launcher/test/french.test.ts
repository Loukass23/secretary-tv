import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DEFAULT_SETTINGS, type DashboardSettings, LANGUAGES, languageLabel, SETTING_ITEMS, SETTING_TAB_BLURB, SETTING_TABS, voiceSettingNote } from "@secretary/catalog-kit/src/lib/settings.ts";
import { LANG_NAME } from "@secretary/catalog-kit/src/lib/language.ts";
import { ACCENTS, DISPLAY_FONTS, TEXT_SIZES, TYPE_STYLES } from "@secretary/tv-kit/src/glass/tokens.ts";
import { ELEMENTS } from "@secretary/catalog-kit/src/lib/home/cards.ts";
import { ratingLabel } from "@secretary/catalog-kit/src/lib/cinemeta.ts";
import { describeWeather } from "@secretary/assistant/src/weather.ts";
import { localeTag, setLanguage, tr } from "@secretary/tv-kit";
import { FR } from "@secretary/tv-kit/src/texts/fr.ts";
import { briefing } from "../src/assistant.ts";
import { timeLeft } from "../src/card-rows.ts";
import { lightsOnLabel } from "../src/light-count.ts";
import { allMoods } from "../src/moods.ts";
import { recLine, seedGenres, tasteChoices } from "../src/recommend.ts";
import { ROW_SHAPE_LABEL } from "../src/row-look.ts";
import { READY_GROUPS } from "../src/youtube/channel-lists.ts";
import { visibleText } from "./visible-text.ts";

// Every text of a screen that is drawn in French has its French (docs/language.md).
const PACKAGES = ["launcher", "catalog-kit", "tv-kit", "assistant", "party", "smartthings"];
const files = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(new URL(`${e.name}/`, dir)) : /\.tsx?$/.test(e.name) ? [new URL(e.name, dir)] : []));
const sources = PACKAGES.flatMap((p) => files(new URL(`../../${p}/src/`, import.meta.url)))
  .filter((f) => !f.pathname.includes("/texts/"))
  .map((f) => ({ name: f.pathname.split("/packages/")[1], code: readFileSync(f, "utf8") }));
const found = sources.flatMap(({ name, code }) => visibleText(name, code).map((t) => ({ name, ...t })));
/** What the code hands to `tr` in so many words; a use put behind a word of a table ("{} [sky]") is in `fromTables`. */
const inCode = found.filter((t) => t.spoken && !t.text.startsWith("{} ["));

/** The French of one use of a word where it has one, else the word's own. */
const use = (word: string, of: string) => (`${word} [${of}]` in FR ? `${word} [${of}]` : word);
const SKY = [...new Set(Array.from({ length: 100 }, (_, code) => describeWeather(code, true).label))].map((l) => use(l, "sky"));
/** Every genre a reason of "Recommend me" may name: those of a story's words, and those it falls back to. */
const GENRES = [...seedGenres({ description: "space detective spy heist funny magic ghost quest family" }), "Action"].map((g) => use(g, "genre"));

/** What `tr` is handed from tables: Settings draws each line's own words, YouTube its ready groups. */
function fromTables(): string[] {
  const out: string[] = [...SKY, ...GENRES, ...ELEMENTS.map((e) => e.label), ...READY_GROUPS, ...Object.values(ROW_SHAPE_LABEL), ...SETTING_TABS, ...Object.values(SETTING_TAB_BLURB), ...LANGUAGES.map(languageLabel)];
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
/** The same in both languages. */
const NAMES = new Set(["Secretary", "YouTube", "SmartThings", "Nuvio", "Simkl", "AniList", "MDBList", "OK"]);
/** Languages in their own words, and values made of a translated text and a number. */
const asIs = (s: string) => Object.values(LANG_NAME).includes(s) || Object.keys(FR).some((k) => k.includes("{") && new RegExp(`^${k.replace(USE, "").split(/\{\w+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+")}$`).test(s));
const USE = / \[[a-z]+\]$/;

afterEach(() => setLanguage("en"));

test("every text in the code has its French", () => {
  assert.ok(inCode.length > 80, `only ${inCode.length} found: has tr() changed its shape?`);
  assert.deepEqual(inCode.filter((x) => !(x.text in FR)).map((x) => `${x.name}: ${x.text}`), []);
});

test("every line, value and choice of Settings has its French", () => {
  assert.deepEqual(fromTables().filter((s) => !(s in FR) && !NAMES.has(s) && !asIs(s)), []);
});

// ---- Words that reach the viewer without `tr` ----

/** Taken for words by visible-text.ts, and none for the viewer. */
const NO_WORDS: Record<string, readonly string[] | "all"> = {
  // Names the TV has for its own modes, outputs and sockets, and a TV's name until it is given one.
  "launcher/src/home-control.ts": ["Dynamic", "Eco", "TV Speaker"],
  "launcher/src/tv-inputs.ts": ["HDMI {}"],
  "launcher/src/phone.ts": ["Samsung TV"],
  // The phone has its own words for these.
  "launcher/src/phone-links.ts": ["The code ran out or was refused.", "The service did not answer."],
  // Asked of the assistant's parser, and of YouTube's search.
  "launcher/src/recommend.ts": ["Recommend me some {}{}"],
  "launcher/src/youtube/ideas.ts": "all",
  "launcher/src/youtube/player.ts": ["autoplay; encrypted-media"],
  "launcher/src/phone-remote.ts": "all",
  // A page for whoever builds Secretary.
  "launcher/src/lab/youtube.tsx": "all",
  // Settings draws these through `tr`, line by line: `fromTables` reads them all.
  "catalog-kit/src/lib/settings.ts": "all",
  "catalog-kit/src/lib/language.ts": ["Français"],
  // Notes for the workbench, and names of typefaces.
  "tv-kit/src/glass/tokens.ts": "all",
  "tv-kit/src/glass/ring.ts": "all",
};
/**
 * Known gaps, a file with how many texts it still draws in English. A screen that gets its French leaves the list, and
 * none comes on it: a new text is written with `tr` from the start. Empty at the end of session 5 (docs/tv-improvements.md).
 */
const GAPS: Record<string, number> = {
  // Session 4: the title pages, the player and the catalog's own screens.
  "launcher/src/party.tsx": 19,
  "catalog-kit/src/app.tsx": 11,
  "catalog-kit/src/lib/animeguard.ts": 3,
  "catalog-kit/src/lib/autoplay.ts": 11,
  "catalog-kit/src/lib/cinemeta.ts": 24,
  "catalog-kit/src/lib/collectionlayout.ts": 1,
  "catalog-kit/src/lib/episodes.ts": 1,
  "catalog-kit/src/lib/failures.ts": 16,
  "catalog-kit/src/lib/nuviocollections.ts": 9,
  "catalog-kit/src/lib/party.ts": 15,
  "catalog-kit/src/lib/pausemenu.ts": 3,
  "catalog-kit/src/lib/pausepanel.ts": 4,
  "catalog-kit/src/lib/resume.ts": 7,
  "catalog-kit/src/lib/sagas.ts": 139,
  "catalog-kit/src/lib/searchsummary.ts": 4,
  "catalog-kit/src/lib/streams.ts": 4,
  "catalog-kit/src/lib/subtitles.ts": 2,
  "catalog-kit/src/lib/titlepage.ts": 44,
  "catalog-kit/src/lib/verify.ts": 3,
  "catalog-kit/src/player/android.ts": 2,
  "catalog-kit/src/player/tracks.ts": 5,
  "catalog-kit/src/ui/ControlCentre.tsx": 2,
  "catalog-kit/src/ui/Detail.tsx": 73,
  "catalog-kit/src/ui/Home.tsx": 5,
  "catalog-kit/src/ui/NuvioFolder.tsx": 9,
  "catalog-kit/src/ui/PartyOverlay.tsx": 29,
  "catalog-kit/src/ui/PauseMenu.tsx": 6,
  "catalog-kit/src/ui/PlayerMenu.tsx": 2,
  "catalog-kit/src/ui/PlayerSources.tsx": 13,
  "catalog-kit/src/ui/PlayerView.tsx": 54,
  "catalog-kit/src/ui/SagaTimeline.tsx": 26,
  "catalog-kit/src/ui/setting-preview.tsx": 5,
  "catalog-kit/src/ui/sheet.ts": 8,
  // Session 5: what the assistant says, understands and suggests.
  "launcher/src/assistant-context.ts": 83,
  "launcher/src/assistant.ts": 2,
  "launcher/src/brain.ts": 1,
  "launcher/src/conversation.tsx": 21,
  "assistant/src/followup.ts": 8,
  "assistant/src/gemini.ts": 3,
  "assistant/src/intent.ts": 6,
  "assistant/src/library-intent.ts": 8,
  "assistant/src/route.ts": 41,
  "assistant/src/routine.ts": 13,
  "assistant/src/schema.ts": 6,
  "assistant/src/search.ts": 5,
  "assistant/src/title-qa.ts": 36,
  "assistant/src/weather.ts": 2,
  "smartthings/src/home.ts": 14,
};

test("no words reach the viewer without tr, but for the known gaps", () => {
  const drawn = (n: string) => /^(?:launcher|catalog-kit|assistant)\/src\/|^tv-kit\/src\/glass\/|^(?:party\/src\/client|smartthings\/src\/home)\.ts$/.test(n);
  // A table keeps its English for the screen that draws it, and so do the packages that draw nothing: they have their French.
  const forLater = (t: (typeof found)[number]) => (t.table || /^(?:assistant|party|smartthings)\//.test(t.name)) && t.text in FR;
  const left = found.filter((t) => drawn(t.name) && !t.spoken && !NAMES.has(t.text) && !forLater(t) && NO_WORDS[t.name] !== "all" && !NO_WORDS[t.name]?.includes(t.text));
  const count = (name: string) => left.filter((t) => t.name === name).length;
  assert.deepEqual(left.filter((t) => !(t.name in GAPS)).map((t) => `${t.name}:${t.line} ${t.text}`), [], "say it with tr(), with its French in tv-kit/src/texts/fr.ts");
  const more = Object.keys(GAPS).filter((n) => count(n) > GAPS[n]);
  assert.deepEqual(more.map((n) => `${n}: ${count(n)}, was ${GAPS[n]}`), [], "a new text there without tr()");
  assert.deepEqual(Object.entries(GAPS).filter(([n, was]) => count(n) < was).map(([n]) => `"${n}": ${count(n)},`), [], "fewer gaps: lower the number in GAPS, or take the file off at 0");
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

test("the home speaks French once it is picked", () => {
  setLanguage("fr", FR);
  assert.deepEqual([timeLeft(0, 5100), timeLeft(0, 3600), timeLeft(0, 7200), timeLeft(0, 60), timeLeft(0, 1800)], ["1 h 25 min restantes", "1 h restante", "2 h restantes", "1 min restante", "30 min restantes"]);
  assert.equal(briefing(new Date(2026, 11, 28, 21), "Alex", [{ text: "Appeler" }]).greeting, "Bonsoir, Alex");
  assert.deepEqual([0, 1, 2].map((on) => lightsOnLabel({ on, total: 9 })), ["Tout est éteint", "1 allumée", "2 allumées"]);
  assert.equal(ratingLabel("8"), "★ 8,0");
  assert.equal(tr(`${describeWeather(0, true).label} [sky]`), "Ciel dégagé", "not the keyboard's Clear");
  assert.equal(new Date(2026, 11, 28).toLocaleDateString(localeTag(), { weekday: "long" }), "lundi");
  assert.deepEqual(allMoods([]).map((m) => m.label), ["Cinéma", "Musique", "Repas", "Éteint"]);
  assert.equal(recLine({ status: "loading" }, "shows").sub, "Il cherche des séries qui pourraient vous plaire");
  assert.equal(tasteChoices("movie").find((c) => c.genre === "Comedy")?.why, "Les films populaires · comédie");
});

test("in English the words are those they were", () => {
  assert.deepEqual(allMoods([]).map((m) => m.label), ["Cinema", "Music", "Dining", "Off"]);
  assert.equal(tr(`${describeWeather(0, true).label} [sky]`), "Clear");
  assert.equal(tr(ELEMENTS.find((e) => e.key === "home")!.label), "Home");
  assert.equal(tasteChoices("movie").find((c) => c.genre === "Comedy")?.why, "Popular comedy films");
  assert.equal(ratingLabel("8"), "★ 8.0");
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
