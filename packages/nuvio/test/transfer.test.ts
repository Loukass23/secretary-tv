import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "../src/http.ts";
import { pullWatched } from "../src/progress.ts";
import { memoryKv } from "../src/session.ts";
import { applyTransfer, missing, parseProfileMap, planTransfer } from "../src/transfer.ts";

type Rows = Record<string, unknown>[];
interface FakeProfile {
  progress: Rows;
  watched: Rows;
  library: Rows;
}

/** A fake Nuvio account answering the sync RPCs, recording pushes. */
function fakeAccount(profiles: Record<number, FakeProfile>) {
  const pushes: { name: string; args: Record<string, unknown> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const name = url.split("/rpc/")[1];
    const args = JSON.parse(String(init.body ?? "{}"));
    const p = profiles[args.p_profile_id as number];
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    switch (name) {
      case "sync_pull_profiles":
        return json(Object.keys(profiles).map((i) => ({ profile_index: Number(i), name: `P${i}` })));
      case "sync_pull_watch_progress":
        return json(p.progress);
      case "sync_pull_watched_items": {
        const start = (args.p_page - 1) * args.p_page_size;
        return json(p.watched.slice(start, start + args.p_page_size));
      }
      case "sync_pull_library":
        return json(p.library.slice(args.p_offset, args.p_offset + args.p_limit));
      default:
        pushes.push({ name, args });
        return new Response(null, { status: 204 });
    }
  }) as typeof fetch;
  const c = createClient({ config: { url: "https://example.com", key: "k" }, kv: memoryKv(), fetch: f });
  c.session.set({ access: "a", refresh: "r", exp: Date.now() + 3600_000, userId: "u", anonymous: false });
  return { c, pushes };
}

const movie = (id: string, at: number) => ({ content_id: id, content_type: "movie" as const, video_id: id, position: 1000, duration: 9000, last_watched: at });

test("plans only what the target lacks and keeps newer target progress", async () => {
  const from = fakeAccount({
    1: {
      progress: [{ ...movie("tt1", 100), id: 7, user_id: "x" }, movie("tt2", 100)],
      watched: Array.from({ length: 1500 }, (_, i) => ({ content_id: `tt${i}`, content_type: "movie", watched_at: i })),
      library: [{ content_id: "tt9", content_type: "movie", name: "Nine", description: "kept", genres: ["Drama"] }],
    },
    2: { progress: [movie("tt3", 1)], watched: [], library: [] },
  });
  const to = fakeAccount({
    1: { progress: [movie("tt2", 500)], watched: [{ content_id: "tt0", content_type: "movie", watched_at: 1 }], library: [] },
  });

  const plan = await planTransfer(from.c, to.c);
  assert.equal(plan.profiles.length, 1);
  assert.deepEqual(plan.unmatched.map((p) => p.index), [2]);
  const [p] = plan.profiles;
  assert.deepEqual(p.copy.progress.map((r) => r.content_id), ["tt1"]);
  assert.equal("user_id" in p.copy.progress[0], false);
  assert.equal(p.source.watched, 1500);
  assert.equal(p.copy.watched.length, 1499);
  assert.equal(p.copy.library[0].description, "kept");

  await applyTransfer(to.c, plan);
  assert.deepEqual(
    to.pushes.map((x) => x.name),
    ["sync_push_watched_items", "sync_push_watched_items", "sync_push_watched_items", "sync_push_library_items", "sync_push_watch_progress"],
  );
  assert.equal(from.pushes.length, 0);
});

test("a mapping sends two profiles to one without duplicates", async () => {
  const from = fakeAccount({
    1: { progress: [movie("tt1", 1)], watched: [], library: [] },
    2: { progress: [movie("tt1", 1), movie("tt2", 1)], watched: [], library: [] },
  });
  const to = fakeAccount({ 1: { progress: [], watched: [], library: [] } });
  const plan = await planTransfer(from.c, to.c, parseProfileMap("2:1"));
  assert.deepEqual(plan.profiles.map((p) => p.copy.progress.map((r) => r.content_id)), [["tt1"], ["tt2"]]);
});

test("--only copies just the named source profiles", async () => {
  const from = fakeAccount({
    1: { progress: [movie("tt1", 1)], watched: [], library: [] },
    2: { progress: [movie("tt2", 1)], watched: [], library: [] },
  });
  const to = fakeAccount({ 1: { progress: [], watched: [], library: [] }, 2: { progress: [], watched: [], library: [] } });
  const plan = await planTransfer(from.c, to.c, new Map(), new Set([1]));
  assert.deepEqual(plan.profiles.map((p) => [p.from.index, p.to.index]), [[1, 1]]);
  assert.equal(plan.unmatched.length, 0);
});

test("missing() treats episodes as separate keys", () => {
  const ep = (e: number) => ({ ...movie("tt5", 1), content_type: "series" as const, season: 1, episode: e });
  const out = missing({ progress: [ep(1), ep(2)], watched: [], library: [] }, { progress: [ep(1)], watched: [], library: [] });
  assert.deepEqual(out.progress.map((r) => r.episode), [2]);
});

test("parseProfileMap rejects junk", () => {
  assert.throws(() => parseProfileMap("two:one"));
});

test("the watched history is read past its first page", async () => {
  const watched = Array.from({ length: 2300 }, (_, i) => ({ content_id: `tt${i}`, content_type: "movie", watched_at: i }));
  const { c } = fakeAccount({ 1: { progress: [], watched, library: [] } });
  assert.equal((await pullWatched(c, 1)).length, 2300);
});
