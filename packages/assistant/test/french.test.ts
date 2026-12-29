import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { StDevice } from "@secretary/smartthings/src/api.ts";
import { HOME_EN, homeAction } from "@secretary/smartthings/src/home.ts";
import { setLanguage } from "@secretary/tv-kit/src/i18n.ts";
import { FR } from "@secretary/tv-kit/src/texts/fr.ts";
import { ENGLISH_IN_IT, FRENCH } from "../src/french.ts";
import { transcribeGroq } from "../src/groq.ts";
import { parseWatchIntent } from "../src/intent.ts";
import { dueLabel, parseDueTime, parseReminder, parseTask } from "../src/reminder.ts";
import { type Effects, route, sayWeather, sayWeatherForPrompt } from "../src/route.ts";
import { parseRoutine } from "../src/routine.ts";
import { validateStructuredIntent } from "../src/schema.ts";
import type { SearchResult } from "../src/types.ts";
import { hear, understand, vocabulary, without } from "../src/vocabulary.ts";
import type { Weather } from "../src/weather.ts";

// What eval-prompts-fr.ts does not try: the times themselves, what "ça" means, and what is sent to the services.
beforeEach(() => {
  understand(FRENCH, ENGLISH_IN_IT);
  setLanguage("fr", FR);
});
afterEach(() => setLanguage("en"));

const spaces = (s: string | undefined) => s?.replaceAll("\u00a0", " ");
/** A Tuesday, at half past two. */
const NOW = new Date(2026, 11, 29, 14, 30);
const at = (day: number, hour: number, minute = 0, month = 11) => new Date(month === 11 ? 2026 : 2027, month, day, hour, minute).getTime();

test("French times are read against the clock", () => {
  const times: [string, number][] = [
    ["dans 20 minutes", at(29, 14, 50)],
    ["dans une demi-heure", at(29, 15)],
    ["dans un quart d'heure", at(29, 14, 45)],
    ["dans trois quarts d’heure", at(29, 15, 15)],
    ["dans 1h30", at(29, 16)],
    ["dans deux heures", at(29, 16, 30)],
    ["dans 3 jours", at(1, 14, 30, 0)],
    ["20 h", at(29, 20)],
    ["à 20h15", at(29, 20, 15)],
    ["18:00", at(29, 18)],
    ["8 h", at(29, 20)],
    ["8 h 30", at(30, 8, 30)],
    ["8 heures du matin", at(30, 8)],
    ["huit heures et demie du soir", at(29, 20, 30)],
    ["9 heures moins le quart", at(30, 8, 45)],
    ["midi", at(30, 12)],
    ["minuit", at(30, 0)],
    ["ce soir", at(29, 20)],
    ["ce soir à 9 h", at(29, 21)],
    ["ce matin", at(29, 15, 30)],
    ["demain", at(30, 9)],
    ["demain à 8 h", at(30, 8)],
    ["demain après-midi", at(30, 15)],
    ["demain soir vers 8 h", at(30, 20)],
    ["après-demain matin", at(31, 9)],
    ["mercredi", at(30, 9)],
    ["samedi à 10 h", at(2, 10, 0, 0)],
    ["mardi à 18 h", at(29, 18)],
    ["mardi à 9 h", at(5, 9, 0, 0)],
    ["mardi prochain à 18 h", at(5, 18, 0, 0)],
  ];
  for (const [said, when] of times) assert.equal(new Date(parseDueTime(said, NOW) ?? 0).toString(), new Date(when).toString(), said);
  for (const none of ["", "bientôt", "à 25 h", "à 8 h 75", "le train de 8 h"]) assert.equal(parseDueTime(none, NOW), undefined, none);
  assert.equal(parseDueTime("tomorrow at 8", NOW), at(30, 8), "as a model may still say it");
});

test("a reminder typed on its own keeps its time, in either language", () => {
  assert.deepEqual(parseTask("Appeler maman demain à 8 h", NOW), { text: "Appeler maman", due: "demain à 8 h", dueAt: at(30, 8) });
  assert.deepEqual(parseTask("call mum tomorrow at 8", NOW), { text: "call mum", due: "tomorrow at 8", dueAt: at(30, 8) });
  assert.deepEqual(parseTask("Pain", NOW), { text: "Pain" });
  assert.equal(parseReminder("Rappelle-moi", NOW), null);
});

test("a saved reminder's time follows the page's language", () => {
  const saved = { due: "tomorrow at 8", dueAt: at(30, 8) };
  assert.equal(dueLabel(saved, NOW), "demain 08:00");
  assert.equal(dueLabel(saved, new Date(2026, 11, 30, 7)), "08:00", "the day itself");
  assert.equal(dueLabel({ due: "samedi", dueAt: at(2, 9, 0, 0) }, NOW), "samedi 09:00");
  assert.equal(dueLabel({ due: "x", dueAt: at(20, 9, 0, 0) }, NOW), "20 janv. 09:00");
  assert.equal(dueLabel({ due: "some day" }, NOW), "some day", "no time was made of it");
  setLanguage("en");
  assert.equal(dueLabel(saved, NOW), "tomorrow at 8", "as it was asked for");
  assert.equal(dueLabel({ due: "demain à 8 h", dueAt: at(30, 8) }, NOW), "tomorrow 08:00", "asked for in French");
});

test("bonjour is the morning's routine before noon only", () => {
  assert.equal(parseRoutine("Bonjour", new Date(2026, 11, 29, 8)), "morning");
  assert.equal(parseRoutine("Bonjour", NOW), null);
  assert.equal(parseRoutine("Routine du matin", NOW), "morning");
});

test("a prompt is matched without its accents and searched with them", () => {
  assert.deepEqual(hear("  L’Été «\u00a0dernier\u00a0» !"), { flat: "l'ete dernier", said: "L’Été dernier" });
  assert.deepEqual(without(hear("Le film Été"), /\bfilm\b/), { flat: "le   ete", said: "Le   Été" });
  assert.equal(parseWatchIntent("regarde L'Été dernier")?.term, "L'Été dernier");
});

test("the forecast is told in French, the day after tomorrow included", () => {
  const w: Weather = {
    tempC: 18, label: "Partly cloudy", icon: "", glyph: "partly", place: "Lyon",
    days: [{ date: "", minC: 9, maxC: 21, glyph: "partly" }, { date: "", minC: 5, maxC: 12, glyph: "rain" }, { date: "", minC: 1, maxC: 3, glyph: "snow" }],
  };
  assert.equal(spaces(sayWeather(w)), "Il fait 18° à Lyon, éclaircies, avec 21° au plus chaud et 9° la nuit.");
  assert.equal(spaces(sayWeatherForPrompt(w, "faut-il un parapluie demain ?")), "Prenez un parapluie demain à Lyon : pluie, 12° au plus chaud et 5° la nuit.");
  assert.equal(spaces(sayWeatherForPrompt(w, "et après-demain, il neige ?")), "Après-demain à Lyon : neige, 3° au plus chaud et 1° la nuit.");
});

const film = (id: string, name: string): SearchResult => ({ type: "movie", title: { id, name, year: "2015", rating: "7.7", description: `L'histoire de ${name}.` } });
const quiet: Effects = { addReminder: () => undefined, openReminders: () => [], lights: async () => undefined };

test("« ça » is the title whose page was opened last, else the one just shown", async () => {
  const history = [{ prompt: "un thriller", reply: "", action: "watch", results: [film("a", "Sicario")], at: 1000 }];
  const about = async (openedAt?: number) =>
    (await route("De quoi ça parle ?", { ...quiet, history, titleOpenedAt: () => openedAt, focusedTitle: async () => ({ id: "b", kind: "movie", name: "Dune", description: "Une planète.", spoilerMode: "off" }) })).reply;
  assert.equal(spaces(await about(2000)), "Dune : Une planète.");
  assert.equal(spaces(await about(500)), "Sicario : L'histoire de Sicario.");
  assert.equal(spaces(await about(undefined)), "Sicario : L'histoire de Sicario.");
});

test("the services are told the language on a French page, and nothing new on an English one", async () => {
  const asked: string[] = [];
  const f = (async (_: unknown, init?: RequestInit) => {
    asked.push(init?.body instanceof FormData ? `language=${init.body.get("language")}` : String(init?.body));
    return new Response(JSON.stringify({ text: "Bonjour.", candidates: [{ content: { parts: [{ text: '{"intent":"chat","reply":"Fort bien."}' }] } }] }));
  }) as typeof fetch;
  assert.equal(await transcribeGroq(new Uint8Array(1), "k", f), "Bonjour");
  await route("Raconte-moi une blague", { ...quiet, geminiKey: "k", fetch: f });
  assert.equal(asked[0], "language=fr");
  assert.match(asked[1], /Write `reply` in French/);
  setLanguage("en");
  await transcribeGroq(new Uint8Array(1), "k", f);
  await route("Tell me a joke", { ...quiet, geminiKey: "k", fetch: f });
  assert.equal(asked[2], "language=null");
  assert.doesNotMatch(asked[3], /French/);
});

test("a genre the model names in French is the catalogs'", () => {
  assert.equal((validateStructuredIntent('{"intent":"watch","genre":"Comédie"}') as { genre?: string }).genre, "Comedy");
  assert.equal((validateStructuredIntent('{"intent":"watch","genre":"Sci-Fi"}') as { genre?: string }).genre, "Sci-Fi");
});

test("the home's things answer in French, by the names they have in SmartThings", () => {
  const thing = (name: string, kind: StDevice["kind"], more: Partial<StDevice> = {}) => ({ id: name, name, kind, ...more }) as StDevice;
  const things = [thing("Lampe du salon", "light", { dimmable: true }), thing("Couloir", "light"), thing("Powerbot", "vacuum"), thing("Barre de son", "audio"), thing("TV", "tv", { pictureMode: "Eco", pictureModes: ["Eco", "Dynamic"] })];
  const act = (p: string) => homeAction(p, things, [{ id: "s", name: "Soirée jeux" }], undefined, vocabulary("home", HOME_EN, p));
  const said = (p: string) => spaces(act(p)?.reply);
  assert.equal(said("Éteins les lumières"), "J'éteins les lumières.");
  assert.deepEqual(act("eteins la lumiere"), act("Éteins les lumières"), "one word for the room's light and for its lights");
  assert.equal(said("Baisse les lumières à 20\u00a0%"), "Lumières à 20 %.");
  assert.equal(said("Allume la lampe de salon"), "J'allume « Lampe du salon ».");
  assert.equal(said("Mets la lampe du salon à 40 pour cent"), "« Lampe du salon » à 40 %.");
  assert.equal(said("Lance l'aspirateur"), "Powerbot part nettoyer.");
  assert.equal(said("Renvoie l'aspirateur à sa base"), "Powerbot retourne à sa base.");
  assert.equal(said("Coupe la musique"), "J'éteins « Barre de son ».");
  assert.equal(said("Mets l'image en mode dynamique"), "Image en mode Dynamic.");
  assert.equal(said("Lance la soirée jeux"), "Je lance « Soirée jeux ».");
  assert.equal(said("turn off the lights"), "J'éteins les lumières.");
  for (const other of ["Mode musique", "Quel temps fait-il ?", "Qu'est-ce qu'on regarde ce soir ?"]) assert.equal(act(other), null, other);
});
