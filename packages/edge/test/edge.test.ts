import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCached, memoryCache } from "@secretary/meta/src/http.ts";
import { createTmdb } from "@secretary/meta/src/tmdb.ts";
import { answer, LISTS_ID } from "../src/addon.ts";
import { fromMdblist, fromNuvio, gap } from "../src/compare.ts";
import { Home } from "../src/home.ts";
import { compact, createIds } from "../src/ids.ts";
import { forUnderSeven, KIDS, kidsKit, type Ratings } from "../src/kids.ts";
import { params, type Preview, readFixed, readPage, titles } from "../src/lists.ts";
import { createMdblist } from "../src/mdblist.ts";
import { ROWS, rowById, type TmdbAsk } from "../src/rows.ts";
import { listsOf, SET_ROWS, SETS } from "../src/sets.ts";
import { createTenants } from "../src/tenants.ts";
import worker from "../src/worker.ts";

const ids = createIds([
  [1, 101, "tt0000001", 1, 0], [2, 102, "tt0000001", 2, 0],
  // Two halves of one season: episode 1 of the second is not the season's first.
  [3, 103, "tt0000002", 3, 0], [4, 104, "tt0000002", 3, 0],
  [5, 105, "tt0000003", -1, 1],
]);

test("the id table keeps entries with an IMDb id and tells films apart", () => {
  assert.deepEqual(compact([
    { type: "TV", kitsu_id: 2, imdb_id: ["tt1234567"], themoviedb_id: { tv: 5 }, season: { tvdb: 1 } },
    { type: "MOVIE", imdb_id: "tt7654321", themoviedb_id: { movie: [3] } },
    { type: "TV", kitsu_id: 4 },
    { type: "MOVIE", kitsu_id: 6, imdb_id: "tt1111111", themoviedb_id: { movie: [7, 8] } },
  ]), [[5, 2, "tt1234567", 1, 0], [3, 0, "tt7654321", -1, 1], [0, 6, "tt1111111", -1, 1]]);
});

test("row ids are unique", () => assert.equal(rowById.size, ROWS.length + KIDS.length + SET_ROWS.length));

test("a row's genre is added to animation, and its dates are filled in", () => {
  const ask = (id: string) => rowById.get(id)!.ask as TmdbAsk;
  assert.deepEqual(params(ask("genre.action"), "movie", 2, "2026-12-22"), { with_genres: "16,28", with_original_language: "ja", include_adult: "false", sort_by: "vote_count.desc", page: 2 });
  assert.equal(params(ask("discover.upcoming"), "tv", 1, "2026-12-22")["first_air_date.gte"], "2026-12-22");
});

test("series and films come in one order, by IMDb id, asking only for the unknown ones", async () => {
  const asked: string[] = [];
  const f = (async (u: string) => {
    const { pathname } = new URL(u);
    asked.push(pathname);
    if (pathname.endsWith("/external_ids")) return Response.json({ imdb_id: pathname.includes("/77/") ? "tt0000077" : null });
    return Response.json(pathname.endsWith("/tv") ? { total_pages: 1, results: [{ id: 1, name: "Show", vote_count: 5 }, { id: 78, name: "No id", vote_count: 4 }] } : { total_pages: 3, results: [{ id: 5, title: "Film", vote_count: 9 }, { id: 77, title: "New", vote_count: 1 }] });
  }) as typeof fetch;
  const tmdb = createTmdb({ key: "k", cached: createCached(memoryCache(), Date.now), fetch: f });
  const p = await readPage(rowById.get("genre.isekai")!.ask as TmdbAsk, 1, { tmdb, ids, language: "en-US", today: "2026-12-22" });
  assert.deepEqual(p.items.map((x) => [x.id, x.type]), [["tt0000003", "movie"], ["tt0000001", "series"], ["tt0000077", "movie"]]);
  assert.equal(p.end, false);
  assert.equal(asked.filter((x) => x.endsWith("/external_ids")).length, 2);
});

test("a lookup that fails is not taken for a title without an id", async () => {
  const f = (async (u: string) => (u.includes("/external_ids") ? new Response("", { status: 500 }) : Response.json({ total_pages: 1, results: [{ id: 999, name: "X", title: "X" }] }))) as typeof fetch;
  const tmdb = createTmdb({ key: "k", cached: createCached(memoryCache(), Date.now), fetch: f });
  await assert.rejects(readPage(rowById.get("top.best-films")!.ask as TmdbAsk, 1, { tmdb, ids, language: "en-US", today: "2026-12-22" }));
});

test("paging neither repeats nor skips", async () => {
  const p = (n: number): Preview => ({ id: `tt${n}`, type: "series", name: String(n) });
  const read = async (page: number) => ({ items: Array.from({ length: 20 }, (_, i) => p(Math.floor(((page - 1) * 20 + i) / 2))), end: page === 6 });
  const all = [...(await titles(read, 0)), ...(await titles(read, 25)), ...(await titles(read, 50))];
  assert.deepEqual(all.map((x) => x.id), Array.from({ length: 60 }, (_, i) => `tt${i}`));
});

test("Kitsu rows are placed only when the entry is a whole season", () => {
  const row = (content_id: string, season: number, episode: number) => ({ content_id, content_type: "series" as const, season, episode, watched_at: 5 });
  const n = fromNuvio([row("kitsu:102", 1, 4), row("kitsu:104", 1, 1), row("tt0000009", 1, 1), { content_id: "tt0000009", content_type: "series", watched_at: 1 }], ids);
  assert.deepEqual([...n.keys.keys()], ["tt0000001:2:4", "tt0000009:1:1"]);
  assert.deepEqual(n.unplaced, ["kitsu:104:1:1"]);
  assert.deepEqual([...n.series], ["tt0000009"]);
  assert.equal(n.kitsu, 2);
});

test("MDBList episodes take TheTVDB's numbers, but not another series'", () => {
  const show = { title: "S", ids: { imdb: "tt0000009", tvdb: 7 } };
  const m = fromMdblist({
    movies: [{ last_watched_at: "2026-12-01T00:00:00Z", movie: { title: "M", ids: { imdb: "tt0000008" } } }],
    shows: [{ show: { ...show, total_aired_episodes: 2, watched_episodes: 2 } }, { show: { ids: { imdb: "tt0000007" }, total_aired_episodes: 3, watched_episodes: 2 } }],
    episodes: [
      { episode: { season: 1, number: 26, show, tvdb_ids: { series: 7, season: 2, episode: 1 } } },
      { episode: { season: 1, number: 2, show, tvdb_ids: null } },
      { episode: { season: 2, number: 5, show, tvdb_ids: { series: 8, season: 23, episode: 5 } } },
    ],
  });
  assert.deepEqual([...m.keys.keys()], ["tt0000008", "tt0000009:2:1", "tt0000009:1:2"]);
  assert.deepEqual([...m.series], ["tt0000009"]);
  assert.equal(m.renumbered, 1);
  assert.equal(m.unplaced.length, 1);
});

test("a gap is counted whole and sampled", () => {
  const g = gap(Array.from({ length: 30 }, (_, i) => String(i)), new Set(["0"]));
  assert.equal(g.count, 29);
  assert.equal(g.sample.length, 20);
});

test("MDBList is read to its last page, and an error does not show the key", async () => {
  const f = (async (u: string) => {
    const c = new URL(u).searchParams.get("cursor");
    return Response.json({ movies: [{ movie: { title: c ?? "first" } }], pagination: { next_cursor: c ? null : "two" } });
  }) as typeof fetch;
  assert.equal((await createMdblist({ key: "k", fetch: f }).watched()).movies.length, 2);
  const down = (async () => new Response("", { status: 500 })) as typeof fetch;
  await assert.rejects(createMdblist({ key: "very-secret", fetch: down }).watched(), (e: Error) => !e.message.includes("very-secret"));
});

test("the lists answer the manifest, a page and nothing else", async () => {
  const seen: unknown[] = [];
  const read = async (row: { id: string }, skip: number) => { seen.push([row.id, skip]); return []; };
  assert.equal((await answer("manifest.json", read)).status, 200);
  assert.equal((await answer("catalog/anime/genre.action/skip=25.json", read)).status, 200);
  assert.equal((await answer("catalog/anime/genre.nope.json", read)).status, 404);
  assert.deepEqual(seen, [["genre.action", 25]]);
  assert.equal((await answer("catalog/anime/genre.action.json", async () => { throw new Error("x"); })).status, 502);
});

test("the Worker keeps its private parts private", async () => {
  const asked: string[] = [];
  const env = { ADMIN_KEY: "right", ADDON_TOKEN: "token", TMDB_API_KEY: "k", ASSETS: { fetch: async () => new Response() }, HOME: { idFromName: (n: string) => n, get: () => ({ fetch: async (r: Request) => {
    const u = new URL(r.url);
    asked.push(u.pathname + u.search);
    if (u.pathname.startsWith("/admin/")) return new Response("ok");
    if (u.searchParams.get("t") !== "token") return Response.json({ error: "not found" }, { status: 404 });
    return Response.json({ items: [], end: true });
  } }) } };
  const go = async (path: string, init?: RequestInit) => (await worker.fetch(new Request(`https://edge.example${path}`, init), env)).status;
  assert.equal(await go("/admin/status"), 401);
  assert.equal(await go("/admin/tenant", { method: "POST", body: "{}", headers: { authorization: "Bearer wrong" } }), 401);
  assert.equal(await go("/admin/nuvio/start", { headers: { authorization: "Bearer right" } }), 404);
  assert.deepEqual(asked, []);
  assert.equal(await go("/admin/status", { headers: { authorization: "Bearer right" } }), 200);
  assert.equal(await go("/a/wrong/manifest.json"), 404);
  assert.equal(await go("/a/wrong/catalog/movie/top.best-films.json"), 502);
  assert.equal(await go("/a/token/manifest.json"), 200);
  assert.equal(await go("/a/token/catalog/movie/top.best-films.json?t=other"), 200);
  assert.deepEqual(asked, ["/admin/status", "/tenant?t=wrong", "/page/top.best-films/1?t=wrong", "/tenant?t=token", "/page/top.best-films/1?t=token"]);
});

test("a profile's address is kept as a hash, and a new one ends the old", async () => {
  const db = new DatabaseSync(":memory:");
  const tenants = createTenants({ exec: (q, ...a) => { const s = db.prepare(q); const rows = /^SELECT/.test(q) ? (s.all(...a) as Record<string, unknown>[]) : (s.run(...a), []); return { toArray: () => rows }; } });
  const t = { id: "link:2", token: "a".repeat(32), mdblist: "KEY", language: "fr-FR", region: "FR" };
  assert.deepEqual(await tenants.put(t), { id: "link:2", mdblist: "set", language: "fr-FR", region: "FR", kids: false, kit: "" });
  assert.equal((await tenants.byToken(t.token))?.mdblist, "KEY");
  assert.ok(!JSON.stringify(db.prepare("SELECT token FROM tenants").all()).includes(t.token));
  await tenants.put({ ...t, token: "b".repeat(32) });
  assert.equal(await tenants.byToken(t.token), undefined);
  await assert.rejects(tenants.put({ ...t, token: "short" }));
  await assert.rejects(tenants.put({ ...t, language: "french" }));
  tenants.remove("link:2");
  assert.equal(await tenants.byToken("b".repeat(32)), undefined);
});

test("a title is for under sevens only when every rating says so", () => {
  assert.ok(forUnderSeven("movie", { US: ["G"], FR: ["TP"], GB: ["U"] }));
  assert.ok(forUnderSeven("tv", { US: ["TV-Y"] }));
  for (const by of [{}, { FR: ["U"] }, { US: ["PG"] }, { US: ["G", "NR"] }, { US: ["G", "PG"] }, { US: ["G"], GB: ["U", "PG"] }, { US: ["G"], FR: ["U", "10"] }] as Ratings[]) assert.equal(forUnderSeven("movie", by), false, JSON.stringify(by));
  for (const by of [{ US: ["TV-Y7"] }, { US: ["TV-G"] }, { US: ["NR"] }, { US: ["TV-Y"], FR: ["12"] }] as Ratings[]) assert.equal(forUnderSeven("tv", by), false, JSON.stringify(by));
});

test("the children's lists check each title, and a check that fails fails the page", async () => {
  const asked: string[] = [];
  let down = false;
  const rated = (id: number, us: string[]) => ({ external_ids: { imdb_id: `tt${id}` }, release_dates: { results: [{ iso_3166_1: "US", release_dates: us.map((certification) => ({ certification })) }] } });
  const f = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    asked.push(u.pathname);
    if (u.pathname === "/3/discover/movie") return Response.json({ results: [1, 2, 3, 4].map((id) => ({ id, title: `F${id}` })), total_pages: 1 });
    if (down) return new Response("", { status: 500 });
    if (u.pathname === "/3/movie/1") return Response.json(rated(1, ["", "G"]));
    if (u.pathname === "/3/movie/2") return Response.json(rated(2, ["G", "R"]));
    if (u.pathname === "/3/movie/3") return Response.json(rated(3, []));
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const read = () => readPage(rowById.get("kids.films")!.ask as TmdbAsk, 1, { tmdb: createTmdb({ key: "k", cached: createCached(memoryCache(), Date.now), fetch: f }), ids, language: "fr-FR", today: "2026-12-23" });
  assert.deepEqual((await read()).items.map((x) => x.id), ["tt1"]);
  assert.ok(asked.length <= 45, "within what one call may ask");
  down = true;
  await assert.rejects(read());
});

test("a child's address opens the children's lists and no other", async () => {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (q: string, ...a: (string | number)[]) => { const s = db.prepare(q); const rows = /^SELECT/.test(q) ? (s.all(...a) as Record<string, unknown>[]) : (s.run(...a), []); return { toArray: () => rows }; } };
  const home = new Home({ storage: { sql } } as never, { ADMIN_KEY: "right", ADDON_TOKEN: "token", TMDB_API_KEY: "k", ASSETS: { fetch: async () => new Response() } } as never);
  const env = { ADMIN_KEY: "right", ADDON_TOKEN: "token", TMDB_API_KEY: "k", ASSETS: { fetch: async () => new Response() }, HOME: { idFromName: (n: string) => n, get: () => home } };
  const go = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://edge.example${path}`, init), env as never);
  const put = async (kids: boolean) => (await go("/admin/tenant", { method: "POST", headers: { authorization: "Bearer right" }, body: JSON.stringify({ id: "link:2", token: "c".repeat(32), language: "fr-FR", region: "FR", kids }) })).json() as Promise<{ kids: boolean }>;
  const lists = async () => ((await (await go(`/a/${"c".repeat(32)}/manifest.json`)).json()) as { catalogs: { id: string }[] }).catalogs.map((c) => c.id).filter((id) => !id.startsWith("search."));
  assert.equal((await put(true)).kids, true);
  assert.ok((await lists()).every((id) => id.startsWith("kids.")));
  // Every other list is refused before anything is asked of TMDB.
  for (const r of ROWS) assert.equal((await home.fetch(new Request(`https://home/page/${r.id}/1?t=${"c".repeat(32)}`))).status, 404, r.id);
  assert.equal((await put(false)).kids, false);
  assert.equal((await lists()).length, ROWS.length);
  const known = new Set(KIDS.map((r) => r.id));
  for (const c of kidsKit("fr", () => undefined, () => undefined, LISTS_ID)) for (const x of c.folders) for (const y of x.sources) assert.ok(known.has(y.catalogId));
});

test("a child's address has title pages, for titles that pass the same check", async () => {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (q: string, ...a: (string | number)[]) => { const s = db.prepare(q); const rows = /^SELECT/.test(q) ? (s.all(...a) as Record<string, unknown>[]) : (s.run(...a), []); return { toArray: () => rows }; } };
  const real = globalThis.fetch;
  let down = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    const id = u.pathname.split("/")[3];
    if (down) return new Response("", { status: 500 });
    if (u.pathname.startsWith("/3/find/")) return Response.json({ tv_results: [{ id: id === "tt0000011" ? 1 : 2, name: "S" }] });
    if (u.searchParams.get("append_to_response")?.includes("content_ratings")) return Response.json({ content_ratings: { results: [{ iso_3166_1: "US", rating: id === "1" ? "TV-Y" : "TV-MA" }] } });
    return Response.json({ id: Number(id), name: "S", overview: "About", seasons: [{ season_number: 1, episode_count: 1 }], "season/1": { episodes: [{ season_number: 1, episode_number: 1, name: "One" }] } });
  }) as typeof fetch;
  try {
    const home = new Home({ storage: { sql } } as never, { ADMIN_KEY: "right", ADDON_TOKEN: "token", TMDB_API_KEY: "k", ASSETS: { fetch: async () => new Response() } } as never);
    const env = { ADMIN_KEY: "right", ADDON_TOKEN: "token", TMDB_API_KEY: "k", ASSETS: { fetch: async () => new Response() }, HOME: { idFromName: (n: string) => n, get: () => home } };
    const go = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://edge.example${path}`, init), env as never);
    const kid = "d".repeat(32);
    await go("/admin/tenant", { method: "POST", headers: { authorization: "Bearer right" }, body: JSON.stringify({ id: "link:2", token: kid, language: "fr-FR", region: "FR", kids: true }) });
    const { meta } = (await (await go(`/a/${kid}/meta/series/tt0000011.json`)).json()) as { meta: { description: string; videos: { id: string }[] } };
    assert.deepEqual([meta.description, meta.videos.map((v) => v.id)], ["About", ["tt0000011:1:1"]]);
    assert.equal((await go(`/a/${kid}/meta/series/tt0000012.json`)).status, 404, "a title for adults");
    assert.equal((await go(`/a/${kid}/meta/movie/tt0000011.json`)).status, 404, "asked as the other kind");
    assert.equal((await go("/a/token/meta/series/tt0000012.json")).status, 200, "the others have every title");
    const has = async (t: string) => JSON.stringify(((await (await go(`/a/${t}/manifest.json`)).json()) as { resources: unknown }).resources).includes("meta");
    assert.deepEqual([await has(kid), await has("token")], [true, true]);
    down = true;
    assert.equal((await go(`/a/${kid}/meta/series/tt0000013.json`)).status, 502);
  } finally {
    globalThis.fetch = real;
  }
});

test("a search follows the profile's rules", async () => {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (q: string, ...a: (string | number)[]) => { const s = db.prepare(q); const rows = /^SELECT/.test(q) ? (s.all(...a) as Record<string, unknown>[]) : (s.run(...a), []); return { toArray: () => rows }; } };
  const real = globalThis.fetch;
  const asked: string[] = [];
  let down = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    const id = u.pathname.split("/")[3];
    if (down) return new Response("", { status: 500 });
    if (u.pathname.startsWith("/3/search/")) {
      asked.push(`${id} ${u.searchParams.get("query")} ${u.searchParams.get("include_adult")}`);
      return Response.json({ total_pages: 1, results: [{ id: 1, title: "One", name: "One" }, { id: 2, title: "Two", name: "Two", genre_ids: [16], original_language: "ja" }] });
    }
    if (u.pathname.endsWith("/external_ids")) return Response.json({ imdb_id: `tt000090${id}` });
    // The first is for children, the second is not.
    const us = id === "1" ? ["G", "TV-Y"] : ["R", "TV-MA"];
    return Response.json({ external_ids: { imdb_id: `tt000090${id}` }, ...(u.pathname.startsWith("/3/tv/") ? { content_ratings: { results: [{ iso_3166_1: "US", rating: us[1] }] } } : {}), release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ certification: us[0] }] }] } });
  }) as typeof fetch;
  try {
    const assets = { fetch: async () => Response.json([]) };
    const home = new Home({ storage: { sql } } as never, { ADMIN_KEY: "right", ADDON_TOKEN: "token", TMDB_API_KEY: "k", ASSETS: assets } as never);
    const env = { ADMIN_KEY: "right", ADDON_TOKEN: "token", TMDB_API_KEY: "k", ASSETS: assets, HOME: { idFromName: (n: string) => n, get: () => home } };
    const go = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://edge.example${path}`, init), env as never);
    const put = (id: string, token: string, more: object) => go("/admin/tenant", { method: "POST", headers: { authorization: "Bearer right" }, body: JSON.stringify({ id, token, language: "fr-FR", region: "FR", ...more }) });
    const [kid, films, both, general] = ["k", "f", "b", "g"].map((x) => x.repeat(32));
    await put("link:1", kid, { kids: true });
    await put("link:2", films, { kit: "films" });
    await put("link:3", both, { kit: "balanced" });
    await put("link:4", general, { kit: "general" });
    const offered = async (t: string) => ((await (await go(`/a/${t}/manifest.json`)).json()) as { catalogs: { type: string; extra: { name: string; isRequired: boolean }[] }[] }).catalogs.filter((c) => c.extra.some((e) => e.name === "search" && e.isRequired)).map((c) => c.type);
    assert.deepEqual([await offered(kid), await offered(films), await offered(both), await offered("token")], [["movie", "series"], ["movie"], ["movie", "series"], ["movie", "series"]]);
    const find = async (t: string, type: string, words = "tom%20%26%20jerry") => ((await (await go(`/a/${t}/catalog/${type}/search.${type === "movie" ? "films" : "series"}/search=${words}.json`)).json()) as { metas: { id: string }[] }).metas.map((x) => x.id);
    assert.deepEqual([await find(kid, "movie"), await find(kid, "series")], [["tt0000901"], ["tt0000901"]], "only what a child may see");
    assert.deepEqual([await find(films, "movie"), await find(films, "series")], [["tt0000901"], []], "films, and no anime");
    assert.deepEqual([await offered(general), await find(general, "movie"), await find(general, "series")], [["movie", "series"], ["tt0000901"], ["tt0000901"]], "both kinds, and no anime");
    assert.deepEqual([await find(both, "movie"), await find("token", "series")], [["tt0000901", "tt0000902"], ["tt0000901", "tt0000902"]]);
    assert.deepEqual([...new Set(asked)], ["movie tom & jerry false", "tv tom & jerry false"]);
    const before = asked.length;
    assert.deepEqual(await find(both, "movie", "%20"), []);
    assert.equal(asked.length, before, "nothing typed, nothing asked");
    assert.equal((await go("/a/wrong/catalog/movie/search.films/search=x.json")).status, 200);
    assert.deepEqual(await find("wrong", "movie", "x"), []);
    assert.equal(asked.length, before, "an unknown address asks nothing");
    down = true;
    assert.equal((await go(`/a/${kid}/catalog/movie/search.films/search=other.json`)).status, 502);
  } finally {
    globalThis.fetch = real;
  }
});

test("the sets use lists that exist, and the films set has films only", () => {
  for (const set of ["films", "balanced", "general"] as const) for (const id of listsOf(set)) assert.ok(rowById.has(id), id);
  // Only somebody's own watchlist can have anime there.
  const loose = listsOf("general").filter((id) => { const { ask } = rowById.get(id)!; return ask.kind === "tmdb" ? !ask.noAnime : ask.kind === "watchlist" || ask.kind === "watching"; });
  assert.deepEqual(loose, ["discover.watchlist"]);
  assert.ok(!/anime|crunchyroll/i.test(JSON.stringify(SETS.general)));
  assert.ok(new Set(listsOf("general").map((id) => rowById.get(id)!.type)).has("series"));
  for (const id of listsOf("films")) {
    const r = rowById.get(id)!;
    assert.equal(r.type, "movie", id);
    assert.ok(r.ask.kind !== "tmdb" || r.ask.noAnime, id);
  }
  for (const c of Object.values(SETS).flat()) assert.equal(new Set(c.folders.map((f) => f.id)).size, c.folders.length, c.id);
  const covered = new Set(Object.values(SETS).flat().flatMap((c) => c.folders.flatMap((f) => f.rows.map(([id]) => id))));
  assert.deepEqual(SET_ROWS.filter((r) => !r.home && !covered.has(r.id)).map((r) => r.id), [], "no list without a folder");
});

test("anime is left out by its language and by the table, and a director's films are only those directed", async () => {
  const f = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    const film = (id: number, more = {}) => ({ id, title: `F${id}`, release_date: "2020-01-01", vote_count: 100, ...more });
    if (u.pathname === "/3/discover/movie") return Response.json({ results: [film(1), film(2, { genre_ids: [16], original_language: "ja" }), film(3), film(4, { title: "무한도전" }), film(5, { genre_ids: [16], original_language: "en" })], total_pages: 1 });
    if (u.pathname.startsWith("/3/person/")) return Response.json({ crew: [film(1, { job: "Producer" }), film(6, { job: "Director" }), film(7, { job: "Director", release_date: "2030-01-01" }), film(8, { job: "Director", vote_count: 900 })] });
    if (u.pathname.startsWith("/3/collection/")) return Response.json({ parts: [film(11, { release_date: "2010-01-01" }), film(10, { release_date: "2001-01-01" }), film(12, { release_date: "" })] });
    return Response.json({ imdb_id: `tt${u.pathname.split("/")[3]}` });
  }) as typeof fetch;
  const deps = { tmdb: createTmdb({ key: "k", cached: createCached(memoryCache(), Date.now), fetch: f }), ids: { ...ids, tmdb: () => undefined, isAnime: (id: string) => id === "tt3" }, language: "fr-FR", today: "2026-12-23" };
  assert.deepEqual((await readPage(rowById.get("film.action")!.ask as TmdbAsk, 1, deps)).items.map((x) => x.id), ["tt1", "tt5"]);
  assert.deepEqual((await readFixed({ kind: "director", id: 9 }, 1, deps)).items.map((x) => x.id), ["tt8", "tt6"]);
  assert.deepEqual((await readFixed({ kind: "saga", id: 9 }, 1, deps)).items.map((x) => x.id), ["tt10", "tt11"]);
});
