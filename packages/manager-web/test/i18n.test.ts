import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { type Key, TEXTS, translator } from "../src/i18n.ts";

const keys = Object.keys(TEXTS.en) as Key[];
const holes = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

test("both languages have every text, with the same blanks to fill", () => {
  assert.deepEqual(Object.keys(TEXTS.fr).sort(), [...keys].sort());
  for (const k of keys) {
    assert.ok(TEXTS.fr[k].trim() && TEXTS.en[k].trim(), k);
    assert.deepEqual(holes(TEXTS.fr[k]), holes(TEXTS.en[k]), k);
  }
});

test("every error and activity the server can send has words", () => {
  const dir = new URL("../../manager/src/", import.meta.url);
  const source = readdirSync(dir).map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
  // `other-account` never leaves the server as an error: it becomes the sign-in's state (`pending-other-account`).
  const errors = [...source.matchAll(/new Refused\(\d+, "([\w-]+)"\)/g)].map((m) => m[1]).filter((e) => e !== "other-account");
  const events = [...source.matchAll(/\blog\((?:"[^"]*"|[^",]+(?:\("me"\)\.name)?), "([\w-]+)"/g)].map((m) => m[1]);
  assert.ok(errors.length > 15, String(errors.length));
  for (const e of ["linked", "joined", "backup-failed", "removed-member"]) assert.ok(events.includes(e), `${e} not found in the source`);
  for (const e of errors) assert.ok(`error-${e}` in TEXTS.en, `error-${e}`);
  for (const e of events) assert.ok(`event-${e}` in TEXTS.en, `event-${e}`);
  assert.equal(translator("fr").error("brand-new"), TEXTS.fr["error-server"]);
});
