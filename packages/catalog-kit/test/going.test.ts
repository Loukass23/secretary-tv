import { test } from "node:test";
import assert from "node:assert/strict";
import { stageOf, toItems, watchedDates } from "@secretary/nuvio";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const { continueWatching, findNext, nextUnwatched, settle } = await import("../src/lib/going.ts");
const { loadWatchedIds, markEpisodesWatched, markTitleWatched, nextAirs, saveProgress, setCaughtUp, setResumeRemote, setResumeTrackers, syncAllResume, tickedIds, watchedEpisodes } = await import("../src/lib/resume.ts");
type Entry = Parameters<typeof settle>[0];
type Marks = Parameters<typeof settle>[1];

const title = (id: string) => ({ id, name: `Title ${id}`, year: "2024", rating: "7" });
const v = (season: number, episode: number, released?: string) => ({ id: `x:${season}:${episode}`, season, episode, name: `E${episode}`, released });
const film = (id: string, posSec: number, durSec = 7200, updated = 1000): Entry => ({ type: "movie", title: title(id), posSec, durSec, updated });
const show = (id: string, ep: ReturnType<typeof v>, posSec: number, durSec = 1440, updated = 1000): Entry => ({ type: "series", title: title(id), episode: ep, posSec, durSec, updated });
const marks = (films: Record<string, number | null> = {}, eps: Record<string, Record<string, number | null>> = {}): Marks => ({
  film: (id) => films[id],
  episode: (id, e) => eps[id]?.[`${e.season}:${e.episode}`],
  episodes: (id) => new Set(Object.keys(eps[id] ?? {})),
});
const none = marks();
const reset = () => {
  store.clear();
  setResumeRemote(null);
  setResumeTrackers([]);
};
const quiet = () => new Promise((r) => setTimeout(r, 5));

test("hardly begun, under way, as good as over: by the length of it", () => {
  const at = (min: number, of: number) => stageOf(min * 60, of * 60);
  assert.deepEqual([at(3, 120), at(4, 120), at(107, 120), at(108, 120)], ["barely", "going", "going", "done"], "a film: 3% to 90%");
  assert.deepEqual([at(2, 24), at(2.5, 24), at(21, 24), at(22, 24)], ["barely", "going", "going", "done"], "an episode: a tenth at most");
  assert.deepEqual([at(0.4, 5), at(0.6, 5), at(4.6, 5)], ["barely", "going", "done"], "a short one");
  assert.deepEqual([stageOf(100, 0), stageOf(200, 0)], ["barely", "going"], "its length not known");
});

test("a film shows while it is under way and not watched since", () => {
  assert.equal(settle(film("a", 30), none), null);
  assert.equal(settle(film("a", 0), none), null);
  assert.equal(settle(film("a", 6800), none), null);
  const e = film("a", 3000);
  assert.equal(settle(e, none), e);
  assert.equal(settle(e, marks({ a: 2000 })), null, "watched after");
  assert.equal(settle(e, marks({ a: null })), null, "watched, nobody knows when");
  assert.equal(settle(e, marks({ a: 500 })), e, "watched before: seen again now");
});

test("a show goes on with its next episode, and a glance at one does not count", () => {
  const seen = marks({}, { s: { "1:1": 500 } });
  assert.equal(settle(show("s", v(1, 2), 1350), none), "next", "over");
  assert.equal(settle(show("s", v(1, 1), 600, 1440, 400), seen), "next", "watched since");
  const under = show("s", v(1, 2), 600);
  assert.equal(settle(under, none), under);
  const put = show("s", v(1, 2), 0, 0);
  assert.equal(settle(put, none), put, "the next one at 0:00 stays");
  assert.equal(settle(show("s", v(1, 1), 0, 0), none), null, "the first one at 0:00 was never begun");
  assert.equal(settle(show("s", v(1, 1), 40), none), null);
  assert.deepEqual(settle(show("s", v(1, 2), 40), seen), { ...show("s", v(1, 2), 40), posSec: 0, durSec: 0 }, "begun before: from its start");
});

test("the next episode skips what is watched, by number, and stops at what has not aired", () => {
  const all = [v(1, 1), v(1, 2), v(1, 3), v(2, 1, "2099-01-01")];
  assert.equal(nextUnwatched(all, { season: 1, episode: 1 }, new Set(["1:2"]))?.id, "x:1:3");
  assert.equal(nextUnwatched(all, { season: 1, episode: 3 }, new Set()), null);
  assert.equal(nextUnwatched(all, { season: 7, episode: 1 }, new Set()), null, "not on the list");
  assert.equal(nextAirs(all, Date.parse("2026-12-25")), Date.parse("2099-01-01"));
});

test("Nuvio's rows: a glance at another episode does not hide the one under way", () => {
  const row = (episode: number, position: number, last_watched: number) => ({ content_id: "tt1", content_type: "series" as const, video_id: `tt1:1:${episode}`, season: 1, episode, position, duration: 1_440_000, last_watched });
  assert.equal(toItems([row(3, 700_000, 10), row(1, 20_000, 20)])[0].episode?.episode, 3);
  assert.equal(toItems([row(1, 20_000, 20), row(3, 700_000, 10)])[0].episode?.episode, 3);
  assert.equal(toItems([row(3, 700_000, 10), row(4, 0, 20)])[0].episode?.episode, 4, "0:00 is the next one, put there");
  const w = (extra: object) => ({ content_id: "tt1", content_type: "series" as const, watched_at: 5, ...extra });
  assert.deepEqual(watchedDates([w({}), w({ season: 1, episode: 2 }), w({ content_id: "tt2", content_type: "movie" })]), { "tt1|1:2": 5, tt2: 5 }, "a whole show's tick has no date");
});

test("a glance is not saved, and leaves what was there", () => {
  reset();
  assert.equal(saveProgress("movie", title("tt1"), undefined, 40, 7200), false);
  assert.deepEqual(continueWatching(), []);
  saveProgress("series", title("tt2"), v(1, 4), 700, 1440);
  saveProgress("series", title("tt2"), v(1, 5), 30, 1440);
  assert.deepEqual(continueWatching().map((e) => [e.title.id, e.episode?.episode, e.posSec]), [["tt2", 4, 700]]);
});

test("leaving in the last tenth, or once the credits run, is having watched it; said once", async () => {
  reset();
  const said: string[] = [];
  setResumeRemote({
    pull: async () => null,
    push: async (l) => (said.push(`push ${l.map((e) => e.episode?.episode)}`), true),
    finished: async (_t, t, e) => void said.push(`finished ${t.id}${e ? `:${e.episode}` : ""}`),
    watched: async () => {},
    pullWatched: async () => null,
  });
  saveProgress("movie", title("tt1"), undefined, 6700, 7200);
  assert.equal(continueWatching().length, 0, "as good as over");
  assert.deepEqual(loadWatchedIds(), [], "still playing: not watched yet");
  assert.equal(saveProgress("movie", title("tt1"), undefined, 6700, 7200, null, { leaving: true }), true);
  assert.deepEqual(loadWatchedIds(), ["tt1"]);
  assert.equal(saveProgress("series", title("tt2"), v(1, 1), 1200, 1440, v(1, 2), { leaving: true, creditsSec: 1190 }), true);
  for (const pos of [1390, 1400, 1440]) saveProgress("series", title("tt2"), v(1, 1), pos, 1440, v(1, 2));
  await quiet();
  assert.deepEqual(said.filter((s) => s.startsWith("finished")), ["finished tt1", "finished tt2:1"]);
  assert.deepEqual(continueWatching().map((e) => [e.title.id, e.episode?.episode, e.posSec]), [["tt2", 2, 0]]);
  // Seen again: under way, then finished again.
  saveProgress("movie", title("tt1"), undefined, 3000, 7200);
  assert.deepEqual(continueWatching().map((e) => e.title.id), ["tt1", "tt2"]);
  saveProgress("movie", title("tt1"), undefined, 7190, 7200);
  await quiet();
  assert.equal(said.filter((s) => s === "finished tt1").length, 2);
});

test("marked watched by hand, a title leaves Continue watching here and on Nuvio", async () => {
  reset();
  const said: string[] = [];
  setResumeRemote({
    pull: async () => null,
    push: async () => true,
    finished: async () => {},
    watched: async (id, on, type) => void said.push(`watched ${id} ${on} ${type}`),
    forget: async (id) => (said.push(`forget ${id}`), true),
    pullWatched: async () => null,
  });
  saveProgress("series", title("tt1"), v(1, 4), 700, 1440);
  markTitleWatched("tt1", true, "series");
  await quiet();
  assert.deepEqual([continueWatching(), said], [[], ["watched tt1 true series", "forget tt1"]]);
});

test("an episode watched elsewhere: the next one is looked up once, and shows", async () => {
  reset();
  const from = (updated: number): Entry[] => [show("tt1", v(1, 1), 700, 1440, updated), show("tt2", v(1, 3), 1400, 1440, updated), film("tt3", 3000, 7200, updated - 1)];
  let pulls = 0;
  const now = Date.now();
  setResumeRemote({
    pull: async () => from(now - 60_000),
    push: async () => true,
    finished: async () => {},
    watched: async () => {},
    pullWatched: async () => (pulls++, { titles: ["tt3"], episodes: { tt1: ["1:1", "1:2"] }, dates: { "tt1|1:1": now, tt3: now - 90_000 } }),
  });
  await syncAllResume();
  await syncAllResume();
  assert.equal(pulls, 1, "the whole history is not read at every return");
  assert.deepEqual(continueWatching().map((e) => e.title.id), ["tt3"], "the film was watched before this play");
  let asked = 0;
  const videos = async (_t: string, id: string) => (asked++, id === "tt1" ? [v(1, 1), v(1, 2), v(1, 3)] : [v(1, 3), v(1, 4, "2099-01-01")]);
  assert.equal(await findNext(videos), true);
  assert.deepEqual(continueWatching().map((e) => [e.title.id, e.episode?.episode ?? 0, e.posSec]), [["tt1", 3, 0], ["tt3", 0, 3000]]);
  assert.equal(await findNext(videos), false);
  assert.equal(asked, 2, "what is known is not asked again");
  assert.ok(tickedIds().has("tt2"), "up to date");
  assert.ok(!tickedIds(Date.parse("2099-01-02")).has("tt2"), "until its next episode airs");
  markEpisodesWatched("tt1", [v(1, 3)]);
  assert.deepEqual(continueWatching().map((e) => e.title.id), ["tt3"], "and that one watched, it moves on again");
});

test("episode marks are read again when they change, and are each profile's own", async () => {
  const { setOwner } = await import("../src/lib/owner.ts");
  reset();
  setOwner("u:1");
  markEpisodesWatched("tt1", [v(1, 1)]);
  assert.deepEqual([...watchedEpisodes("tt1")], ["1:1"]);
  markEpisodesWatched("tt1", [v(1, 2)]);
  assert.deepEqual([...watchedEpisodes("tt1")], ["1:1", "1:2"]);
  setOwner("u:2");
  assert.deepEqual([...watchedEpisodes("tt1")], []);
  setOwner("u:1");
  markEpisodesWatched("tt1", [v(1, 1)], false);
  assert.deepEqual([...watchedEpisodes("tt1")], ["1:2"]);
  setOwner(null);
});

test("the last episode there is leaves the show caught up, not watched for good", () => {
  reset();
  saveProgress("series", title("tt1"), v(1, 3), 1430, 1440, null);
  assert.deepEqual([loadWatchedIds(), [...tickedIds()], [...watchedEpisodes("tt1")]], [[], ["tt1"], ["1:3"]]);
  assert.equal(setCaughtUp("tt1", true, 5), false, "the date alone changes no poster");
  assert.equal(tickedIds(6).has("tt1"), false);
});
