import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient, memoryKv, type WatchedRow } from "@secretary/nuvio";
import { removeEpisodes } from "../src/remove.ts";

const ep = (content_id: string, season: number, episode: number): WatchedRow => ({ content_id, content_type: "series", title: "T", season, episode, watched_at: 100 * season + episode });
function fake(rows: WatchedRow[], greedy = false) {
  let deletes = 0;
  const same = (a: WatchedRow, b: WatchedRow) => a.content_id === b.content_id && (greedy || (a.season === b.season && a.episode === b.episode));
  const f = (async (url: string, init: RequestInit) => {
    const a = JSON.parse(String(init.body));
    if (url.endsWith("sync_pull_watched_items")) return Response.json(a.p_page === 1 ? rows : []);
    if (url.endsWith("sync_push_watched_items")) rows.push(...a.p_items);
    if (url.endsWith("sync_delete_watched_items")) {
      deletes++;
      rows = rows.filter((r) => !a.p_keys.some((k: WatchedRow) => same(r, k)));
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const c = createClient({ config: { url: "https://example.com", key: "k" }, kv: memoryKv(), fetch: f });
  c.session.set({ access: "a", refresh: "r", exp: Date.now() + 3600_000, userId: "u", anonymous: false });
  return { c, rows: () => rows, deletes: () => deletes };
}

test("a dry run deletes nothing; a real one only what was named, kept first", async () => {
  const s = fake([ep("tt1", 1, 12), ep("tt1", 1, 13), ep("tt1", 2, 1)]);
  let kept: WatchedRow[] = [];
  assert.deepEqual(await removeEpisodes(s.c, 1, ["tt1:1:13", "tt1:1:14"], false, (r) => void (kept = r)), { would: ["tt1:1:13"], notThere: ["tt1:1:14"], rows: 3 });
  assert.deepEqual([s.deletes(), kept], [0, []]);
  const out = await removeEpisodes(s.c, 1, ["tt1:1:13"], true, (r) => void (kept = r));
  assert.deepEqual([out.removed, out.alsoLostAndPutBack, s.rows().length], [1, 0, 2]);
  assert.deepEqual(kept, [ep("tt1", 1, 13)]);
});

test("a delete that takes more is put right, and whole titles are refused", async () => {
  const s = fake([ep("tt1", 1, 12), ep("tt1", 1, 13), { content_id: "tt1", content_type: "series", title: "T", watched_at: 5 }], true);
  assert.equal((await removeEpisodes(s.c, 1, ["tt1:1:13"], true, () => {})).alsoLostAndPutBack, 2);
  assert.equal(s.rows().length, 2);
  await assert.rejects(removeEpisodes(s.c, 1, ["tt1"], true, () => {}));
});
