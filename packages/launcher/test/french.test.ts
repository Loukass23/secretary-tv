import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DEFAULT_SETTINGS, type DashboardSettings, LANGUAGES, languageLabel, SETTING_ITEMS, SETTING_TAB_BLURB, settingNote, SETTING_TABS } from "@secretary/catalog-kit/src/lib/settings.ts";
import { LANG_NAME } from "@secretary/catalog-kit/src/lib/language.ts";
import { ACCENTS, DISPLAY_FONTS, TEXT_SIZES, TYPE_STYLES } from "@secretary/tv-kit/src/glass/tokens.ts";
import { ELEMENTS } from "@secretary/catalog-kit/src/lib/home/cards.ts";
import { ratingLabel, rowName, rowsFor } from "@secretary/catalog-kit/src/lib/cinemeta.ts";
import { episodeCode, episodeLabel, episodeName, standInName } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { ago, failureLabel, failureReason } from "@secretary/catalog-kit/src/lib/failures.ts";
import { timeLeftLabel } from "@secretary/catalog-kit/src/lib/pausemenu.ts";
import { badgeForResume, resumeLabel } from "@secretary/catalog-kit/src/lib/resume.ts";
import { computeSagaView, CURATED_SAGAS, getSagaById } from "@secretary/catalog-kit/src/lib/sagas.ts";
import { sizeLabel } from "@secretary/catalog-kit/src/lib/say.ts";
import { searchSummary } from "@secretary/catalog-kit/src/lib/searchsummary.ts";
import { delayLabel } from "@secretary/catalog-kit/src/lib/subtitles.ts";
import { aboutFacts, airLine, releasedLabel, seasonsLabel } from "@secretary/catalog-kit/src/lib/titlepage.ts";
import { trackLabel } from "@secretary/catalog-kit/src/player/tracks.ts";
import { WATCH_EN } from "@secretary/assistant/src/intent.ts";
import { describeWeather, glyphLabel, weatherGlyph } from "@secretary/assistant/src/weather.ts";
import { localeTag, setLanguage, tr } from "@secretary/tv-kit";
import { FR } from "@secretary/tv-kit/src/texts/fr.ts";
import { briefing } from "../src/assistant.ts";
import { statusForInteraction, tailorAssistant } from "../src/assistant-context.ts";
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
const SKY = [...new Set(Array.from({ length: 100 }, (_, code) => [describeWeather(code, true).label, glyphLabel(weatherGlyph(code, true))]).flat())].map((l) => use(l, "sky"));
/** What the assistant says it found: titles of a genre ("films d'action"), of a kind. */
const PICKS = [...WATCH_EN.genres.map(([, g]) => g), "films", "series", "anime"].map((w) => use(w, "picks"));
/** Every genre a reason of "Recommend me" may name: those of a story's words, and those it falls back to. */
const GENRES = [...seedGenres({ description: "space detective spy heist funny magic ghost quest family" }), "Action"].map((g) => use(g, "genre"));

/** What `tr` is handed from tables: Settings draws each line's own words, YouTube its ready groups. */
function fromTables(): string[] {
  const out: string[] = [...SKY, ...PICKS, ...GENRES, ...ELEMENTS.map((e) => e.label), ...READY_GROUPS, ...Object.values(ROW_SHAPE_LABEL), ...SETTING_TABS, ...Object.values(SETTING_TAB_BLURB), ...LANGUAGES.map(languageLabel)];
  for (const t of [ACCENTS, DISPLAY_FONTS, TEXT_SIZES, TYPE_STYLES]) out.push(...Object.values(t).map((x) => x.label));
  for (const item of SETTING_ITEMS) {
    out.push(item.label, item.description, ...(item.group ? [item.group] : []));
    let s: DashboardSettings = DEFAULT_SETTINGS;
    for (let i = 0; i < 24; i++) {
      out.push(item.getValue(s), ...(item.choices?.(s).items ?? []));
      s = item.cycle(s, 1);
    }
    const note = settingNote(item.id, { voice: { listen: false, speak: false }, smartThings: false });
    if (note) out.push(note.sub, note.value);
    // The control centre has less room for a name than Settings.
    if (`${item.label} [centre]` in FR) out.push(`${item.label} [centre]`);
  }
  return [...new Set(out)];
}
/** The same in both languages. */
const NAMES = new Set(["HDR", "Dolby Vision", "4K", "1080p", "Secretary", "YouTube", "SmartThings", "Nuvio", "Simkl", "AniList", "MDBList", "OK"]);
/** Languages in their own words, and values made of a translated text and what fills it: a number where it says `{n}`. */
const made = (key: string) => new RegExp(`^${key.replace(USE, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("\\{n\\}", "[\\d.,]+").replace(/\\\{\w+\\\}/g, ".+")}$`);
const asIs = (s: string) => /^\d\d:00$/.test(s) || Object.values(LANG_NAME).includes(s) || Object.keys(FR).some((k) => k.includes("{") && made(k).test(s));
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
  // Why Play waits or starts, and why a source is passed over, for the log.
  "catalog-kit/src/lib/autoplay.ts": ["no sources", "nothing found yet", "every provider answered", "nothing autoplay may pick", "the remembered source is here", "the remembered source's provider is still searching", "waited {} s", "waiting for a source autoplay may pick", "waiting for every provider", "a source at the best resolution is here", "waiting for a better source"],
  // Codes of a check and of the player, which failures.ts puts into words.
  "catalog-kit/src/lib/verify.ts": ["not video", "warning clip", "no answer"],
  "catalog-kit/src/player/android.ts": ["prepare timed out", "no first frame"],
  // A length reads the same in French, and an authorisation is no text.
  "catalog-kit/src/lib/cinemeta.ts": ["{} min", "Bearer {}"],
  "catalog-kit/src/lib/pausepanel.ts": ["{} min", "{} h {} min"],
  "catalog-kit/src/ui/SagaTimeline.tsx": ["{} min"],
  // Titles with the same name in French.
  "catalog-kit/src/lib/sagas.ts": ["{} min", "Dune (1984)", "Prometheus", "Better Call Saul → Breaking Bad → El Camino (2002 – 2010)", "Better Call Saul", "Breaking Bad", "House of the Dragon", "Game of Thrones", "The Boys", "Gen V", "Vinland Saga", "Fullmetal Alchemist: Brotherhood", "Akira", "Ghost in the Shell", "Cyberpunk: Edgerunners"],
  // As the providers write a size: say.ts says it.
  "catalog-kit/src/lib/streams.ts": ["{} GB", "{} MB"],
  // English's own months: French asks the locale.
  "catalog-kit/src/lib/titlepage.ts": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  // Names of sound formats, of keys and of nothing.
  "catalog-kit/src/player/tracks.ts": ["TrueHD", "Opus"],
  "catalog-kit/src/ui/sheet.ts": ["Multi"],
  "catalog-kit/src/ui/PlayerMenu.tsx": ["Back"],
  "catalog-kit/src/ui/PlayerSources.tsx": ["Back"],
  "catalog-kit/src/ui/PlayerView.tsx": ["failed recently: {}", "a provider notice", "Stop", "PlayPause"],
  "catalog-kit/src/ui/setting-preview.tsx": ["Aa 12", "· OK", "2160p DV Atmos", "4K · Dolby Vision · Atmos"],
  // Names of formats, and releases as their providers write them.
  "catalog-kit/src/lib/picture.ts": ["Dolby Vision", "Dolby Atmos"],
  // Settings draws these through `tr`, line by line: `fromTables` reads them all.
  "catalog-kit/src/lib/settings.ts": "all",
  "catalog-kit/src/lib/language.ts": ["Français"],
  // What the assistant listens for, not what it says.
  "assistant/src/french.ts": "all",
  // The catalogs' own names of genres, and Secretary's of its moods.
  "assistant/src/intent.ts": ["Romance", "Animation", "Documentary", "Family", "War", "Western"],
  "assistant/src/schema.ts": ["Romance", "Animation", "Documentary", "Family", "War", "Western"],
  "assistant/src/followup.ts": ["Family", "off", "{} [Shown: {}]"],
  "smartthings/src/home.ts": ["computer desk"],
  // Written to the model, which is told there what to answer in; its voice; and errors the app has its own words for.
  "assistant/src/gemini.ts": "all",
  "assistant/src/route.ts": [
    "music",
    "You are the Secretary Bird (Sagittarius serpentarius), an aristocratic, razor-sharp, slightly bad-tempered avian butler presiding over the user's Secretary TV. Active reminders: {}.{}",
    " Weather: {}",
    "{}\nClassify this viewer request as JSON (intent: watch, reminder, lights, weather, or chat), using any earlier conversation turns for follow-ups like \"something lighter\" or \"who's in it?\". Include a 1-sentence plain-text reply (under 140 chars, no Markdown) in `reply`.{} Request: {}",
    "Keep `term`, `reminderText` and `due` in the viewer's own words and `genre` in English. Write `reply`",
    "{} Reply in 1 witty, imperious sentence (under 140 chars, no Markdown) for a TV screen{}: {}",
    ", in French, saying \"vous\"",
  ],
  "assistant/src/search.ts": "all",
  "assistant/src/title-qa.ts": [
    "Title: {}{} [{}]", "Rating: {}/10", "Runtime: {}", "Genres: {}", "Director: {}", "Cast: {}", "Premise: {}", "Last watched: {}{}", "Up next: {}{}",
    "Spoiler rule: NEVER reveal unwatched plot twists or endings.",
    "Explain what this title is about without spoiling endings.",
    "Give a sharp verdict on whether it is worth watching using its rating and genres.",
    "Say who directed and stars in it.",
    "Catch the viewer up on where they are so far without spoiling unwatched episodes.",
    "Briefly preview what the next episode is about.",
    "You are the Secretary Bird, a witty, aristocratic TV butler. Use ONLY the catalog facts below.\n{}\nTask: {} Reply in 1 plain-text sentence (no Markdown, under 135 chars).{}",
  ],
  "launcher/src/conversation.tsx": ["BT"],
  // Notes for the workbench, and names of typefaces.
  "tv-kit/src/glass/tokens.ts": "all",
  "tv-kit/src/glass/ring.ts": "all",
};
test("no words reach the viewer without tr", () => {
  const drawn = (n: string) => /^(?:launcher|catalog-kit|assistant)\/src\/|^tv-kit\/src\/glass\/|^(?:party\/src\/client|smartthings\/src\/home)\.ts$/.test(n);
  // A table keeps its English for the screen that draws it, and so do the packages that draw nothing: they have their French.
  const forLater = (t: (typeof found)[number]) => (t.table || /^(?:assistant|party|smartthings)\//.test(t.name)) && t.text in FR;
  const left = found.filter((t) => drawn(t.name) && !t.spoken && !NAMES.has(t.text) && !forLater(t) && NO_WORDS[t.name] !== "all" && !NO_WORDS[t.name]?.includes(t.text));
  assert.deepEqual(left.map((t) => `${t.name}:${t.line} ${t.text}`), [], "say it with tr(), with its French in tv-kit/src/texts/fr.ts");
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

test("the title pages speak French once it is picked", () => {
  setLanguage("fr", FR);
  const now = Date.UTC(2026, 11, 28);
  assert.deepEqual([airLine({ released: "2024-03-12" }, now), airLine({ released: "2027-02-03" }, now), releasedLabel("2026-11-20")], ["Diffusé le 12 mars 2024", "Diffusion le 3 févr. 2027", "20 nov. 2026"]);
  assert.deepEqual([seasonsLabel([{ season: 1 }]), seasonsLabel([{ season: 1 }, { season: 2 }])], ["1 saison", "2 saisons"]);
  assert.deepEqual([resumeLabel(600, 3600), timeLeftLabel(0, 3900), timeLeftLabel(3530, 3600)], ["Vu à 17 % · 50 min restantes", "1 h 5 min restantes", "1 min restante"].map((s) => s.replace(" %", "\u00a0%")));
  assert.deepEqual(aboutFacts({ rating: "7.4", director: ["A", "B"] }), [{ label: "Note", value: "★ 7,4" }, { label: "Réalisation", value: "A, B" }]);
  assert.deepEqual(rowsFor("movie").map(rowName).slice(0, 5), ["Populaires", "Les mieux notés", "Nouveautés", "Action", "Comédie"]);
  assert.equal(rowName({ id: "addon:x:movie:top", title: "Popular" }), "Popular", "an addon's list keeps the name it came with");
  assert.equal(badgeForResume({ type: "series", episode: { id: "x", season: 1, episode: 2, name: "" } }), "Série · S01E02");
});

test("sources and the player speak French once it is picked", () => {
  setLanguage("fr", FR);
  assert.deepEqual(["12.3 GB", "820 MB"].map(sizeLabel), ["12,3 Go", "820 Mo"]);
  assert.equal(searchSummary([{ state: "searching", count: 0 }, { state: "ok", count: 12 }, { state: "error", count: 0 }]).replaceAll("\u00a0", " "), "Recherche · réponses : 2 sur 3 · 12 trouvées · 1 n'a pas répondu");
  assert.deepEqual([ago(10_000), ago(12 * 60_000), ago(3 * 3600_000)], ["à l'instant", "il y a 12 min", "il y a 3 h"]);
  assert.deepEqual([delayLabel(0), delayLabel(-1.5)], ["Aucun", "−1,5 s"]);
  assert.deepEqual(["English · AC3 5.1", "French · AAC stereo", "Track 2", "XYZ"].map((label) => trackLabel({ label })), ["Anglais · AC3 5.1", "Français · AAC stéréo", "Piste 2", "XYZ"]);
  // What the TV keeps of a failure is English, and is said when it is shown.
  assert.deepEqual(["refused (403)", "no tb key in Settings", "play failed: PLAYER_ERROR_SEEK_FAILED", "something odd"].map((raw) => failureReason(raw)), ["server refused (403)", "no tb key in Settings", "player error (seek failed)", "it would not play"]);
  assert.deepEqual(["server refused (403)", "not a video (a web page or an error)", "no tb key in Settings", "player error (seek failed)"].map(failureLabel), ["le serveur a refusé (403)", "pas une vidéo (une page web ou une erreur)", "pas de clé tb dans les Réglages", "erreur du lecteur (seek failed)"]);
});

test("what leaves the TV or stays on it is not in the viewer's language", () => {
  setLanguage("fr", FR);
  const special = { season: 0, episode: 2 };
  assert.deepEqual([episodeLabel(special), episodeCode(special), episodeLabel({ season: 1, episode: 3 })], ["Hors-série 2", "Special 2", "S1E3"]);
  assert.deepEqual([standInName(5), episodeName(standInName(5)), episodeName("Episode 5: The Fog")], ["Episode 5", "Épisode 5", "Episode 5: The Fog"]);
  assert.equal(rowsFor("anime")[0].title, "Trending");
});

test("the app's own sagas are in French, and TMDB's keep their words", () => {
  setLanguage("fr", FR);
  assert.equal(computeSagaView(getSagaById("middle-earth")!, "release", []).steps[0].name.replaceAll("\u00a0", " "), "Le Seigneur des anneaux : La Communauté de l'anneau");
  const step = { ...CURATED_SAGAS[0].steps[0], name: "Home" };
  assert.equal(computeSagaView({ ...CURATED_SAGAS[0], id: "tmdb-col-1", steps: [step] }, "release", []).steps[0].name, "Home");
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

test("the assistant speaks French once it is picked", () => {
  setLanguage("fr", FR);
  const plain = (s: string) => s.replaceAll("\u00a0", " ");
  const bar = tailorAssistant({ screen: "home", card: "weather", userName: "Alex" });
  assert.deepEqual([bar.badge, plain(bar.hint)], ["Météo", "Météo : « Faut-il un parapluie ? » ou « Météo de demain »"]);
  assert.equal(statusForInteraction({ listening: false, hearing: false, transcribing: false, asking: true, speaking: false }), "Je réfléchis…");
  assert.deepEqual(briefing(new Date(2026, 11, 28, 9), undefined, [{ text: "Appeler", due: "tomorrow at 8", dueAt: new Date(2026, 11, 29, 8).getTime() }]).lines, ["1 rappel", "Appeler · demain 08:00"]);
});
