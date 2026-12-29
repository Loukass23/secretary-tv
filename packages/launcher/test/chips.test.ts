import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { type Effects, route, type SearchResult, understand } from "@secretary/assistant";
import { setLanguage } from "@secretary/tv-kit";
import type { CatalogKind } from "../src/apps.ts";
import { type AssistantPageContext, followUpChips, tailorAssistant } from "../src/assistant-context.ts";
import type { AssistantTurn } from "../src/assistant.ts";
import { ENGLISH_IN_IT, FR, FRENCH } from "../src/french.ts";
import { recommend } from "../src/recommend.ts";

// A suggestion is sent to the assistant as it reads: in French each has to be understood, as the same request as in English.
afterEach(() => setLanguage("en"));
const french = () => {
  understand(FRENCH, ENGLISH_IN_IT);
  setLanguage("fr", FR);
};

const KINDS: readonly CatalogKind[] = ["movie", "series", "anime"];
const shown = (kind: CatalogKind): SearchResult[] => ["Sicario", "Prisoners"].map((name) => ({ type: kind, title: { id: name, name, year: "2015", rating: "7.7", description: "Une enquête." } }));

/** Every place the assistant opens on, and every answer it may have given there. */
function* places(): Generator<{ ctx: AssistantPageContext; turn?: AssistantTurn }> {
  for (const screen of ["home", "catalog-home", "detail", "folder", "timeline", "lights"] as const) {
    for (const card of screen === "home" ? [undefined, "cinema", "shows", "anime", "weather", "reminders", "home"] : [undefined]) {
      for (const kind of KINDS) {
        for (const resume of [undefined, false, true]) {
          const ctx: AssistantPageContext = { screen, card, kind, sagaTitle: "Dune", hasContinue: resume, focused: resume === undefined ? null : { kind, title: shown(kind)[0].title, resume } };
          yield { ctx };
          for (const action of ["watch", "title_info", "resume", "mylist_updated", "weather", "domotics_updated", "reminder_added"]) {
            for (const results of [undefined, shown(kind).slice(0, 1), shown(kind)]) yield { ctx, turn: { id: 1, prompt: "", reply: "", action, source: "tv", at: 1, results } };
          }
        }
      }
    }
  }
}
const chipsOf = ({ ctx, turn }: { ctx: AssistantPageContext; turn?: AssistantTurn }) => (turn ? followUpChips(turn, ctx) : [...tailorAssistant(ctx).dockChips, ...tailorAssistant(ctx).chatChips]);

/** What a chip makes the assistant do, whatever it says of it. */
async function does(prompt: string, kind: CatalogKind): Promise<string> {
  const done: unknown[] = [];
  const fx: Effects = {
    addReminder: (_, due) => done.push(["reminder", Boolean(due)]),
    openReminders: () => [],
    lights: async (cmd) => done.push(cmd),
    find: async (intent) => (done.push({ ...intent, term: Boolean(intent.term) }), shown(intent.kind ?? "movie")),
    focusedTitle: async () => ({ id: "x", kind, name: "Dune", spoilerMode: "off" }),
    continueWatching: () => shown("series"),
    myList: () => shown("movie"),
    setMyList: (saved) => (done.push(["list", saved]), { name: "Dune", saved }),
    weather: async () => ({ tempC: 18, label: "Clear", icon: "", glyph: "clear" }),
    history: [{ prompt: "", reply: "", action: "watch", results: shown(kind) }],
    now: () => new Date(2026, 11, 29, 14, 30),
  };
  const a = await route(prompt, fx);
  return JSON.stringify([a.action, a.results?.map((r) => r.title.id), done]);
}

test("every suggestion is understood in French as it is in English", async () => {
  const seen = new Map<string, string>();
  for (const place of places()) {
    const english = chipsOf(place);
    french();
    const theirs = chipsOf(place);
    setLanguage("en");
    assert.equal(theirs.length, english.length, JSON.stringify(place.ctx));
    theirs.forEach((chip, i) => seen.set(`${place.ctx.kind}|${english[i]}`, chip));
  }
  assert.ok(seen.size > 100, `only ${seen.size} suggestions tried`);
  for (const [key, chip] of seen) {
    const [kind, english] = key.split("|") as [CatalogKind, string];
    const meant = await does(english, kind);
    french();
    // English leaves the time of its two sample reminders in their text; French reads it.
    if (english.startsWith("Remind me")) assert.match(await does(chip, kind), /\["reminder",true\]/, chip);
    else assert.equal(await does(chip, kind), meant, `${english} → ${chip}`);
    setLanguage("en");
  }
});

test("no suggestion or word of the assistant's bar is left in English", () => {
  french();
  for (const place of places()) {
    const t = tailorAssistant(place.ctx, place.turn);
    assert.doesNotMatch([t.hint, t.welcome, ...t.dockChips, ...t.chatChips].join(" "), /\b(?:the|this|what|ask|show|your|or|and|lights)\b/i);
  }
});

test("Recommend me still finds its titles on a French page", async () => {
  french();
  const asked: unknown[] = [];
  const got = await recommend("series", 1, new Set(), async (intent) => (asked.push(intent), shown("series")));
  assert.equal(got.status, "ready");
  assert.deepEqual(asked, [{ kind: "series", genre: "Comedy" }]);
});
