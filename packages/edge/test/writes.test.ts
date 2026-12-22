import { test } from "node:test";
import assert from "node:assert/strict";
import { chunks, historyBody, nuvioRows, pauseBody, progressRows, tickRows } from "../src/writes.ts";

const T = Date.parse("2026-12-01T00:00:00Z");
const D = "2026-12-01T00:00:00.000Z";
const e = (key: string, at = T) => ({ key, name: "N", at });

test("a history names every episode with its date, and never a show or season alone", () => {
  const b = historyBody([e("tt1"), e("tt2:1:1"), e("tt3:2:5"), e("tt2:1:2"), e("tt2:2:1")], (id) => id === "tt3");
  assert.deepEqual(b, {
    movies: [{ ids: { imdb: "tt1" }, watched_at: D }],
    shows: [
      { ids: { imdb: "tt2" }, seasons: [{ number: 1, episodes: [{ number: 1, watched_at: D }, { number: 2, watched_at: D }] }, { number: 2, episodes: [{ number: 1, watched_at: D }] }] },
      { ids: { imdb: "tt3" }, use_tvdb_anime_seasons: true, seasons: [{ number: 2, episodes: [{ number: 5, watched_at: D }] }] },
    ],
  });
  assert.throws(() => historyBody([e("tt1", 0)]), /no date/);
});

test("Nuvio's rows: episodes with their date, ticks a second apart from now, resume points in milliseconds", () => {
  assert.deepEqual(nuvioRows([e("tt2:1:3")]), [{ content_id: "tt2", content_type: "series", title: "N", season: 1, episode: 3, watched_at: T }]);
  assert.deepEqual(tickRows([e("tt1", 0), e("tt2", 0)], new Set(["tt1"]), T).map((r) => [r.content_id, r.content_type, r.watched_at]), [["tt1", "movie", T], ["tt2", "series", T - 1000]]);
  assert.deepEqual(progressRows([{ key: "tt2:1:3", percent: 25, at: T, duration: 1200, name: "" }]), [{ content_id: "tt2", content_type: "series", video_id: "tt2:1:3", season: 1, episode: 3, position: 300_000, duration: 1_200_000, last_watched: T }]);
});

test("a pause names the episode and the place", () => {
  assert.deepEqual(pauseBody({ key: "tt2:1:3", percent: 25.128, at: T, duration: 1, name: "" }), { show: { ids: { imdb: "tt2" }, season: 1, episode: 3 }, progress: 25.13, app_name: "Secretary Edge" });
  assert.deepEqual(chunks([1, 2, 3], 2), [[1, 2], [3]]);
});
