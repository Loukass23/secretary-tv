import assert from "node:assert/strict";
import { test } from "node:test";
import { setLanguage } from "@secretary/tv-kit";
import { FR } from "@secretary/tv-kit/src/texts/fr.ts";
import { stepTitleMenu, titleMenu } from "../src/lib/titlemenu.ts";

const base = { series: false, hasProgress: false, watched: false, saved: false, saga: false };

test("a film with nothing saved offers play, sources, watched and My List", () => {
  assert.deepEqual(titleMenu(base).map((l) => l.id), ["play", "sources", "watched", "mylist"]);
});

test("progress adds Resume and Start over, an episode names itself", () => {
  const lines = titleMenu({ ...base, series: true, episode: "S1 · E3", hasProgress: true });
  assert.deepEqual(lines.map((l) => l.id), ["play", "restart", "sources", "episode", "watched", "mylist"]);
  assert.equal(lines[0].label, "▶ Resume S1 · E3");
  assert.equal(lines[1].label, "↺ Start over S1 · E3");
});

test("a saga adds the timeline and the watched and saved lines flip", () => {
  const lines = titleMenu({ ...base, saga: true, watched: true, saved: true });
  assert.deepEqual(lines.map((l) => l.id), ["play", "sources", "timeline", "watched", "mylist"]);
  assert.equal(lines.find((l) => l.id === "watched")?.label, "☐ Mark not watched");
  assert.equal(lines.find((l) => l.id === "mylist")?.label, "− Remove from My List");
});

test("the menu walks with Up and Down, OK runs and Back closes", () => {
  assert.equal(stepTitleMenu(0, 4, "Up"), 0);
  assert.equal(stepTitleMenu(0, 4, "Down"), 1);
  assert.equal(stepTitleMenu(3, 4, "Down"), 3);
  assert.equal(stepTitleMenu(2, 4, "Enter"), "run");
  assert.equal(stepTitleMenu(2, 4, "Back"), "close");
  assert.equal(stepTitleMenu(2, 4, "Left"), 2);
});

test("a tile's menu leads with the title's page, without what needs that page", () => {
  const tile = { ...base, tile: true, saga: true, hasProgress: true };
  assert.deepEqual(titleMenu(tile).map((l) => l.id), ["details", "play", "watched", "mylist"]);
  assert.deepEqual(titleMenu({ ...tile, going: true }).map((l) => l.id), ["details", "play", "leave", "watched", "mylist"], "on Continue watching it can be taken off");
});

test("the menu speaks French", () => {
  setLanguage("fr", FR);
  const lines = titleMenu({ ...base, series: true, tile: true, going: true, hasProgress: true, episode: "S2 · E4", season: { n: 2, watched: true } });
  assert.deepEqual(lines.map((l) => l.label), ["ⓘ Voir la fiche", "▶ Reprendre S2 · E4", "⊘ Retirer de «\u00a0Reprendre\u00a0»", "✓ Marquer S2 · E4 vu", "☐ Marquer saison 2 non vue", "✓ Marquer la série vue", "＋ Ajouter à Ma liste"]);
  setLanguage("en");
});

test("on a show, the episode, its season and the whole show each get their own watched line", () => {
  const lines = titleMenu({ ...base, series: true, episode: "S2 · E4", episodeWatched: true, season: { n: 2, watched: false } });
  assert.deepEqual(lines.map((l) => l.id), ["play", "sources", "episode", "season", "watched", "mylist"]);
  assert.deepEqual(lines.slice(2, 5).map((l) => l.label), ["☐ Mark S2 · E4 not watched", "✓ Mark season 2 watched", "✓ Mark the show watched"]);
});
