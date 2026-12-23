import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { createCached, memoryCache } from "@secretary/meta/src/http.ts";
import { createTmdb } from "@secretary/meta/src/tmdb.ts";
import { createIds } from "../src/ids.ts";
import { kitOf, w } from "../src/kit.ts";
import { type Preview, readFixed, titles } from "../src/lists.ts";
import { ANIME_EXTRA, rowById } from "../src/rows.ts";
import { listsOf, SETS } from "../src/sets.ts";
import { TIMELINES, UNIVERSES } from "../src/timelines.ts";
import { createHeroes } from "../scripts/pictures.ts";

const paint = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).jpeg().toBuffer();
const PICTURES: Record<string, Buffer> = { "/big.jpg": await paint(3840, 2160, "#f00"), "/hd.jpg": await paint(1920, 1080, "#0f0"), "/small.jpg": await paint(1280, 720, "#00f"), "/white.jpg": await paint(1920, 1080, "#fff") };
const bg = (name: string, likes: number, lang = "") => ({ url: `https://assets.example.com/${name}.jpg`, likes: String(likes), lang });

/** `art`: what Fanart.tv has, by path. */
function world(art: Record<string, unknown>, tmdbHas: { file_path: string; width: number }[] = []) {
  const asked: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    asked.push(u.host + u.pathname);
    const picture = PICTURES[u.pathname.replace("/t/p/original", "")];
    if (picture) return new Response(new Uint8Array(picture));
    if (u.host === "webservice.fanart.tv") return art[u.pathname] ? Response.json(art[u.pathname]) : new Response("", { status: 404 });
    const imdb = /\/find\/(tt\d+)$/.exec(u.pathname)?.[1];
    if (imdb) return Response.json(imdb.startsWith("tt9") ? { tv_results: [{ id: 9, name: imdb, first_air_date: "2001-01-01" }] } : { movie_results: [{ id: 1, title: imdb, release_date: "2001-01-01" }] });
    if (u.pathname.endsWith("/external_ids")) return Response.json({ tvdb_id: 77 });
    if (u.pathname.endsWith("/images")) return Response.json({ backdrops: tmdbHas });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const tmdb = createTmdb({ key: "k", cached: createCached(memoryCache(), Date.now), fetch: f });
  return { asked, tmdb, heroes: createHeroes({ tmdb, fanartKey: "SECRET", fetch: f }) };
}
const colour = async (b: Buffer) => { const { data } = await sharp(b).resize(1, 1).raw().toBuffer({ resolveWithObject: true }); return ["red", "green", "blue"][[...data].indexOf(Math.max(...data))]; };

test("a backdrop is Fanart.tv's without words, 4K first, at the size of the screen", async () => {
  const { heroes, asked } = world({ "/v3/movies/tt1": { movie4kbackground: [bg("hd", 99, "en"), bg("big", 1)], moviebackground: [bg("hd", 50)] } });
  const hero = (await heroes.of({ id: "tt1" }))!;
  const m = await sharp(hero.picture).metadata();
  assert.deepEqual([hero.from, m.width, m.height, m.format, await colour(hero.picture)], ["Fanart.tv", 1920, 1080, "webp", "red"]);
  await heroes.of({ id: "tt1" });
  assert.equal(asked.filter((x) => x.includes("fanart")).length, 1, "asked once");
});

test("a series is asked for by TheTVDB's number", async () => {
  const { heroes } = world({ "/v3/tv/77": { showbackground: [bg("hd", 1)] } });
  assert.equal((await heroes.of({ id: "tt9" }))?.from, "Fanart.tv");
});

test("TMDB stands in, and a picture that is too small is never enlarged", async () => {
  // Fanart.tv's is small whatever the field's name says, and so is the first of TMDB's by its true size.
  const { heroes } = world({ "/v3/movies/tt1": { moviebackground: [bg("small", 9)] } }, [{ file_path: "/small.jpg", width: 1920 }, { file_path: "/hd.jpg", width: 1920 }]);
  assert.equal((await heroes.of({ id: "tt1" }))?.from, "TMDB");
  const white = world({ "/v3/movies/tt1": { moviebackground: [bg("white", 9), bg("hd", 1)] } });
  assert.equal(await colour((await white.heroes.of({ id: "tt1" }))!.picture), "green", "nor one that glares");
  const none = world({}, [{ file_path: "/small.jpg", width: 1280 }]);
  assert.equal(await none.heroes.of({ id: "tt1" }), null);
});

test("a folder takes only a title of its list, one not used yet when it can", async () => {
  const { heroes } = world({ "/v3/movies/tt2": { moviebackground: [bg("hd", 1)] }, "/v3/movies/tt3": { moviebackground: [bg("hd", 1)] } });
  const list = ["tt1", "tt2", "tt3"].map((id): Preview => ({ id, type: "movie", name: id }));
  const used = new Set<string>();
  assert.deepEqual([(await heroes.pick(list, used))?.title.id, (await heroes.pick(list, used))?.title.id, (await heroes.pick(list, used))?.title.id], ["tt2", "tt3", "tt2"]);
  assert.equal(await heroes.pick([list[0]], used), null);
});

test("the key is in no error", async () => {
  const f = (async (input: RequestInfo | URL) => (String(input).includes("fanart") ? new Response("", { status: 401 }) : Response.json({ movie_results: [{ id: 1 }] }))) as typeof fetch;
  const heroes = createHeroes({ tmdb: createTmdb({ key: "k", cached: createCached(memoryCache(), Date.now), fetch: f }), fanartKey: "SECRET", fetch: f });
  await assert.rejects(heroes.of({ id: "tt1" }), (e: Error) => !String(e.stack).includes("SECRET") && /refuses the key/.test(e.message));
});

test("a kit has the backdrop of each folder", () => {
  const list = [{ id: "c", title: w("C"), view: "ROWS" as const, folders: [{ id: "a", title: w("A"), emoji: "x", rows: [["film.best", w("Films")]] as const }, { id: "b", title: w("B"), emoji: "x", rows: [["film.best", w("Films")]] as const }] }];
  const [c] = kitOf(list, "en", { rows: rowById, cover: () => undefined, hero: (_, f) => (f === "a" ? "$ORIGIN/art/a.webp" : undefined), addonId: "x", named: false });
  assert.deepEqual(c.folders.map((f) => f.heroBackdropUrl), ["$ORIGIN/art/a.webp", null]);
});

test("a ranking ends at its number, on whatever page that is", async () => {
  const read = async (page: number) => ({ items: Array.from({ length: 20 }, (_, i): Preview => ({ id: `tt${(page - 1) * 20 + i}`, type: "movie", name: "x" })), end: false });
  assert.equal((await titles(read, 0, 10)).length, 10);
  assert.deepEqual([(await titles(read, 25, 50)).length, (await titles(read, 50, 50)).length, (await titles(read, 25, 30)).length], [25, 0, 5]);
  for (const [id, r] of rowById) if (/\btop-\d+|^(film|show)\.top-/.test(id)) assert.ok(r.ask.kind === "tmdb" && r.ask.top && !(r.ask.tv && r.ask.film), id);
});

test("timelines keep their order, with series only where they belong", async () => {
  const { tmdb } = world({});
  const deps = { tmdb, ids: createIds([]), language: "en-US", today: "2026-12-23" };
  const imdb = ["tt3", "tt9", "tt1"];
  assert.deepEqual((await readFixed({ kind: "titles", imdb, series: true }, 1, deps)).items.map((x) => [x.id, x.type]), [["tt3", "movie"], ["tt9", "series"], ["tt1", "movie"]]);
  assert.deepEqual((await readFixed({ kind: "titles", imdb }, 1, deps)).items.map((x) => x.id), ["tt3", "tt1"]);

  const all = new Map(UNIVERSES.flatMap((u) => u.list.map((x) => [x[0], x] as const)));
  const asked = (id: string) => { const a = rowById.get(id)!.ask; assert.ok(a.kind === "titles", id); return a.imdb; };
  for (const u of TIMELINES.films) for (const id of [`film.story-${u.id}`, `film.release-${u.id}`]) assert.ok(asked(id).length > 2 && asked(id).every((x) => all.get(x)![3] === "f"), id);
  for (const [which, prefix] of [["films", "film"], ["world", "world"], ["anime", "anime"]] as const) for (const u of TIMELINES[which]) {
    const [story, release] = [asked(`${prefix}.story-${u.id}`), asked(`${prefix}.release-${u.id}`)];
    assert.deepEqual([...story].sort(), [...release].sort());
    const days = release.map((x) => all.get(x)![2]);
    assert.deepEqual(days, [...days].sort(), u.id);
    assert.equal(new Set(story).size, story.length, u.id);
  }
});

test("each profile's lists hold its rankings and timelines", () => {
  for (const set of ["films", "balanced", "general"] as const) for (const id of ["sectv:rankings", "sectv:timelines"]) assert.ok(SETS[set].some((c) => c.id === id), `${set} ${id}`);
  assert.ok(!listsOf("films").some((id) => /^(show|world|anime)\./.test(id)));
  for (const c of ANIME_EXTRA) for (const f of c.folders) for (const [id] of f.rows) assert.ok(rowById.has(id), id);
});
