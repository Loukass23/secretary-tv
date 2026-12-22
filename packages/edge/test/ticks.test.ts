import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient, memoryKv, type WatchedRow } from "@secretary/nuvio";
import { addTick, removeTick, type Tick, type TickLog } from "../src/ticks.ts";

function fake(rows: WatchedRow[]) {
  const f = (async (url: string, init: RequestInit) => {
    const a = JSON.parse(String(init.body));
    if (url.endsWith("sync_pull_watched_items")) {
      const sorted = [...rows].sort((x, y) => y.watched_at - x.watched_at);
      return Response.json(sorted.slice((a.p_page - 1) * a.p_page_size, a.p_page * a.p_page_size));
    }
    if (url.endsWith("sync_push_watched_items")) rows.push(...a.p_items);
    if (url.endsWith("sync_delete_watched_items")) rows = rows.filter((r) => !a.p_keys.some((k: WatchedRow) => k.content_id === r.content_id));
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const c = createClient({ config: { url: "https://example.com", key: "k" }, kv: memoryKv(), fetch: f });
  c.session.set({ access: "a", refresh: "r", exp: Date.now() + 3600_000, userId: "u", anonymous: false });
  const kept = new Map<string, Tick>();
  const log: TickLog = { get: (p, i) => kept.get(`${p}:${i}`), add: (t) => void kept.set(`${t.profile}:${t.imdb}`, t), remove: (p, i) => void kept.delete(`${p}:${i}`) };
  return { c, log, ids: () => rows.map((r) => r.content_id) };
}
const tick = (imdb: string): Tick => ({ profile: 1, imdb, type: "series", title: "T", at: 1000 });
const episode = (content_id: string): WatchedRow => ({ content_id, content_type: "series", season: 1, episode: 1, watched_at: 5 });

test("a tick is added first in the history, once, and taken back", async () => {
  const { c, log, ids } = fake([episode("tt1")]);
  assert.deepEqual(await addTick(c, log, tick("tt2")), { status: "added", position: 1, rowsBefore: 1, rowsAfter: 2 });
  assert.equal((await addTick(c, log, tick("tt2"))).status, "already-there");
  assert.equal((await removeTick(c, log, 1, "tt2")).status, "removed");
  assert.deepEqual(ids(), ["tt1"]);
});

test("only its own rows are taken back, and never from a series with episodes", async () => {
  const { c, log, ids } = fake([{ content_id: "tt3", content_type: "movie", watched_at: 9 }, episode("tt4")]);
  assert.equal((await removeTick(c, log, 1, "tt3")).status, "not-ours");
  await addTick(c, log, tick("tt4"));
  assert.equal((await removeTick(c, log, 1, "tt4")).status, "has-episodes");
  assert.deepEqual(ids(), ["tt3", "tt4", "tt4"]);
});
