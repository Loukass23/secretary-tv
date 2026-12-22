import { test } from "node:test";
import assert from "node:assert/strict";
import { addSimkl } from "../src/simklside.ts";
import { type MdbSide, mdbSide, type NuvioSide, nuvioSide, plan, remember, type Resume, resumeOfMdblist, resumeOfNuvio, type SimklSide } from "../src/sync.ts";

const T = Date.parse("2026-12-01T00:00:00Z");
const N = (x: Partial<NuvioSide> = {}): NuvioSide => ({ episodes: {}, titles: {}, other: 0, ...x });
const M = (x: Partial<MdbSide> = {}): MdbSide => ({ films: {}, episodes: {}, names: {}, finished: [], renumbered: [], alias: [], ...x });
const S = (x: Partial<SimklSide> = {}): SimklSide => ({ films: {}, episodes: {}, whole: [], ...x });
const run = (x: Partial<Parameters<typeof plan>[0]> = {}) => plan({ nuvio: N(), mdblist: M(), simkl: S(), base: null, ours: {}, resume: { nuvio: [], mdblist: [] }, isAnime: () => false, now: T + 1e9, ...x });
const keys = (l: { key: string }[]) => l.map((e) => e.key);

test("each side gets what it lacks, with the real date", () => {
  const p = run({ nuvio: N({ episodes: { "tt1:1:1": T } }), mdblist: M({ episodes: { "tt2:1:1": T + 1 } }), simkl: S({ films: { tt3: T + 2 } }) });
  assert.deepEqual(p.nuvio.map((e) => [e.key, e.at]), [["tt2:1:1", T + 1]]);
  assert.deepEqual(p.mdblist.map((e) => [e.key, e.at]), [["tt1:1:1", T], ["tt3", T + 2]]);
  assert.deepEqual(keys(p.simkl), ["tt2:1:1"]);
});

test("a second run over the result writes nothing", () => {
  const p = run({ nuvio: N({ episodes: { "tt2:1:1": T }, titles: { tt3: [T, 5, 1] } }), mdblist: M({ episodes: { "tt2:1:1": T }, films: { tt3: [T, "F"] } }), simkl: S({ films: { tt3: T }, episodes: { "tt2:1:1": T } }) });
  assert.ok(Object.values(p).every((l) => l.length === 0));
});

test("what was taken away is listed, not put back", () => {
  const p = run({ nuvio: N({ episodes: { "tt1:1:1": T } }), mdblist: M({ episodes: { "tt2:1:1": T }, films: { tt5: [T, "F"] } }), base: { nuvio: ["tt1:1:1", "tt2:1:1", "tt5"], mdblist: ["tt1:1:1", "tt2:1:1", "tt5"] } });
  assert.deepEqual(p.removed.map((e) => [e.key, e.from]), [["tt2:1:1", "nuvio"], ["tt1:1:1", "mdblist"], ["tt5", "nuvio"]]);
  assert.deepEqual([p.nuvio, p.mdblist, p.ticks], [[], [], []]);
});

test("something taken away is still known as that after later syncs", () => {
  const n = N({ titles: { tt1: [T, 0, 1] } });
  const first = remember(null, n, M({ films: { tt1: [T, "F"] } }), { nuvio: [], mdblist: ["tt2"] });
  const later = remember(first, n, M(), { nuvio: [], mdblist: [] });
  assert.deepEqual(later.mdblist, ["tt2", "tt1"]);
  const p = run({ nuvio: n, base: later });
  assert.deepEqual([p.mdblist, p.removed.map((e) => [e.key, e.from])], [[], [["tt1", "mdblist"]]]);
});

test("a made-up date never leaves Nuvio, a real one does", () => {
  const titles: NuvioSide["titles"] = { tt7: [T, 1, 1], tt8: [T, 2, 1] };
  assert.deepEqual(keys(run({ nuvio: N({ titles }), ours: { tt7: T } }).mdblist), ["tt8"]);
});

test("a finished film or series is ticked, and dated again before the TV loses it", () => {
  const p = run({ nuvio: N({ titles: { tt1: [T, 100, 0], tt2: [T, 2500, 1] } }), mdblist: M({ finished: ["tt1", "tt3"], films: { tt2: [T, "F"] } }), simkl: S({ films: { tt2: T } }) });
  assert.deepEqual(keys(p.ticks), ["tt3"]);
  assert.deepEqual(keys(p.redate), ["tt2"]);
});

test("a tick of ours on a series with new episodes is pointed out", () => {
  assert.deepEqual(keys(run({ nuvio: N({ titles: { tt1: [T, 3, 0], tt2: [T, 4, 0] } }), ours: { tt1: T } }).stale), ["tt1"]);
});

test("numbers that may mean another episode are not sent", () => {
  const p = run({ nuvio: N({ episodes: { "tt1:1:1": T, "tt2:3:1": T, "tt3:0:4": T, "tt4:1:1": 0, "tt5:9:9": T, "tt6:1:48": T } }), mdblist: M({ renumbered: ["tt2", "tt6"], finished: ["tt5"], alias: ["tt6:1:48"] }), isAnime: (id) => id === "tt1" });
  assert.deepEqual(p.unsure.map((e) => [e.key, e.why]), [["tt1:1:1", "numbers"], ["tt2:3:1", "numbers"], ["tt3:0:4", "special"], ["tt4:1:1", "no-date"]]);
  assert.deepEqual(p.mdblist, []);
});

test("a series stored as a film is not sent as one", () => {
  const p = run({ nuvio: N({ titles: { tt1: [T, 1, 1] } }), resume: { nuvio: [{ key: "tt1:1:5", at: T, percent: 0, duration: 9, name: "" }], mdblist: [] } });
  assert.deepEqual([p.mdblist, p.unsure.map((e) => e.why)], [[], ["not-a-film"]]);
});

test("a show Simkl has as completed needs none of its episodes sent", () => {
  assert.deepEqual(keys(run({ mdblist: M({ episodes: { "tt1:1:1": T, "tt2:1:1": T, "tt2:1:2": 0 } }), simkl: S({ whole: ["tt1"] }) }).simkl), ["tt2:1:1"]);
});

test("what Simkl accepted once is not sent again", () => {
  assert.deepEqual(keys(run({ mdblist: M({ films: { tt1: [T, "A"], tt2: [T, "B"] } }), asked: new Set(["tt1"]) }).simkl), ["tt2"]);
  assert.deepEqual(keys(run({ mdblist: M({ films: { tt1: [T, "A"] } }), asked: new Set(["tt1"]) }).unseen), ["tt1"]);
});

test("the newest resume point wins, and one for something watched since is over", () => {
  const r = (key: string, at: number, percent = 40): Resume => ({ key, at, percent, duration: 1200, name: "" });
  const p = run({ mdblist: M({ films: { tt5: [T + 9e6, ""] } }), nuvio: N({ titles: { tt5: [T, 0, 1] } }), simkl: S({ films: { tt5: T } }), resume: { nuvio: [r("tt1", T), r("tt9", T), r("tt2", T + 9e5), r("tt5", T), r("tt6", T, 95), r("tt7", T - 60 * 864e5)], mdblist: [r("tt1", T + 9e5, 60), r("tt2", T, 10), r("tt9", T + 9e5, 40.5), { ...r("tt8", T), duration: 0 }] } });
  assert.deepEqual(keys(p.resumeNuvio), ["tt1"]);
  assert.deepEqual(keys(p.resumeMdblist), ["tt2"]);
});

test("Simkl's anime entries are placed by TheTVDB's numbers, and completed ones count as whole", () => {
  const show = (imdb: string) => ({ show: { ids: { imdb } } });
  const s = addSimkl({ films: { tt9: 1 }, episodes: {}, whole: ["tt8"] }, {
    movies: [{ status: "completed", last_watched_at: "2026-12-01T00:00:00Z", movie: { ids: { imdb: "tt1" } } }, { status: "plantowatch", movie: { ids: { imdb: "tt2" } } }],
    shows: [{ ...show("tt3"), status: "completed" }, { ...show("tt4"), status: "watching", total_episodes_count: 5, watched_episodes_count: 1, seasons: [{ number: 2, episodes: [{ number: 1, watched_at: "2026-12-01T00:00:00Z" }] }] }],
    anime: [
      { ...show("tt5"), status: "completed", mapped_tvdb_seasons: [2] },
      { ...show("tt5"), status: "watching", seasons: [{ number: 1, episodes: [{ number: 1, tvdb: { season: 3, episode: 1 } }, { number: 2 }] }] },
      { ...show("tt6"), status: "completed", anime_type: "movie" },
    ],
  });
  assert.deepEqual(s, { films: { tt9: 1, tt1: T, tt6: 0 }, episodes: { "tt4:2:1": T, "tt5:3:1": 0 }, whole: ["tt8", "tt3", "tt5:2"] });
  assert.deepEqual(keys(run({ mdblist: M({ episodes: { "tt5:2:1": T, "tt5:4:1": T } }), simkl: s }).simkl), ["tt5:4:1"]);
});

test("the services' own answers become these pictures", () => {
  const show = { title: "S", ids: { imdb: "tt1", tvdb: 7 } };
  const m = mdbSide({ movies: [], shows: [{ show: { ...show, total_aired_episodes: 1, watched_episodes: 1 } }], episodes: [{ last_watched_at: "2026-12-01T00:00:00Z", episode: { season: 1, number: 48, show, tvdb_ids: { series: 7, season: 3, episode: 1 } } }] });
  assert.deepEqual([m.episodes, m.alias, m.renumbered, m.finished], [{ "tt1:3:1": T }, ["tt1:1:48"], ["tt1"], ["tt1"]]);
  const n = nuvioSide([{ content_id: "tt1", content_type: "series", season: 1, episode: 1, watched_at: 5 }, { content_id: "tt2", content_type: "movie", watched_at: 9 }, { content_id: "kitsu:1", content_type: "series", watched_at: 1 }]);
  assert.deepEqual(n, { episodes: { "tt1:1:1": 5 }, titles: { tt2: [9, 0, 1] }, other: 1 });
  assert.equal(resumeOfNuvio([{ content_id: "tt1", content_type: "series", video_id: "x", season: 1, episode: 2, position: 50, duration: 200, last_watched: 1 }])[0].percent, 25);
  assert.deepEqual(resumeOfMdblist([{ type: "episode", progress: "12.5", updated_at: "2026-12-01T00:00:00Z", runtime: 20, show, episode: { season: 1, number: 2 } }]), [{ key: "tt1:1:2", percent: 12.5, at: T, duration: 1200, name: "S" }]);
});
