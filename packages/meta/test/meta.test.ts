import { test } from "node:test";
import assert from "node:assert/strict";
import { createMeta, MAX_AGE, memoryCache, type MetaError, TMDB_API, TVDB_API } from "../src/index.ts";

type Answer = { status?: number; body?: unknown };
function world(answer: (u: URL, init: RequestInit) => Answer | undefined, { tvdbKey = "", tmdbKey = "KEY123" } = {}) {
  const clock = { t: Date.parse("2026-12-22T10:00:00Z") };
  const calls: { url: URL; init: RequestInit }[] = [];
  const f = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    calls.push({ url, init });
    const a = answer(url, init) ?? { status: 404, body: {} };
    if (a.status === 0) throw new TypeError("fetch failed");
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 });
  }) as typeof fetch;
  const now = () => clock.t;
  return { meta: createMeta({ tmdbKey, tvdbKey, cache: memoryCache(now), fetch: f, now }), calls, clock, paths: () => calls.map((c) => c.url.pathname.replace("/3", "")) };
}
const path = (u: URL) => u.href.replace(TMDB_API, "").replace(TVDB_API, "/tvdb").split("?")[0];
const film = (id: number) => ({ id, title: `Film ${id}`, poster_path: "/p.jpg", release_date: "2021-02-03", overview: "" });
const discover = { kind: "discover", type: "movie", sort: "popularity.desc", params: { with_genres: "16" } } as const;

/** 60 films over three pages; every fifth has no IMDb id, and page two repeats one of page one. */
const pages = (u: URL): Answer | undefined => {
  const p = path(u);
  const page = Number(u.searchParams.get("page"));
  if (p === "/discover/movie") return { body: { total_pages: 3, results: Array.from({ length: 20 }, (_, i) => film(page === 2 && i === 0 ? 1 : (page - 1) * 20 + i + 1)) } };
  const m = /^\/movie\/(\d+)\/external_ids$/.exec(p);
  return m ? { body: { imdb_id: Number(m[1]) % 5 === 0 ? "" : `tt000${m[1]}` } } : undefined;
};

test("rows: following pages have no title twice and no hole, though some titles have no IMDb id", async () => {
  const w = world(pages);
  const got: string[] = [];
  for (;;) {
    const r = await w.meta.row(discover, "fr", got.length);
    if (!r.length) break;
    got.push(...r.map((x) => x.id));
  }
  assert.equal(new Set(got).size, got.length);
  assert.equal(got.length, 47);
  assert.equal(got[20], "tt00027", "the first page was filled from the second");
  const first = w.calls[0].url.searchParams;
  assert.deepEqual([first.get("language"), first.get("sort_by"), first.get("with_genres"), first.get("include_adult"), first.get("api_key")], ["fr-FR", "popularity.desc", "16", "false", "KEY123"]);
  const asked = w.calls.length;
  const again = await w.meta.row(discover, "fr", 0);
  assert.equal(w.calls.length, asked, "from the cache");
  assert.deepEqual(again[0], { id: "tt0001", type: "movie", name: "Film 1", poster: "https://image.tmdb.org/t/p/w500/p.jpg", releaseInfo: "2021" }, "nothing empty is sent");
});

test("cache: fresh answers are kept, old ones serve when TMDB is down, and none past a month", async () => {
  let down = false;
  const w = world((u) => (down ? { status: 0 } : pages(u)));
  await w.meta.row(discover, "en", 0);
  const asked = w.calls.length;
  w.clock.t += 7 * 3600_000;
  down = true;
  assert.equal((await w.meta.row(discover, "en", 0)).length, 20);
  assert.ok(w.calls.length > asked, "it did try");
  w.clock.t += MAX_AGE;
  await assert.rejects(w.meta.row(discover, "en", 0), (e: MetaError) => e.status === 0 && !/KEY123/.test(e.message + e.stack));
});

test("keys: a read access token goes in a header, never in the address", async () => {
  const w = world(pages, { tmdbKey: "eyTOKEN" });
  await w.meta.row(discover, "en", 0);
  assert.ok(w.calls.every((c) => !c.url.href.includes("eyTOKEN") && (c.init.headers as Record<string, string>).authorization === "Bearer eyTOKEN"));
});

test("lists: one missing title does not take the row with it, and series stay out of film rows", async () => {
  const w = world((u) => {
    const id = path(u).replace("/find/", "");
    return id === "tt1" ? { body: { movie_results: [film(1)] } } : id === "tt2" ? { status: 500 } : id === "tt3" ? { body: { tv_results: [{ id: 3, name: "S" }] } } : { body: {} };
  });
  assert.deepEqual((await w.meta.row({ kind: "list", type: "movie", imdb: ["tt1", "tt2", "tt3", "tt4"] }, "fr", 0)).map((x) => x.id), ["tt1"]);
});

const show = { id: 7, name: "Série", overview: "", first_air_date: "2019-01-01", last_air_date: "2021-01-01", status: "Ended", seasons: [{ season_number: 0, episode_count: 1 }, { season_number: 1, episode_count: 2 }, { season_number: 2, episode_count: 1 }], external_ids: { tvdb_id: 70 },
  images: { logos: [{ file_path: "/en.png", iso_639_1: "en" }, { file_path: "/fr.png", iso_639_1: "fr" }] }, created_by: [{ name: "Creator" }] };
const ep = (s: number, e: number, name: string) => ({ season_number: s, episode_number: e, name, still_path: `/${s}${e}.jpg`, air_date: "2019-01-0" + e });
const series = (u: URL, tvdb: Record<string, unknown[]>): Answer | undefined => {
  const p = path(u);
  if (p === "/find/tt77777") return { body: { tv_results: [show] } };
  if (p === "/tv/7") return { body: u.searchParams.get("append_to_response")?.startsWith("season") ? { "season/0": { episodes: [ep(0, 1, "Spécial")] }, "season/1": { episodes: [ep(1, 1, "Un"), ep(1, 2, "Deux")] }, "season/2": { episodes: [ep(2, 1, "Autre")] } } : u.searchParams.get("language") === "en-US" ? { ...show, overview: "In English" } : show };
  if (p === "/tvdb/login") return { body: { data: { token: "T" } } };
  const m = /^\/tvdb\/series\/70\/episodes\/default\/(\w+)$/.exec(p);
  return m ? { body: { data: { episodes: tvdb[m[1]] }, links: { next: null } } } : undefined;
};

test("series page: French first, the English summary when there is none, and specials last", async () => {
  const w = world((u) => series(u, {}));
  const m = (await w.meta.title("series", "tt77777", "fr"))!;
  assert.deepEqual([m.name, m.description, m.releaseInfo, m.logo, m.director], ["Série", "In English", "2019-2021", "https://image.tmdb.org/t/p/w500/fr.png", ["Creator"]]);
  assert.deepEqual(m.videos?.map((v) => [v.id, v.title]), [["tt77777:1:1", "Un"], ["tt77777:1:2", "Deux"], ["tt77777:2:1", "Autre"], ["tt77777:0:1", "Spécial"]]);
  assert.equal(await w.meta.title("movie", "tt77777", "fr"), null, "asked as the other kind");
});

test("series page: TheTVDB numbers the episodes; TMDB's words only where both count the season alike", async () => {
  const t = (seasonNumber: number, number: number, name: string | null) => ({ seasonNumber, number, name, aired: "2019-01-01" });
  const w = world((u) => series(u, { fra: [t(1, 1, null), t(1, 2, "Le deux"), t(2, 1, null), t(2, 2, null)], eng: [t(1, 1, "One"), t(1, 2, "Two"), t(2, 1, "Three"), t(2, 2, null)] }), { tvdbKey: "TV" });
  const m = (await w.meta.title("series", "tt77777", "fr"))!;
  assert.deepEqual(m.videos?.map((v) => [v.season, v.episode, v.title]), [[1, 1, "Un"], [1, 2, "Le deux"], [2, 1, "Three"], [2, 2, "Épisode 2"]]);
  assert.equal(w.paths().filter((p) => p.endsWith("/login")).length, 1, "one sign-in for the calls that come together");
});

test("series page: TheTVDB down falls back to TMDB's episodes", async () => {
  const w = world((u) => (u.href.startsWith(TVDB_API) ? { status: 503 } : series(u, {})), { tvdbKey: "TV" });
  assert.equal((await w.meta.title("series", "tt77777", "en"))?.videos?.length, 4);
});

test("names: a number nobody has is an empty name; an outage is an error, not a name", async () => {
  const w = world((u) => (path(u) === "/company/3" ? { body: { name: "Pixar" } } : path(u) === "/company/4" ? { status: 500 } : { status: 404 }));
  assert.deepEqual([await w.meta.nameOf("company", 3), await w.meta.nameOf("collection", 9)], ["Pixar", ""]);
  await assert.rejects(w.meta.nameOf("company", 4));
});
