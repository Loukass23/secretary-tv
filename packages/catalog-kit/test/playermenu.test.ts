import { test } from "node:test";
import assert from "node:assert/strict";
import { menuAt, type MenuPage, stepMenu, windowRows } from "../src/lib/playermenu.ts";
import { audioTracks, chosenAudio, preferredAudio, rememberAudio, trackLabel } from "../src/player/tracks.ts";

const pages: Record<string, MenuPage> = {
  top: { id: "top", title: "Options", rows: [{ id: "audio", label: "Audio", go: "audio" }, { id: "aspect", label: "Picture", cycles: true }, { id: "info", label: "Info", go: "info" }] },
  audio: { id: "audio", title: "Audio", rows: [{ id: "1", label: "English" }, { id: "2", label: "French", checked: true }] },
  info: { id: "info", title: "Info", rows: [] },
};
const pageOf = (id: string) => pages[id];

test("Up and Down stop at the ends; Enter opens a page on the row in use; Back returns to the row that opened it", () => {
  let s = menuAt("top", pageOf);
  s = stepMenu(s, "Up", pageOf).state;
  assert.equal(s.row, 0);
  s = stepMenu(s, "Down", pageOf).state;
  s = stepMenu(s, "Down", pageOf).state;
  s = stepMenu(s, "Down", pageOf).state;
  assert.equal(s.row, 2);
  s = stepMenu({ stack: ["top"], row: 0 }, "Enter", pageOf).state;
  assert.deepEqual(s, { stack: ["top", "audio"], row: 1 });
  const back = stepMenu(s, "Back", pageOf);
  assert.deepEqual(back.state, { stack: ["top"], row: 0 });
  assert.equal(stepMenu(back.state, "Back", pageOf).close, true);
});

test("on a row with a press of its own, Enter is that press and the arrows still step", () => {
  const top: MenuPage = { id: "top", title: "Options", rows: [{ id: "night", label: "Brightness", cycles: true, presses: true }] };
  assert.deepEqual((["Left", "Enter", "Right"] as const).map((k) => stepMenu(menuAt("top", () => top), k, () => top).pick?.dir), [-1, 0, 1]);
});

test("Enter chooses a row; Left and Right only cycle a row that cycles", () => {
  const choose = stepMenu({ stack: ["audio", "audio"].slice(1), row: 0 }, "Enter", pageOf);
  assert.equal(choose.pick?.row.id, "1");
  assert.equal(stepMenu({ stack: ["top"], row: 0 }, "Right", pageOf).pick, undefined);
  assert.equal(stepMenu({ stack: ["top"], row: 1 }, "Left", pageOf).pick?.dir, -1);
  assert.equal(stepMenu({ stack: ["top"], row: 1 }, "Enter", pageOf).pick?.dir, 1);
});

test("a button's list opens on the line in use, and Back from it closes it", () => {
  const audio = menuAt("audio", pageOf);
  assert.deepEqual(audio, { stack: ["audio"], row: 1 });
  assert.equal(stepMenu(audio, "Back", pageOf).close, true);
  assert.deepEqual(menuAt("none", pageOf), { stack: ["none"], row: 0 });
});

test("windowRows keeps the focused row inside a short window", () => {
  const rows = Array.from({ length: 20 }, (_, i) => i);
  assert.deepEqual(windowRows(rows, 0, 8), { from: 0, rows: rows.slice(0, 8) });
  assert.equal(windowRows(rows, 19, 8).from, 12);
  assert.equal(windowRows(rows, 10, 8).rows.includes(10), true);
  assert.deepEqual(windowRows([1, 2], 1, 8), { from: 0, rows: [1, 2] });
});

test("audio tracks are named from the file, and a language list picks one", () => {
  const t = audioTracks([
    { index: 0, type: "VIDEO", extra_info: "{}" },
    { index: 1, type: "AUDIO", extra_info: JSON.stringify({ language: "jpn", fourCC: "ac3", channels: "6" }) },
    { index: 2, type: "AUDIO", extra_info: JSON.stringify({ Language: "eng", fourCC: "mp4a", channels: "2" }) },
    { index: 3, type: "AUDIO", extra_info: "{}" },
  ]);
  assert.deepEqual(t.map((x) => x.label), ["Japanese · AC3 5.1", "English · AAC stereo", "Track 3"]);
  assert.equal(preferredAudio(t, ["fr", "en"])?.index, 2);
  assert.equal(preferredAudio(t, ["fr"]), null);
});

/** Tracks as the Android shell lists them: language, name, format, channels. */
const file = (...list: [string, string, string, number][]) =>
  audioTracks(list.map(([language, label, fourCC, channels], index) => ({ index, type: "AUDIO", extra_info: JSON.stringify({ language, label, fourCC, channels }) })));

test("a film whose own first track is English plays its best French one", () => {
  const dune = file(["en", "", "truehd", 8], ["en", "", "eac3", 6], ["fr", "", "truehd", 8], ["fr", "", "eac3", 6], ["fr", "", "eac3", 6], ["en", "", "ac3", 6], ["en", "", "ac3", 6]);
  assert.equal(preferredAudio(dune, ["fr"])?.index, 2);
  assert.equal(preferredAudio(dune, []), null);
  assert.equal(preferredAudio(dune, ["de", "en"])?.index, 0);
});

test("France's French goes before Quebec's whatever the sound; described or commented tracks play only when alone", () => {
  const t = file(["fr", "Audiodescription VFF", "truehd", 8], ["fr-CA", "", "truehd", 8], ["fr", "VFF", "ac3", 6], ["fr", "VFF", "eac3", 6], ["fr", "Commentaires du réalisateur", "eac3", 6], ["fr", "", "truehd", 8]);
  assert.deepEqual(t.map((x) => x.kind), ["Audio description", "VFQ", "VFF", "VFF", "Commentary", undefined]);
  assert.equal(preferredAudio(t, ["fr"])?.index, 3);
  assert.equal(preferredAudio(t.filter((x) => x.kind !== "VFF"), ["fr"])?.index, 5);
  assert.equal(preferredAudio(t.slice(0, 2), ["fr"])?.index, 1);
  assert.equal(preferredAudio(t.slice(0, 1), ["fr"])?.index, 0);
  assert.equal(t[3].label, "French · E-AC3 5.1 · VFF");
  assert.equal(trackLabel(t[3]), t[3].label);
});

test("a track whose language is missing is French when its name says so", () => {
  assert.deepEqual(file(["", "VFF 5.1", "ac3", 6], ["und", "Français", "ac3", 6], ["", "Surround", "ac3", 6]).map((t) => t.lang), ["fr", "fr", ""]);
});

test("a track picked by hand holds for the title it was picked on, and no other", () => {
  const t = file(["fr", "VFF", "truehd", 8], ["fr", "VFQ", "ac3", 6], ["en", "", "ac3", 6]);
  rememberAudio("tt1", t[1]);
  assert.equal(preferredAudio(t, ["fr"], chosenAudio("tt1"))?.index, 1);
  assert.equal(preferredAudio(t, ["fr"], chosenAudio("tt2"))?.index, 0);
  // The next episode has no such track: its language still counts.
  rememberAudio("tt1", t[2]);
  assert.equal(preferredAudio(file(["fr", "", "ac3", 6], ["en", "", "ac3", 6]), ["fr"], chosenAudio("tt1"))?.lang, "en");
  assert.equal(preferredAudio(t.slice(0, 2), ["fr"], chosenAudio("tt1"))?.index, 0);
  rememberAudio("tt1", undefined);
  assert.equal(chosenAudio("tt1"), null);
});
