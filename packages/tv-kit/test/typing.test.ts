import { test } from "node:test";
import assert from "node:assert/strict";
import { enterInto, offerField, onTypingField, typeInto, typingField } from "../src/typing.ts";

test("the phone types into the field that is open, the last one first", () => {
  const heard: string[] = [];
  let told = 0;
  const off = onTypingField(() => told++);
  assert.equal(typingField(), null);
  const search = offerField("Search", "du", { onText: (t) => void heard.push(`search ${t}`), onEnter: () => void heard.push("search done") });
  const id = typingField()!.id;
  assert.deepEqual(typingField(), { id, label: "Search", text: "du" });
  assert.equal(typeInto(id, "dune", 1), true);
  assert.equal(typingField()!.text, "dune");

  const code = offerField("Party code", "", { onText: (t) => void heard.push(`code ${t}`) });
  assert.equal(typeInto(id, "dunes", 2), false, "the search is behind the code");
  assert.equal(typeInto(typingField()!.id, "ABC", 3), true);
  code.close();
  assert.equal(typingField()!.id, id);
  assert.equal(enterInto(id), true);
  search.close();
  search.close();
  assert.deepEqual([typingField(), typeInto(id, "x", 9), enterInto(id)], [null, false, false]);
  assert.deepEqual(heard, ["search dune", "code ABC", "search done"]);
  assert.ok(told >= 6);
  off();
});

test("a text that arrives late is left out, and one from the TV's keys is told", () => {
  const heard: string[] = [];
  const f = offerField("Search", "", { onText: (t) => void heard.push(t) });
  const id = typingField()!.id;
  typeInto(id, "the qui", 5);
  assert.equal(typeInto(id, "the q", 4), true);
  assert.equal(typingField()!.text, "the qui");
  f.update("the quiet");
  assert.equal(typingField()!.text, "the quiet");
  assert.deepEqual(heard, ["the qui"], "the TV's own typing does not come back to it");
  f.close();
});
