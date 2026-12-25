import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createUpdates, parseRelease, type UpdateDeps } from "../src/updates.ts";
import { SETUP } from "../setup.ts";
// @ts-expect-error plain .mjs without types
import { newest, nextVersion } from "../../tv-kit/scripts/version.mjs";
// @ts-expect-error plain .mjs without types
import { describe, RELEASES, whatsNew } from "../../tv-kit/scripts/release.mjs";
// @ts-expect-error plain .mjs without types
import { problems, secrets } from "../../tv-kit/scripts/check-release.mjs";
import { tizenHtml } from "../../tv-kit/src/vite.ts";

const SOURCE: string = RELEASES;
const memory = (start: Record<string, string> = {}, limit = Infinity) => {
  const m = new Map(Object.entries(start));
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem(k: string, v: string) {
      if (v.length > limit) throw new Error("QuotaExceededError");
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
  };
};

const pageFile = (build: number) => ({ name: "secretary-1.2.0-samsung.json", bytes: Buffer.from(JSON.stringify({ version: "1.2.0", build, needs: 1, js: "console.log('é')", css: "a{}" })) });
const release = (build = 200, shell = 1) =>
  describe({ version: "1.2.0", build, notes: ["Faster start"], apk: { name: "secretary-1.2.0-android.apk", bytes: Buffer.from("apk") }, page: pageFile(build), shell });

/** GitHub as a TV sees it: `latest.json` and the files it names. */
const github = (latest: unknown, files: Record<string, Buffer> = {}) =>
  (async (url: string) => {
    if (url === `${SOURCE}/latest/download/latest.json`) return latest === null ? new Response("", { status: 404 }) : Response.json(latest);
    return files[url] ? new Response(new Uint8Array(files[url])) : new Response("", { status: 404 });
  }) as unknown as typeof fetch;

function tv(over: Partial<UpdateDeps> = {}) {
  let restarts = 0;
  const store = memory();
  const r = release();
  const deps: UpdateDeps = {
    version: "1.1.0",
    build: 100,
    source: SOURCE,
    store,
    fetch: github(r, { [r.page.url]: pageFile(200).bytes }),
    now: () => 1_000_000_000,
    own: { build: 100, shell: 1 },
    android: null,
    restart: () => void restarts++,
    ...over,
  };
  return { u: createUpdates(deps), store: deps.store as ReturnType<typeof memory>, r, restarts: () => restarts };
}

test("versions: the newest tag counts, by number and not by text", () => {
  assert.deepEqual(newest(["v0.9.0", "v0.10.0", "nightly", "v0.2.11"]), [0, 10, 0]);
  assert.equal(newest(["nightly"]), null);
  assert.equal(nextVersion([], "minor"), "0.1.0");
  assert.equal(nextVersion(["v1.4.2"], "patch"), "1.4.3");
  assert.equal(nextVersion(["v1.4.2"], "minor"), "1.5.0");
  assert.equal(nextVersion(["v1.4.2"], "major"), "2.0.0");
  assert.throws(() => nextVersion([], "big"), /not major/);
});

test("what is new: the words given, else the pull requests' titles without the ones made from a branch", () => {
  assert.deepEqual(whatsNew("- One\n\n* Two | Three", ["Four"]), ["One", "Two", "Three"]);
  assert.deepEqual(whatsNew("", ["Read YouTube without an account", "Claude/tv language"]), ["Read YouTube without an account"]);
  assert.equal(whatsNew("", Array.from({ length: 20 }, (_, i) => `Change ${i}`)).length, 8);
});

test("latest.json says what a TV needs, and nothing from another address is taken from it", () => {
  const r = release();
  assert.equal(r.android.url, `${SOURCE}/download/v1.2.0/secretary-1.2.0-android.apk`);
  assert.equal(r.android.sha256, createHash("sha256").update("apk").digest("hex"));
  assert.deepEqual(parseRelease(r, SOURCE), r);
  for (const url of ["https://example.com/a.apk", `${SOURCE}/download/../../x.apk`, "http://github.com/Loukass23/secretary-tv/releases/download/a.apk"])
    assert.equal(parseRelease({ ...r, android: { ...r.android, url } }, SOURCE)!.android, null, url);
  assert.equal(parseRelease({ ...r, page: { ...r.page, sha256: "abc" } }, SOURCE)!.page, null);
  for (const bad of [null, "x", {}, { ...r, version: "1.2" }, { ...r, build: "200" }]) assert.equal(parseRelease(bad, SOURCE), null);
});

test("a newer release is offered; the same, an older one or none is not", async () => {
  for (const [latest, offered] of [[release(200), true], [release(100), false], [release(50), false], [null, false]] as const) {
    const { u, store } = tv({ fetch: github(latest) });
    assert.ok(u.due());
    await u.check();
    assert.equal(u.state().offer !== null, offered);
    assert.ok(!u.due(), "asked again a day later");
    // The next start knows it without asking.
    assert.equal(tv({ store, fetch: github(null) }).u.state().offer !== null, offered);
  }
});

test("no answer is said, asks again later, and keeps what was known", async () => {
  const known = tv();
  await known.u.check();
  const { u } = tv({ store: known.store, now: () => 2_000_000_000, fetch: (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch });
  await u.check();
  assert.deepEqual(u.state().now, { phase: "failed", why: "network" });
  assert.ok(u.due());
  assert.equal(u.state().offer?.version, "1.2.0");
});

test("Samsung: the page is checked, kept whole, and started by a restart", async () => {
  const { u, store, restarts } = tv();
  await u.check();
  const seen: string[] = [];
  u.subscribe(() => seen.push(u.state().now.phase));
  await u.install();
  assert.deepEqual([seen[0], seen.at(-1)], ["loading", "restart"]);
  assert.equal(store.getItem("sectv.page.js"), "console.log('é')");
  assert.deepEqual(JSON.parse(store.getItem("sectv.page")!), { version: "1.2.0", build: 200, needs: 1, js: 16, css: 3, starts: 0 });
  await u.install();
  assert.equal(restarts(), 1);
  u.goBack();
  assert.equal(store.getItem("sectv.page.js"), null);
  assert.equal(restarts(), 2);
});

test("Samsung: a damaged download, no room, or a package too old installs nothing", async () => {
  const r = release();
  const other = Buffer.from(pageFile(200).bytes);
  other[other.length - 3] ^= 1;
  for (const [over, why] of [
    [{ fetch: github(r, { [r.page.url]: other }) }, "damaged"],
    [{ fetch: github(r, { [r.page.url]: Buffer.from("short") }) }, "network"],
    [{ fetch: github(r) }, "network"],
    [{ store: memory({}, 10_000) }, null],
  ] as const) {
    const { u, store } = tv(over);
    await u.check();
    await u.install();
    if (why) assert.deepEqual(u.state().now, { phase: "failed", why });
    assert.equal(store.getItem("sectv.page") !== null, !why);
  }
  const full = tv({ store: { ...memory(), setItem(k: string) { if (k.startsWith("sectv.page")) throw new Error("QuotaExceededError"); } } as never });
  await full.u.check();
  await full.u.install();
  assert.deepEqual(full.u.state().now, { phase: "failed", why: "room" });

  for (const own of [null, { build: 100, shell: 0 }]) {
    const { u, store } = tv({ own });
    await u.check();
    assert.ok(u.state().byComputer);
    await u.install();
    assert.equal(store.getItem("sectv.page"), null);
  }
});

test("Android: the APK is handed to the shell, whose words are followed", async () => {
  const sent: unknown[] = [];
  const { u, r } = tv({ own: null, android: { install: (f) => void sent.push(f) } });
  await u.check();
  assert.ok(!u.state().byComputer);
  await u.install();
  assert.deepEqual(sent, [r.android]);
  await u.install();
  assert.equal(sent.length, 1, "one at a time");
  u.heard({ state: "loading", part: 0.5 });
  assert.deepEqual(u.state().now, { phase: "loading", part: 0.5 });
  u.heard({ state: "failed", why: "something new" });
  assert.deepEqual(u.state().now, { phase: "failed", why: "refused" });
});

test("a page that did not start is offered again with a word on it, and one that runs can be left", async () => {
  const { u, store } = tv();
  await u.check();
  await u.install();
  assert.ok(!u.state().gaveUp && !u.state().swapped);
  // Started twice without a first screen (page.js).
  store.setItem("sectv.page", JSON.stringify({ ...JSON.parse(store.getItem("sectv.page")!), starts: 2 }));
  assert.ok(tv({ store }).u.state().gaveUp);
  const running = tv({ store, build: 200 }).u;
  assert.deepEqual([running.state().swapped, running.state().offer], [true, null]);
  // A package installed from the computer since then is newer: the page's room is given back.
  tv({ store, build: 300, own: { build: 300, shell: 1 } }).u.tidy();
  assert.equal(store.getItem("sectv.page.js"), null);
});

// --- the scripts in <head> (tv-kit/tizen), as a build writes them -----------------------------------------------------

const names = Object.keys(SETUP);
const carried = (over: Record<string, string> = {}) => ({ ...Object.fromEntries(names.map((n) => [n, ""])), ...over });
const HTML = '<html>\n<head>\n  <script type="module" crossorigin src="./assets/index.js"></script>\n  <link rel="stylesheet" crossorigin href="./assets/style.css">\n</head></html>';
const build = (keys: Record<string, string> | null, number = 100, shell = 1) =>
  (tizenHtml("tizen", { names, carried: keys, build: number, shell }).transformIndexHtml as unknown as { handler(s: string): string }).handler(HTML);

/** Runs the page's own scripts (not the watchdog) and returns what they left. */
function start(html: string, store: ReturnType<typeof memory>) {
  const scripts = [...html.matchAll(/<script>\n([\s\S]*?)\n?<\/script>/g)].map((m) => m[1]);
  const written: string[] = [];
  const styles: string[] = [];
  let reloads = 0;
  const window: Record<string, any> = {};
  const context = {
    window,
    localStorage: store,
    Blob: class { parts: string[]; constructor(parts: string[]) { this.parts = parts; } },
    URL: { createObjectURL: (b: { parts: string[] }) => `blob:${b.parts[0]}` },
    location: { reload: () => void reloads++ },
    document: { write: (s: string) => void written.push(s), createElement: () => ({ textContent: "" }), head: { appendChild: (e: { textContent: string }) => void styles.push(e.textContent) } },
  };
  for (const s of scripts.filter((x) => !x.includes("TIMEOUT_MS"))) runInNewContext(s, context);
  return { window, written: written.join(""), styles, reloads: () => reloads };
}

test("keys: a build of the owner's own keeps them on the TV, and a released one after it reads them", () => {
  const store = memory();
  const own = start(build(carried({ __TMDB_API_KEY__: "k1</script>", __PARTY_URL__: "https://example.com" })), store);
  assert.equal(own.window.__sectvSetup.__TMDB_API_KEY__, "k1</script>");
  const released = start(build(null), store);
  assert.deepEqual({ ...released.window.__sectvSetup }, { ...own.window.__sectvSetup });
  // A key taken out of the owner's files is gone from the TV with the next build.
  start(build(carried()), store);
  assert.equal(start(build(null), store).window.__sectvSetup.__TMDB_API_KEY__, "");
  // A TV that never had any, or whose storage is broken: every name is there, and empty.
  for (const s of [memory(), memory({ "sectv.setup": "{" }), memory({ "sectv.setup": '{"__TMDB_API_KEY__":5}' })])
    assert.deepEqual([...new Set(Object.values(start(build(null), s).window.__sectvSetup))], [""]);
});

const kept = (over = {}) => memory({ "sectv.page": JSON.stringify({ build: 200, needs: 1, js: 5, css: 3, starts: 0, ...over }), "sectv.page.js": "newjs", "sectv.page.css": "new" });

test("Samsung starts a newer page it kept, and the packaged one in every other case", () => {
  const html = build(null);
  assert.ok(!/<script type="module"[^>]*index\.js"><\/script>\n?\s*<\/head>/.test(html), "the page's own tags are left to the script");
  const packaged = (r: ReturnType<typeof start>) => r.written.includes('href="./assets/style.css"') && r.written.includes('src="./assets/index.js"');
  const store = kept();
  const swapped = start(html, store);
  assert.equal(swapped.written, '<script type="module" src="blob:newjs"></script>');
  assert.deepEqual(swapped.styles, ["new"]);
  assert.deepEqual({ ...swapped.window.__sectvOwn }, { build: 100, shell: 1 });
  for (const [what, s] of Object.entries({
    "none kept": memory(),
    "a newer package": kept({ build: 100 }),
    "a page for a newer package": kept({ needs: 2 }),
    "half written": kept({ js: 6 }),
    "gave up on": kept({ starts: 2 }),
    "broken": memory({ "sectv.page": "{" }),
  })) assert.ok(packaged(start(html, s)), what);
});

test("a page that never comes to a first screen is given up after two starts, or at once when it says so", () => {
  const html = build(null);
  const store = kept();
  const isNew = () => start(html, store).written.includes("blob:");
  assert.deepEqual([isNew(), isNew(), isNew()], [true, true, false]);
  const good = kept();
  start(html, good).window.__sectvPage.ready();
  assert.equal(JSON.parse(good.getItem("sectv.page")!).starts, 0);
  const bad = start(html, good);
  bad.window.__sectvPage.failed("SyntaxError");
  assert.equal(bad.reloads(), 1);
  assert.ok(!start(html, good).written.includes("blob:"));
});

test("the watchdog: a page with an error and no first screen is given up, one behind another app is not yet", () => {
  const watchdog = [...build(null).matchAll(/<script>\n([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("TIMEOUT_MS"))!;
  const run = ({ hidden = false, leaving = false } = {}) => {
    const timers: { fn: () => void; ms: number }[] = [];
    const on: Record<string, (e: unknown) => void> = {};
    const said: string[] = [];
    const splash = { dataset: {} as Record<string, string> };
    const document = { hidden, getElementById: () => splash, addEventListener: (_: string, fn: () => void) => void (on.shown = fn) };
    const window: Record<string, unknown> = { addEventListener: (t: string, fn: (e: unknown) => void) => void (on[t] = fn), removeEventListener() {} };
    const setTimeout = (fn: () => void, ms: number) => timers.push({ fn, ms });
    runInNewContext(watchdog, { window, document, setTimeout, setInterval: () => 1, clearInterval() {}, clearTimeout() {}, console: { error() {}, info() {} }, performance, ErrorEvent: class {} });
    // Samsung's own script failed before the page was chosen: nothing to do with it.
    on.error({ target: { src: "webapis.js" } });
    assert.equal(timers.length, 1, "only the long wait");
    window.__sectvPage = { failed: (why: string) => void said.push(why), ready() {} };
    if (leaving) splash.dataset.leaving = "true";
    on.error({ target: { src: "blob:page" } });
    on.error({ target: { src: "later" } });
    assert.equal(timers.length, 2, "one countdown, whatever else fails");
    timers[1].fn();
    return { said, show: () => { document.hidden = false; on.shown({}); timers.at(-1)!.fn(); } };
  };
  assert.deepEqual(run().said, ["failed to load later"]);
  assert.deepEqual(run({ leaving: true }).said, []);
  const behind = run({ hidden: true });
  assert.deepEqual(behind.said, []);
  behind.show();
  assert.equal(behind.said.length, 1);
});

test("the leak check finds keys and a build made with them, and never prints a value", () => {
  const wanted = secrets("# a note\nTMDB_API_KEY=abcdef123456\nPORT=70000\nWEATHER_LAT=\nPM_API_KEY='quoted-key'");
  assert.deepEqual(wanted.map((s: { name: string }) => s.name), ["TMDB_API_KEY", "PM_API_KEY"]);
  const file = (name: string, text: string) => ({ name, bytes: Buffer.from(text) });
  assert.deepEqual(problems([file("dist/index.html", build(null)), file("dist/a.js", "x")], wanted), []);
  const found = problems([file("dist/index.html", build(carried({ __TMDB_API_KEY__: "abcdef123456" }))), file("dist/a.js", "quoted-key")], wanted);
  assert.equal(found.length, 3);
  assert.ok(found.every((p: string) => !p.includes("abcdef") && !p.includes("quoted-key")));
});

test("a change of the Samsung package's permissions raises its number, or a page would run without them", () => {
  const { tizen } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { tizen: { shell: number; manifest: string } };
  const text = readFileSync(new URL("../tizen/config.xml.tpl", import.meta.url), "utf8").replaceAll("\r\n", "\n").replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ");
  assert.equal(tizen.manifest, createHash("sha256").update(text).digest("hex").slice(0, 12), "raise tizen.shell in package.json by one, and put this hash beside it");
});
