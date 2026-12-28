import { test } from "node:test";
import assert from "node:assert/strict";
import { createPluginStreamClient, type FindStreams, type Stream } from "../src/lib/streams.ts";

const s = (name: string, url = `https://x.example/${name}`): Stream => ({ name, title: name, url });

test("watch: partial lists while providers answer, then the final one; get shares the same search", async () => {
  let calls = 0;
  const find: FindStreams = async (_id, _type, _hint, onPartial) => {
    calls++;
    onPartial([s("a")]);
    await new Promise((r) => setTimeout(r, 10));
    onPartial([s("a"), s("b")]);
    return { streams: [s("a"), s("b"), s("c")] };
  };
  const client = createPluginStreamClient(find, () => true, async (u) => u, "movie");
  const seen: string[] = [];
  const done = new Promise<void>((resolve) =>
    client.watch("tt1", undefined, undefined, (list, final) => {
      seen.push(`${final ? "done " : ""}${list.map((x) => x.name).join("")}`);
      if (final) resolve();
    }),
  );
  const got = await client.get("tt1");
  await done;
  assert.deepEqual(got.map((x) => x.name), ["a", "b", "c"]);
  assert.equal(seen.at(-1), "done abc");
  assert.ok(seen.includes("ab"));
  assert.equal(calls, 1);
  // A later watcher of a finished search gets the final list at once, never a partial one.
  const late: string[] = [];
  client.watch("tt1", undefined, undefined, (list, final) => late.push(`${final}:${list.length}`));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(late, ["true:3"]);
});

test("watch: plugin torrents get the episode numbers; nothing found is an empty answer", async () => {
  const find: FindStreams = async (id, _t, _h, onPartial) => {
    onPartial([]);
    return { streams: id === "none" ? [] : [s("t", "debrid:tb:abc"), s("h")] };
  };
  const client = createPluginStreamClient(find, () => true, async (u) => u, "series");
  const ep = await client.get("tt2:1:3", { season: 1, episode: 3 });
  assert.deepEqual(ep.map((x) => x.url), ["debrid:tb:abc?s=1&e=3", "https://x.example/h"]);
  assert.deepEqual(await client.get("none"), []);
});

test("a plain IMDb episode id still tells a season pack which episode it wants", async () => {
  const find: FindStreams = async () => ({ streams: [s("t", "debrid:tb:abc"), s("t2", "debrid:tb:def/4")] });
  const client = createPluginStreamClient(find, () => true, async (u) => u, "series");
  // No hint from the page (an IMDb id with no running number), as for a show opened in Shows.
  const ep = await client.get("tt0000001:1:5");
  assert.deepEqual(ep.map((x) => x.url), ["debrid:tb:abc?s=1&e=5", "debrid:tb:def/4?s=1&e=5"]);
  // A hint from the page wins over the id's numbers, and a movie id gets none.
  const withAbs = await client.get("tt0000001:1:5", { absolute: 30 });
  assert.equal(withAbs[0].url, "debrid:tb:abc?s=1&e=5&a=30");
  assert.equal((await client.get("tt0000002"))[0].url, "debrid:tb:abc");
});

test("one search per title for a few minutes, again after a failure, and each episode's hint apart", async () => {
  const asked: string[] = [];
  let [t, ok] = [0, false];
  const find: FindStreams = async (id, type) => {
    asked.push(`${type} ${id}`);
    if (!ok) throw new Error("offline");
    return { streams: [s("a")] };
  };
  const client = createPluginStreamClient(find, () => true, async (u) => u, "movie", () => t);
  await assert.rejects(client.get("tt1"));
  ok = true;
  const [a, b] = await Promise.all([client.get("tt1"), client.get("tt1")]);
  assert.equal(a, b);
  assert.equal(asked.length, 2);
  t = 5 * 60_000;
  await client.get("tt1");
  assert.equal(asked.length, 3);
  await client.get("kitsu:1:2", { absolute: 2 }, "series");
  await client.get("kitsu:1:2", { absolute: 3 }, "series");
  assert.deepEqual(asked.slice(3), ["series kitsu:1:2", "series kitsu:1:2"]);
});

test("with no repository and no addon there is nothing to ask: an empty answer, and none once nobody waits", async () => {
  const client = createPluginStreamClient(() => Promise.reject(new Error("asked")), () => false, async (u) => u, "movie");
  assert.deepEqual(await client.get("tt1"), []);
  const seen: string[] = [];
  client.watch("tt1", undefined, undefined, (list, done) => seen.push(`${list.length} ${done}`));
  client.watch("tt1", undefined, undefined, () => seen.push("left"))();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(seen, ["0 true"]);
});

test("a search nobody watches any more is stopped; one asked with get runs to the end", async () => {
  const signals: AbortSignal[] = [];
  let finish: (() => void) | undefined;
  const find: FindStreams = (_id, _t, _h, _p, signal) => {
    signals.push(signal!);
    return new Promise((resolve) => {
      finish = () => resolve({ streams: [{ name: "a", url: "https://x.example/a" }] as never });
      signal?.addEventListener("abort", () => resolve({ streams: [] }));
    });
  };
  const client = createPluginStreamClient(find, () => true, async (u) => u, "series");
  // A title page watches an episode, then the viewer leaves it before the search is done.
  const leave = client.watch("tt5:1:1", { season: 1, episode: 1 }, undefined, () => {});
  const stay = client.watch("tt5:1:1", { season: 1, episode: 1 }, undefined, () => {});
  leave();
  assert.equal(signals[0].aborted, false, "another watcher still waits");
  stay();
  assert.equal(signals[0].aborted, true, "the last one left: the providers stop");
  // Asked again, it starts afresh (the stopped search was not kept as the answer).
  client.watch("tt5:1:1", { season: 1, episode: 1 }, undefined, () => {})();
  assert.equal(signals.length, 2);
  // The player's get keeps its search whatever the page does.
  const got = client.get("tt5:1:2", { season: 1, episode: 2 });
  client.watch("tt5:1:2", { season: 1, episode: 2 }, undefined, () => {})();
  assert.equal(signals[2].aborted, false);
  finish!();
  assert.equal((await got).length, 1);
});
