import { test } from "node:test";
import assert from "node:assert/strict";
import type { AppEntry } from "../src/apps.ts";
import { allApps, loadAppOrder, moveApp, orderApps, SHELF_SLOTS, shelfItems } from "../src/shelf.ts";

const app = (id: string, name = id): AppEntry => ({ id, name });
const icon = () => undefined;
const ids = (items: readonly { id: string }[]) => items.map((i) => i.id);
const many = Array.from({ length: 12 }, (_, i) => app(`com.example.a${i}`, `App ${String.fromCharCode(65 + i)}`));

test("without an order, the apps most people open lead and the rest keep theirs", () => {
  const apps = [app("cal", "Calculator"), app("dis", "Disney+"), app("net", "Netflix"), app("yt", "YouTube"), app("zoo", "Zoo")];
  assert.deepEqual(ids(orderApps(apps, [])), ["net", "yt", "dis", "cal", "zoo"]);
  // The viewer's order wins, and an app it does not know comes after.
  assert.deepEqual(ids(orderApps(apps, ["zoo", "cal"])), ["zoo", "cal", "net", "yt", "dis"]);
});

test("the shelf fits the screen: apps, then inputs, then All apps", () => {
  const full = shelfItems(many, [], [], [], icon);
  assert.equal(full.length, SHELF_SLOTS);
  assert.equal(full.at(-1)?.kind, "all");
  const inputs = [{ id: "source:HDMI:1", label: "Console" }, { id: "source:HDMI:2", label: "Box" }];
  const with2 = shelfItems(many, [], [], inputs, icon);
  assert.deepEqual(with2.map((i) => i.kind), ["app", "app", "app", "app", "app", "input", "input", "all"]);
  const crowded = shelfItems(many, [], [], Array.from({ length: 7 }, (_, i) => ({ id: `source:HDMI:${i}`, label: `HDMI ${i}` })), icon);
  assert.equal(crowded.length, SHELF_SLOTS);
  assert.equal(crowded.filter((i) => i.kind === "app").length, 3);
  assert.deepEqual(shelfItems([], [], [], [], icon).map((i) => i.kind), ["all"]);
});

test("a hidden app leaves the shelf and stays in All apps, at the end and marked", () => {
  const apps = many.slice(0, 3);
  assert.deepEqual(ids(shelfItems(apps, [], [apps[0].id], [], icon)), [apps[1].id, apps[2].id, "all"]);
  const every = allApps(apps, [], [apps[0].id], [app("settings", "TV settings")], icon);
  assert.deepEqual(ids(every), [apps[1].id, apps[2].id, apps[0].id, "settings"]);
  assert.deepEqual(every.map((a) => a.hidden ?? false), [false, false, true, false]);
});

test("moving an app swaps it with the one beside it on the shelf, over a hidden one", () => {
  const all = ["a", "hidden", "b", "c"];
  assert.deepEqual(moveApp(all, ["a", "b", "c"], "a", 1, []), ["b", "hidden", "a", "c"]);
  assert.deepEqual(moveApp(all, ["a", "b", "c"], "c", 1, []), all);
  // Another TV's apps, on the same profile, keep their place in the list.
  assert.deepEqual(moveApp(["a", "b"], ["a", "b"], "b", -1, ["other.tv", "b", "a"]), ["b", "a", "other.tv"]);
});

test("an unreadable order is no order", () => {
  assert.deepEqual(loadAppOrder({ getItem: () => "{" }), []);
  assert.deepEqual(loadAppOrder({ getItem: () => '["a",4,"b"]' }), ["a", "b"]);
});
