import { test } from "node:test";
import assert from "node:assert/strict";
import { createSimkl, type KV } from "@secretary/simkl";
import { simklPullSoon, simklStartOver, simklTracker } from "../src/lib/simkl.ts";
import { clearLocalResume, isCaughtUp, loadWatchedIds, markEpisodesWatched, markTitleWatched, reportPlayback, saveProgress, setResumeTrackers, syncAllResume, tickedIds, watchedEpisodes } from "../src/lib/resume.ts";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

function memKv(): KV {
  const m = new Map<string, unknown>();
  return { get: <T>(k: string) => (m.has(k) ? (m.get(k) as T) : null), set: (k, v) => void m.set(k, v) };
}

function setup(answer: (path: string) => unknown = () => ({}), status: (path: string) => number = () => 200) {
  const sent: { path: string; body?: Record<string, unknown> }[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    sent.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(answer(path)), { status: status(path) });
  }) as typeof fetch;
  const c = createSimkl({ clientId: "cid", kv: memKv(), fetch: f });
  c.setToken("tok");
  return { c, sent };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const T = (id: string, name: string) => ({ id, name, year: "2020", rating: "8" });
const show = T("tt2", "Show");

test("scrobbles once per state change, and stops the last item when another starts", async () => {
  const { c, sent } = setup();
  const t = simklTracker(c);
  t.progress("series", show, { season: 1, episode: 1 }, 60, 600, "playing");
  t.progress("series", show, { season: 1, episode: 1 }, 120, 600, "playing");
  t.progress("series", show, { season: 1, episode: 1 }, 130, 600, "paused");
  t.progress("series", show, { season: 1, episode: 2 }, 10, 600, "playing");
  await flush();
  assert.deepEqual(
    sent.map((s) => s.path),
    ["/scrobble/start", "/scrobble/pause", "/scrobble/stop", "/scrobble/start"],
  );
  assert.equal(sent[2].body?.progress, 21.67);
  assert.deepEqual(sent[3].body?.episode, { season: 1, number: 2 });
});

test("a pause before anything played sends nothing; signed out sends nothing", async () => {
  const { c, sent } = setup();
  const t = simklTracker(c);
  t.progress("movie", T("tt1", "Film"), undefined, 0, 0, "paused");
  c.setToken(null);
  t.progress("movie", T("tt1", "Film"), undefined, 10, 100, "playing");
  await flush();
  assert.equal(sent.length, 0);
});

test("finished while scrobbling stops at 100 %; otherwise it goes to the history", async () => {
  const { c, sent } = setup();
  setResumeTrackers([simklTracker(c)]);
  reportPlayback("movie", T("tt1", "Film"), undefined, 10, 100, "playing");
  saveProgress("movie", T("tt1", "Film"), undefined, 100, 100);
  await flush();
  assert.deepEqual(sent.map((s) => s.path), ["/scrobble/start", "/scrobble/stop"]);
  assert.equal(sent[1].body?.progress, 100);
  saveProgress("movie", T("tt5", "Other"), undefined, 100, 100);
  await flush();
  assert.equal(sent.at(-1)?.path, "/sync/history");
  setResumeTrackers([]);
});

const pulls = (sent: { path: string }[]) => sent.filter((s) => s.path.startsWith("/sync/all-items")).map((s) => s.path);

test("sync now asks for changes only; cleared lists bring the whole history back", async () => {
  let all = "2026-12-01T10:00:00Z";
  const { c, sent } = setup((path) =>
    path === "/sync/activities" ? { all, movies: { completed: all } } : { movies: [{ status: "completed", movie: { ids: { imdb: "tt70" } } }] });
  simklStartOver();
  setResumeTrackers([simklTracker(c)]);
  await syncAllResume("");
  assert.equal(pulls(sent).length, 3);
  sent.length = 0;
  simklPullSoon();
  await syncAllResume("");
  assert.deepEqual(sent.map((s) => s.path), ["/sync/activities"], "nothing moved");
  all = "2026-12-02T10:00:00Z";
  simklPullSoon();
  await syncAllResume("");
  assert.deepEqual(pulls(sent), ["/sync/all-items"], "one call for the changes");
  sent.length = 0;
  clearLocalResume();
  assert.ok(!loadWatchedIds().includes("tt70"));
  await syncAllResume("");
  assert.equal(pulls(sent).length, 3, "another profile's TV reads everything again");
  assert.ok(loadWatchedIds().includes("tt70"));
  setResumeTrackers([]);
});

test("a failed pull is tried again in full; over the limit waits", async () => {
  let code = 500;
  const { c, sent } = setup(
    (path) => (path === "/sync/activities" ? { all: "2026-12-01T10:00:00Z" } : {}),
    (path) => (path.startsWith("/sync/all-items") ? code : 200),
  );
  simklStartOver();
  setResumeTrackers([simklTracker(c)]);
  await syncAllResume("");
  code = 429;
  await syncAllResume("");
  assert.deepEqual(pulls(sent), ["/sync/all-items/shows", "/sync/all-items/shows"]);
  sent.length = 0;
  await syncAllResume("");
  assert.equal(sent.length, 0);
  setResumeTrackers([]);
});

test("sync pulls the history into this TV's watched lists, at most every 15 minutes", async () => {
  const { c, sent } = setup((path) =>
    path.startsWith("/sync/all-items")
      ? { movies: [{ status: "completed", movie: { ids: { imdb: "tt7" } } }], shows: [
              { status: "watching", show: { ids: { imdb: "tt8" } }, seasons: [{ number: 2, episodes: [{ number: 4 }] }] },
              { status: "watching", show: { ids: { imdb: "tt9" } }, total_episodes_count: 8, not_aired_episodes_count: 1, watched_episodes_count: 7 },
            ],
          }
      : path === "/sync/activities" ? { all: "2026-12-01T10:00:00Z" } : {},
  );
  simklStartOver();
  setResumeTrackers([simklTracker(c)]);
  await syncAllResume("");
  assert.ok(loadWatchedIds().includes("tt7"));
  assert.ok(watchedEpisodes("tt8").has("2:4"));
  assert.ok(tickedIds().has("tt9") && !tickedIds().has("tt8"));
  const asked = sent.length;
  await syncAllResume("");
  assert.equal(sent.length, asked);
  setResumeTrackers([]);
});

test("a season marked by hand goes to the history, and cleared comes off it; a show cleared whole comes off too", async () => {
  const { c, sent } = setup();
  setResumeTrackers([simklTracker(c)]);
  markEpisodesWatched("tt3", [{ season: 2, episode: 1 }, { season: 2, episode: 2 }], true, "series");
  markEpisodesWatched("tt3", [{ season: 2, episode: 2 }], false, "series");
  markEpisodesWatched("tt3", [{ season: 1, episode: 1 }], true);
  markTitleWatched("tt3", false, "series");
  await flush();
  assert.deepEqual(sent.map((s) => s.path), ["/sync/history", "/sync/history/remove", "/sync/history/remove"]);
  const seasons = (sent[0].body?.shows as { seasons: { number: number; episodes: { number: number }[] }[] }[])[0].seasons;
  assert.deepEqual(seasons.map((x) => [x.number, x.episodes.map((e) => e.number)]), [[2, [1, 2]]]);
  assert.deepEqual([...watchedEpisodes("tt3")].sort(), ["1:1", "2:1"]);
  setResumeTrackers([]);
});

test("caught up: every aired episode watched, specials and unaired ones aside", () => {
  const now = Date.parse("2026-11-28");
  const eps = [
    { season: 1, episode: 1 },
    { season: 1, episode: 2 },
    { season: 0, episode: 1 },
    { season: 2, episode: 1, released: "2027-01-10" },
  ];
  assert.equal(isCaughtUp(eps, new Set(["1:1", "1:2"]), now), true);
  assert.equal(isCaughtUp(eps, new Set(["1:1"]), now), false);
  assert.equal(isCaughtUp([], new Set(), now), false);
});
