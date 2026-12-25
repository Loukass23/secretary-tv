import { test } from "node:test";
import assert from "node:assert/strict";
import { createMdblist, mdbMarks, type MdbMap, MdblistError, numberingOf, ratingsOf, toTmdb } from "../src/index.ts";

function server(answer: (path: string, url: URL) => Response) {
  const asked: { path: string; query: URLSearchParams; body?: unknown }[] = [];
  const f = (async (u: string, init: RequestInit = {}) => {
    const url = new URL(u);
    asked.push({ path: url.pathname, query: url.searchParams, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return answer(url.pathname, url);
  }) as typeof fetch;
  return { asked, f };
}

test("over the limit, nothing is asked until the time MDBList gave is up", async () => {
  let now = 0;
  let open = false;
  const { asked, f } = server(() => (open ? Response.json({ username: "me" }) : new Response("{}", { status: 429, headers: { "Retry-After": "120" } })));
  const c = createMdblist({ key: "very-secret", fetch: f, now: () => now });
  const refused = (e: Error) => e instanceof MdblistError && e.status === 429 && !e.message.includes("very-secret");
  await assert.rejects(c.user(), refused);
  open = true;
  now = 119_000;
  await assert.rejects(c.user(), refused);
  assert.equal(asked.length, 1, "it was not asked again");
  now = 120_000;
  assert.equal((await c.user()).username, "me");
});

test("a scrobble carries the mark it counts from; a show both number alike has no map", async () => {
  const { asked, f } = server((path) => (path.endsWith("tvdb-map") ? new Response("{}", { status: 404 }) : Response.json({})));
  const c = createMdblist({ key: "k", fetch: f });
  await c.scrobble("stop", { movie: { ids: { imdb: "tt1" } }, progress: 92 }, 90);
  assert.deepEqual([asked[0].path, asked[0].query.get("min_progress"), asked[0].body], ["/v2/scrobble/stop", "90", { movie: { ids: { imdb: "tt1" } }, progress: 92 }]);
  assert.equal(await c.tvdbMap(5), null);
  const down = createMdblist({ key: "k", fetch: server(() => new Response("{}", { status: 500 })).f });
  await assert.rejects(down.tvdbMap(5), "not known is not the same as alike");
});

/** TheTVDB has two seasons of three, TMDB one of six; the last special is TheTVDB's alone. */
const SPLIT: MdbMap = {
  episodes: [1, 2, 3, 4, 5, 6].map((n) => ({ season: n < 4 ? 1 : 2, episode: n < 4 ? n : n - 3, tmdb_season: 1, tmdb_episode: n })),
  tvdb_only: [{ season: 2, episode: 4 }],
};
const run = (season: number, n: number) => Array.from({ length: n }, (_, i) => ({ season, episode: i + 1 }));

test("whose numbers a title page has is told by its own list of episodes", () => {
  assert.equal(numberingOf([...run(1, 3), ...run(2, 3)], SPLIT), "tvdb");
  assert.equal(numberingOf(run(1, 6), SPLIT), "tmdb");
  assert.equal(numberingOf(run(1, 3), SPLIT), null, "the first season alone does not tell");
});

test("an episode goes by TMDB's number, and one that cannot be placed for certain does not go", () => {
  const tvdb = [...run(1, 3), ...run(2, 4)];
  assert.deepEqual(toTmdb({ season: 2, episode: 2 }, SPLIT, tvdb), [{ season: 1, episode: 5 }]);
  assert.deepEqual(toTmdb({ season: 2, episode: 4 }, SPLIT, tvdb), [], "TMDB has no such episode");
  assert.deepEqual(toTmdb({ season: 1, episode: 5 }, SPLIT, run(1, 6)), [{ season: 1, episode: 5 }]);
  assert.deepEqual(toTmdb({ season: 1, episode: 2 }, SPLIT, run(1, 3)), [{ season: 1, episode: 2 }], "both call it that");
  assert.deepEqual(toTmdb({ season: 2, episode: 1 }, SPLIT, []), [], "nobody knows whose number it is");
  assert.deepEqual(toTmdb({ season: 0, episode: 1 }, SPLIT, tvdb), [], "a special");
  assert.deepEqual(toTmdb({ season: 0, episode: 1 }, null, []), [{ season: 0, episode: 1 }], "numbered alike everywhere");
  const odd: MdbMap = { episodes: [{ season: 1, episode: 1, tmdb_season: 1, tmdb_episode: 1, spans: 2 }, { season: 2, episode: 1, tmdb_season: 1, tmdb_episode: 1, show_tmdb: 77 }] };
  assert.deepEqual(toTmdb({ season: 1, episode: 1 }, odd, [...run(1, 1), ...run(2, 1)]), [{ season: 1, episode: 1 }, { season: 1, episode: 2 }]);
  assert.deepEqual(toTmdb({ season: 2, episode: 1 }, odd, [...run(1, 1), ...run(2, 1)]), [{ season: 1, episode: 1, show: 77 }]);
});

test("the history as the TV keeps it", () => {
  const show = (imdb: string, total: number | null, watched: number | null) => ({ show: { title: imdb, ids: { imdb }, total_aired_episodes: total, watched_episodes: watched } });
  const m = mdbMarks({
    movies: [{ last_watched_at: "2026-01-02T00:00:00Z", movie: { title: "F", ids: { imdb: "tt1" } } }, { movie: { title: "no id" } }],
    shows: [show("tt2", 3, 3), show("tt3", 9, 1), show("tt4", null, null)],
    episodes: [{ last_watched_at: "2026-01-03T00:00:00Z", episode: { season: 1, number: 5, show: { title: "S", ids: { imdb: "tt3" } }, tvdb_ids: { season: 2, episode: 2 } } }],
  });
  assert.deepEqual(m, {
    titles: ["tt1"], episodes: { tt3: ["2:2"] }, caughtUp: ["tt2"], behind: ["tt3"],
    dates: { tt1: Date.parse("2026-01-02T00:00:00Z"), "tt3|2:2": Date.parse("2026-01-03T00:00:00Z") },
  });
});

test("ratings by name, each as its source writes it, and nothing for those without", () => {
  const ratings = [{ source: "letterboxd", value: 4.17 }, { source: "imdb", value: 8 }, { source: "tomatoes", value: 93 }, { source: "metacritic", value: null }, { source: "trakt", value: 80 }, null];
  assert.deepEqual(ratingsOf({ score: 86, ratings }).map((r) => `${r.source} ${r.value}`), ["IMDb 8.0", "Rotten Tomatoes 93%", "Letterboxd 4.2", "MDBList 86"]);
  assert.deepEqual(ratingsOf({ score: 0, ratings: "none" }), []);
});
