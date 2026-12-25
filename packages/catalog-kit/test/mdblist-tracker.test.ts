import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createMdblist } from "@secretary/mdblist";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const { mdblistPullSoon } = await import("../src/lib/mdblist-state.ts");
const { mdblistTracker, mdblistWatchlist, setRatings, titleRatings, watchlistEntries } = await import("../src/lib/mdblist.ts");
const { inLibrary, joined, loadLibrary, setLibraryBeside, setLibraryRemote, syncLibrary, toggleLibrary } = await import("../src/lib/library.ts");
const { loadWatchedIds, setResumeTrackers, syncAllResume, tickedIds, watchedEpisodes } = await import("../src/lib/resume.ts");
const { setOwner } = await import("../src/lib/owner.ts");

type Sent = { path: string; query: Record<string, string>; body?: any };
function setup(answer: (path: string, q: URLSearchParams) => unknown = () => ({})) {
  const sent: Sent[] = [];
  const f = (async (u: string, init: RequestInit = {}) => {
    const url = new URL(u);
    const { apikey: _k, ...query } = Object.fromEntries(url.searchParams);
    sent.push({ path: url.pathname, query, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = answer(url.pathname, url.searchParams);
    return a instanceof Response ? a : Response.json(a ?? {});
  }) as typeof fetch;
  return { c: createMdblist({ key: "k", fetch: f }), sent };
}
const settle = () => new Promise((r) => setTimeout(r, 10));
const T = (id: string) => ({ id, name: `Title ${id}`, year: "2020", rating: "8" });
const NOW = Date.parse("2026-12-25T12:00:00Z");
const writes = (sent: Sent[]) => sent.filter((s) => s.body);

beforeEach(() => {
  store.clear();
  setResumeTrackers([]);
  setLibraryRemote(null);
  setLibraryBeside(null);
  setRatings(null);
});

test("a film: nothing for a glance, then start, pause and stop, from 90% on", async () => {
  const { c, sent } = setup();
  const t = mdblistTracker(c, { now: () => NOW });
  const at = (sec: number, state: "playing" | "paused" | "stopped") => t.progress("movie", T("tt1"), undefined, sec, 7200, state);
  at(30, "playing");
  at(40, "stopped");
  await settle();
  assert.equal(sent.length, 0);
  at(600, "playing");
  at(615, "playing");
  at(700, "paused");
  at(700, "playing");
  at(3600, "stopped");
  await settle();
  assert.deepEqual(sent.map((s) => [s.path, s.body.progress, s.query.min_progress]), [
    ["/v2/scrobble/start", 8.33, "90"], ["/v2/scrobble/pause", 9.72, "90"], ["/v2/scrobble/start", 9.72, "90"], ["/v2/scrobble/stop", 50, "90"],
  ]);
  assert.deepEqual(sent[0].body.movie, { ids: { imdb: "tt1" } });
  assert.equal(sent[0].body.app_name, "Secretary");
});

const RENUMBERED = (path: string) =>
  path.startsWith("/imdb/show/") ? { ids: { tmdb: 77 } } : path.endsWith("/tvdb-map") ? { episodes: [{ season: 1, episode: 1, tmdb_season: 1, tmdb_episode: 1 }, { season: 2, episode: 1, tmdb_season: 1, tmdb_episode: 2 }] } : {};

test("an episode goes by TMDB's number, in order, and the show is looked up once", async () => {
  const { c, sent } = setup(RENUMBERED);
  const t = mdblistTracker(c, { now: () => NOW, videosOf: async () => [{ season: 1, episode: 1 }, { season: 2, episode: 1 }] });
  t.progress("series", T("tt2"), { season: 2, episode: 1 }, 300, 1440, "playing");
  void t.finished("series", T("tt2"), { season: 2, episode: 1 });
  t.progress("series", T("tt2"), { season: 2, episode: 1 }, 1440, 1440, "stopped");
  await settle();
  assert.deepEqual(sent.map((s) => s.path), ["/imdb/show/tt2/", "/shows/77/tvdb-map", "/v2/scrobble/start", "/v2/scrobble/stop"], "finished is the stop, and it is said once");
  assert.deepEqual(sent[3].body, { show: { ids: { imdb: "tt2" }, season: 1, episode: 2 }, progress: 100, app_name: "Secretary" });
});

test("what cannot be placed for certain is not sent, nor what is known by another catalog's id", async () => {
  const { c, sent } = setup(RENUMBERED);
  const t = mdblistTracker(c, { now: () => NOW, videosOf: async () => undefined });
  t.progress("series", T("tt2"), { season: 2, episode: 1 }, 300, 1440, "playing");
  await t.episodes!("series", "tt2", [{ season: 2, episode: 1 }], true);
  await t.watched("kitsu:5", true, "anime");
  t.progress("anime", T("kitsu:5"), { season: 1, episode: 1 }, 300, 1440, "playing");
  await settle();
  assert.deepEqual(writes(sent), []);
});

test("another title starting stops the one before; sending switched off, nothing goes", async () => {
  const { c, sent } = setup();
  let on = true;
  const t = mdblistTracker(c, { now: () => NOW, sending: () => on });
  t.progress("movie", T("tt1"), undefined, 600, 7200, "playing");
  t.progress("movie", T("tt3"), undefined, 600, 7200, "playing");
  await settle();
  assert.deepEqual(sent.map((s) => [s.path, s.body.movie.ids.imdb]), [["/v2/scrobble/start", "tt1"], ["/v2/scrobble/stop", "tt1"], ["/v2/scrobble/start", "tt3"]]);
  on = false;
  sent.length = 0;
  await t.watched("tt1", true, "movie");
  await t.finished("movie", T("tt9"));
  t.progress("movie", T("tt9"), undefined, 600, 7200, "playing");
  await settle();
  assert.equal(sent.length, 0);
});

test("marks by hand: a film, a whole show, episodes one by one, and taken off Continue watching", async () => {
  const { c, sent } = setup((path) => (path.endsWith("/tvdb-map") ? new Response("{}", { status: 404 }) : path.startsWith("/imdb/") ? { ids: { tmdb: 5 } } : {}));
  const t = mdblistTracker(c, { now: () => NOW });
  const at = new Date(NOW).toISOString();
  await t.watched("tt1", true, "movie");
  await t.watched("tt2", false, "series");
  await t.watched("tt3", true);
  await t.episodes!("series", "tt2", [{ season: 1, episode: 1 }, { season: 1, episode: 2 }, { season: 2, episode: 1 }], true);
  await t.forget!({ type: "series", title: T("tt2"), episode: { id: "x", season: 1, episode: 3, name: "" }, posSec: 9, durSec: 99, updated: 1 });
  assert.deepEqual(writes(sent).map((s) => [s.path, s.body]), [
    ["/sync/watched", { movies: [{ ids: { imdb: "tt1" }, watched_at: at }] }],
    ["/sync/watched/remove", { shows: [{ ids: { imdb: "tt2" } }] }],
    ["/sync/watched", { movies: [{ ids: { imdb: "tt3" }, watched_at: at }], shows: [{ ids: { imdb: "tt3" }, watched_at: at }] }],
    ["/sync/watched", { shows: [{ ids: { imdb: "tt2" }, seasons: [{ number: 1, episodes: [{ number: 1, watched_at: at }, { number: 2, watched_at: at }] }, { number: 2, episodes: [{ number: 1, watched_at: at }] }] }] }],
    ["/scrobble/clear", { show: { ids: { imdb: "tt2" }, season: 1, episode: 3 }, app_name: "Secretary" }],
  ]);
});

test("the history is read once, then only when it changed, and at most every 15 minutes", async () => {
  let now = NOW;
  let watchedAt = "2026-12-01T00:00:00Z";
  const { c, sent } = setup((path, q) => {
    if (path === "/sync/last_activities") return { watched_at: watchedAt, server_time: new Date(now).toISOString() };
    if (path !== "/sync/watched") return {};
    return q.get("since")
      ? { shows: [{ show: { ids: { imdb: "tt2" }, total_aired_episodes: 2, watched_episodes: 2 } }] }
      : { movies: [{ last_watched_at: watchedAt, movie: { ids: { imdb: "tt1" } } }], episodes: [{ last_watched_at: watchedAt, episode: { season: 1, number: 1, show: { ids: { imdb: "tt2" } } } }] };
  });
  setResumeTrackers([mdblistTracker(c, { now: () => now })]);
  const asked = () => sent.splice(0).map((s) => s.path + (s.query.since ? `?${s.query.since}` : ""));
  await syncAllResume("");
  assert.deepEqual(asked(), ["/sync/last_activities", "/sync/watched"]);
  assert.deepEqual([loadWatchedIds(), [...watchedEpisodes("tt2")], [...tickedIds()]], [["tt1"], ["1:1"], ["tt1"]]);
  await syncAllResume("");
  assert.deepEqual(asked(), [], "too soon");
  now += 16 * 60_000;
  await syncAllResume("");
  assert.deepEqual(asked(), ["/sync/last_activities"], "nothing new");
  watchedAt = new Date(now + 60_000).toISOString();
  now += 16 * 60_000;
  await syncAllResume("");
  assert.deepEqual(asked(), ["/sync/last_activities", `/sync/watched?${new Date(now - 26 * 60_000).toISOString()}`]);
  assert.ok(tickedIds().has("tt2"), "every episode that aired: up to date");
});

test("My List and MDBList's watchlist are one, each title once, and a change goes to both", async () => {
  let down = true;
  const { c, sent } = setup((path) => (path === "/watchlist/items" ? { movies: [{ title: "Both", imdb_id: "tt1" }, { title: "Theirs", imdb_id: "tt2", poster: "/p.jpg", release_year: 2024 }, { title: "no id" }] } : down ? new Response("{}", { status: 503 }) : {}));
  const nuvio: string[] = [];
  setLibraryRemote({ pull: async () => [{ type: "movie", title: T("tt1"), addedAt: 5 }], apply: async (l) => (nuvio.push(...l.map((x) => (x.op === "add" ? `+${x.entry.title.id}` : `-${x.id}`))), true) });
  setLibraryBeside(mdblistWatchlist(c, { now: () => NOW, language: () => "fr" }));
  await syncLibrary();
  assert.deepEqual(loadLibrary().map((e) => [e.title.id, e.title.name, e.title.poster ?? ""]), [["tt1", "Title tt1", ""], ["tt2", "Theirs", "https://image.tmdb.org/t/p/w500/p.jpg"]]);
  assert.deepEqual([nuvio, sent[0].query.lang], [[], "fr"], "nothing is copied by itself");
  assert.equal(toggleLibrary("movie", T("tt2"), 9), false, "theirs can be taken off");
  assert.equal(toggleLibrary("series", T("tt3"), 9), true);
  toggleLibrary("anime", T("kitsu:4"), 9);
  await settle();
  assert.deepEqual(nuvio, ["-tt2", "+tt3", "+kitsu:4"]);
  sent.length = 0;
  down = false;
  await syncLibrary();
  assert.deepEqual(sent.map((s) => [s.path, s.body]), [["/watchlist/items/remove", { movies: [{ ids: { imdb: "tt2" } }], shows: [] }], ["/watchlist/items/add", { movies: [], shows: [{ ids: { imdb: "tt3" } }] }]], "kept while MDBList was down");
  assert.ok(!inLibrary("movie", "tt2"));
  setLibraryBeside(null);
  assert.ok(!loadLibrary().some((e) => e.title.id === "tt2"));
});

test("watchlist entries: a date where there is one, else MDBList's order after the rest", () => {
  const list = watchlistEntries({ movies: [{ title: "A", imdb_id: "tt1" }, { title: "B", imdb_id: "tt2" }], shows: [{ title: "C", ids: { imdb: "tt3" }, watchlist_at: "2026-01-01T00:00:00Z" }] });
  assert.deepEqual(joined([{ type: "movie", title: T("tt9"), addedAt: 5 }], list).map((e) => e.title.id), ["tt3", "tt9", "tt1", "tt2"]);
});

test("ratings are asked once a week, and there are none without a key", async () => {
  const { c, sent } = setup(() => ({ score: 80, ratings: [{ source: "imdb", value: 7.5 }] }));
  assert.deepEqual(await titleRatings("movie", "tt1", NOW), []);
  setRatings(c);
  const got = [{ source: "IMDb", value: "7.5" }, { source: "MDBList", value: "80" }];
  assert.deepEqual([await titleRatings("movie", "tt1", NOW), await titleRatings("movie", "tt1", NOW + 6 * 86_400_000), await titleRatings("movie", "kitsu:1", NOW)], [got, got, []]);
  assert.equal(sent.length, 1);
  await titleRatings("movie", "tt1", NOW + 8 * 86_400_000);
  assert.equal(sent.length, 2);
});

test("what comes back after a switch lands with the profile that asked", async () => {
  setOwner("u:1");
  const { c } = setup((path) => (path === "/sync/last_activities" ? { server_time: new Date(NOW).toISOString() } : { movies: [{ movie: { ids: { imdb: "tt1" } } }] }));
  setResumeTrackers([mdblistTracker(c, { now: () => NOW })]);
  const going = syncAllResume("");
  setOwner("u:2");
  await going;
  assert.deepEqual(loadWatchedIds(), []);
  setOwner("u:1");
  mdblistPullSoon();
  await syncAllResume("");
  setOwner(null);
});
