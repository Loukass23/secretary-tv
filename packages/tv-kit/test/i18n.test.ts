import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { currentLang, localeTag, onLanguage, setLanguage, tr, trn } from "../src/i18n.ts";

const FR = { "Continue watching": "Reprendre", "{n} result": "{n} résultat", "{n} results": "{n} résultats", None: "Aucun", "None [size]": "Aucune limite", "Added {name}": "{name} ajouté" };
afterEach(() => setLanguage("en"));

test("English is the text itself, French the one that goes with it", () => {
  assert.equal(tr("Continue watching"), "Continue watching");
  setLanguage("fr", FR);
  assert.equal(tr("Continue watching"), "Reprendre");
  assert.deepEqual([currentLang(), localeTag()], ["fr", "fr-FR"]);
});

test("a text without its French stays readable", () => {
  setLanguage("fr", FR);
  assert.equal(tr("Brand new"), "Brand new");
  assert.equal(tr("Hello {name}", { name: "Lea" }), "Hello Lea");
  assert.equal(tr("Added {name}", {}), "{name} ajouté", "a blank nobody filled is seen, not lost");
});

test("one English word with two meanings has two French ones", () => {
  assert.equal(tr("None [size]"), "None");
  setLanguage("fr", FR);
  assert.deepEqual([tr("None"), tr("None [size]"), tr("None [subtitles]")], ["Aucun", "Aucune limite", "Aucun"]);
});

test("none and one and a half are one in French, many in English", () => {
  const all = () => [0, 1, 1.5, 2].map((n) => trn(n, "{n} result", "{n} results"));
  assert.deepEqual(all(), ["0 results", "1 result", "1.5 results", "2 results"]);
  setLanguage("fr", FR);
  assert.deepEqual(all(), ["0 résultat", "1 résultat", "1.5 résultat", "2 résultats"]);
});

test("a value is put in as it is, and never read as a text or a pattern", () => {
  setLanguage("fr", FR);
  assert.equal(tr("Added {name}", { name: "None $& {n}" }), "None $& {n} ajouté");
});

test("whoever listens hears a change, and not the same again", () => {
  let heard = 0;
  const off = onLanguage(() => heard++);
  setLanguage("fr", FR);
  setLanguage("fr", FR);
  setLanguage("en");
  setLanguage("en");
  off();
  setLanguage("fr", FR);
  assert.equal(heard, 2);
});
