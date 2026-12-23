import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
};

const { forgetUser, isFirstOwner, kvNow, onOwner, readMine, sameOwner, setOwner, writeMine } = await import("../src/lib/owner.ts");
const { loadSettings, onSettings, saveSettings } = await import("../src/lib/settings.ts");
const { loadLibrary, setLibraryRemote, syncLibrary, toggleLibrary } = await import("../src/lib/library.ts");
const { loadAllResume, loadWatchedIds, markTitleWatched, setResumeRemote, setResumeTrackers, syncAllResume } = await import("../src/lib/resume.ts");
const { simklTracker } = await import("../src/lib/simkl.ts");
const { createAddonStore } = await import("../src/lib/addons.ts");
const { createPluginStore } = await import("@secretary/plugins");

beforeEach(() => {
  setOwner(null);
  store.clear();
  setLibraryRemote(null);
  setResumeRemote(null);
  setResumeTrackers([]);
});

test("each profile has its own, and signed out has the plain key", () => {
  writeMine("k", "nobody");
  setOwner("b:1");
  setOwner("a:1");
  writeMine("k", "a1");
  setOwner("a:2");
  assert.equal(readMine("k"), null);
  writeMine("k", "a2");
  setOwner("a:1");
  assert.equal(readMine("k"), "a1");
  setOwner(null);
  assert.equal(readMine("k"), "nobody");
});

test("the first profile takes what was there before profiles were kept apart, once", () => {
  store.set("k", JSON.stringify("old"));
  setOwner("a:2");
  assert.equal(readMine("k"), "old");
  assert.equal(store.has("k"), false, "moved, not copied");
  store.set("k", JSON.stringify("signed out"));
  assert.equal(readMine("k"), "old");
  setOwner("a:3");
  assert.equal(readMine("k"), null);
  assert.equal(isFirstOwner(), false);
});

test("an older Secretary's lists go to the profile that had them, never to another account", () => {
  store.set("sectv.nuvio.owner", JSON.stringify("a:3"));
  store.set("k", JSON.stringify("of a:3"));
  setOwner("a:1");
  assert.equal(readMine("k"), null);
  setOwner("a:3");
  assert.equal(readMine("k"), "of a:3");

  setOwner(null);
  store.clear();
  store.set("sectv.nuvio.owner", JSON.stringify("gone:1"));
  setOwner("a:1");
  assert.equal(isFirstOwner("a:1"), true);
});

test("an account that leaves takes its profiles' state with it, and no one else's", () => {
  setOwner("a:1");
  writeMine("k", 1);
  store.set("cache", JSON.stringify({ owner: "a:2", rows: [] }));
  setOwner("ab:1");
  writeMine("k", 2);
  store.set("room", "1");
  forgetUser("a");
  assert.deepEqual([...store.keys()].sort(), ["k@ab:1", "room"]);
});

test("a full TV keeps the old copy", () => {
  store.set("k", JSON.stringify("old"));
  setOwner("a:1");
  const ls = globalThis.localStorage as unknown as { setItem: (k: string, v: string) => void };
  const set = ls.setItem;
  ls.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.equal(readMine("k"), "old");
  ls.setItem = set;
  assert.equal(readMine("k"), "old");
});

test("a late answer lands with the profile that asked", () => {
  setOwner("a:1");
  const kv = kvNow();
  const still = sameOwner();
  setOwner("a:2");
  kv.set("token", "of a:1");
  assert.equal(still(), false);
  assert.equal(readMine("token"), null);
  setOwner("a:1");
  assert.equal(readMine("token"), "of a:1");
});

test("settings follow the profile at once; the room's stay", () => {
  setOwner("a:1");
  const s = loadSettings();
  saveSettings({ ...s, playback: { ...s.playback, autoSkip: true }, domotics: { ...s.domotics, cinemaAutoDim: true } });
  const seen: boolean[] = [];
  const off = onSettings((x) => seen.push(x.playback.autoSkip));
  setOwner("a:2");
  assert.deepEqual([loadSettings().playback.autoSkip, loadSettings().domotics.cinemaAutoDim], [false, true]);
  setOwner("a:1");
  assert.deepEqual(seen, [false, true]);
  off();
});

test("settings saved by an older Secretary keep the lights' for everyone", () => {
  store.set("sectv:settings:v1", JSON.stringify({ domotics: { cinemaAutoDim: true, moodBackground: false }, playback: { autoSkip: true } }));
  setOwner("a:1");
  assert.equal(loadSettings().playback.autoSkip, true);
  setOwner("a:2");
  assert.deepEqual(loadSettings().domotics, { cinemaAutoDim: true, moodBackground: false });
  assert.equal(loadSettings().playback.autoSkip, false);
});

test("a library pulled for one profile never fills another's, and what it queued is still sent for it", async () => {
  setOwner("a:1");
  toggleLibrary("movie", { id: "tt1", name: "Hers", year: "", rating: "" });
  let answer!: (v: []) => void;
  let sent = 0;
  setLibraryRemote({ pull: () => new Promise((r) => (answer = r)), apply: async () => (sent++, true) });
  const going = syncLibrary();
  setOwner("a:2");
  answer([]);
  await going;
  assert.deepEqual([loadLibrary().length, sent], [0, 0]);
  setOwner("a:1");
  assert.equal(loadLibrary().length, 1);
  const again = syncLibrary();
  answer([]);
  await again;
  assert.equal(sent, 1);
});

test("ticks and progress pulled across a switch are dropped", async () => {
  setOwner("a:1");
  markTitleWatched("tt1");
  let answer!: (v: { titles: string[]; episodes: Record<string, string[]> }) => void;
  const pushed: unknown[] = [];
  setResumeRemote({
    pull: async () => [],
    push: async (e) => (pushed.push(e), true),
    finished: async () => {},
    watched: async () => {},
    pullWatched: () => new Promise((r) => (answer = r)),
  });
  const going = syncAllResume();
  await new Promise((r) => setTimeout(r, 0));
  setOwner("a:2");
  answer({ titles: ["tt9"], episodes: {} });
  await going;
  assert.deepEqual([loadWatchedIds(), loadAllResume(), pushed], [[], [], []]);
  setOwner("a:1");
  assert.deepEqual(loadWatchedIds(), ["tt1"]);
});

test("a tracker keeps its place in the profile it was made for", async () => {
  setOwner("a:1");
  const c = { signedIn: () => true, call: async () => ({}) } as unknown as Parameters<typeof simklTracker>[0];
  const t = simklTracker(c, { now: () => 5 });
  setOwner("a:2");
  await t.watched("tt1", true, "movie").catch(() => {});
  assert.equal(readMine("sectv.simkl.lastSync"), null);
});

test("a switch swaps the addons and repositories before any is asked, and a build's own go to the first profile only", () => {
  const kv = { get: readMine, set: writeMine };
  setOwner("a:1");
  const addons = createAddonStore({ kv, fetch: async () => new Response("{}", { status: 500 }) });
  const plugins = createPluginStore({ kv, defaults: () => (isFirstOwner() ? ["https://example.com/built"] : []) });
  const off = onOwner(() => {
    addons.reload();
    plugins.reload();
  });
  addons.replace([{ url: "https://example.com/adult/manifest.json", name: "A", enabled: true, sort_order: 0 }]);
  assert.equal(plugins.get().repos.length, 1);
  setOwner("a:2");
  assert.deepEqual([addons.list().length, plugins.get().repos.length], [0, 0]);
  setOwner("a:1");
  assert.deepEqual([addons.list().length, plugins.get().repos.length], [1, 1]);
  off();
});
