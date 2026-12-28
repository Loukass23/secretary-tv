import { test } from "node:test";
import assert from "node:assert/strict";
import { comingOne, episodesOf, newOnes, noteOf } from "../src/relay/airing.ts";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 28, 18);
const on = (days: number) => new Date(now + days * DAY).toISOString();

test("a show's episodes come in the order they air, without specials and those without a date", () => {
  const list = episodesOf([
    { season: 2, episode: 2, released: on(3), name: "Two" }, { season: 0, episode: 1, released: on(-1) }, { season: 2, number: 1, released: on(-4), title: "One" }, { season: 2, episode: 3 }, { season: 2, episode: 4, released: "soon" }, { season: 1, episode: 9, released: "2026-01-02" },
  ]);
  assert.deepEqual(list.map((e) => [e.season, e.episode, e.name]), [[1, 9, undefined], [2, 1, "One"], [2, 2, "Two"]]);
  assert.deepEqual(episodesOf(undefined), []);
});

test("new is what came out since the last time, and what comes next is not yet", () => {
  const list = episodesOf([{ season: 1, episode: 1, released: on(-9) }, { season: 1, episode: 2, released: on(-2) }, { season: 1, episode: 3, released: on(0) }, { season: 1, episode: 4, released: on(5) }]);
  assert.deepEqual(newOnes(list, now - 7 * DAY, now).map((e) => e.episode), [2, 3]);
  assert.deepEqual(newOnes(list, now, now), [], "told once");
  assert.equal(comingOne(list, now)?.episode, 4);
  assert.equal(comingOne(list, now + 6 * DAY), undefined);
});

test("a notification says which episodes, or which shows", () => {
  const ep = (season: number, episode: number) => ({ season, episode });
  assert.equal(noteOf([], "en"), null);
  assert.equal(noteOf([{ name: "Low Tide", episodes: [] }], "en"), null);
  assert.deepEqual(noteOf([{ name: "Low Tide", episodes: [ep(2, 4)] }], "en"), { title: "Low Tide", body: "New: season 2, episode 4" });
  assert.deepEqual(noteOf([{ name: "Low Tide", episodes: [ep(3, 1), ep(3, 2), ep(3, 8)] }], "fr"), { title: "Low Tide", body: "Nouveau\u00a0: saison 3, épisodes 1 à 8" });
  assert.equal(noteOf([{ name: "Low Tide", episodes: [ep(2, 10), ep(3, 1)] }], "en")?.body, "New: 2 episodes");
  const many = ["A", "B", "C", "D", "E", "F"].map((name) => ({ name, episodes: [ep(1, 1)] }));
  assert.deepEqual(noteOf(many, "en"), { title: "New episodes of 6 shows", body: "A, B, C, D and 2 more" });
  assert.deepEqual(noteOf(many.slice(0, 2), "fr"), { title: "Nouveaux épisodes de 2 séries", body: "A, B" });
});
