// Drives an update on the emulator, through the app's own bridge.
import { execFileSync } from "node:child_process"; import { createServer } from "node:http"; import { readFileSync, existsSync } from "node:fs"; import { createHash } from "node:crypto";
const ADB = `${process.env.ANDROID_HOME}/platform-tools/adb`; const T = process.env.RUNNER_TEMP; const P = "tv.secretary.app";
const adb = (...a) => execFileSync(ADB, a, { encoding: "utf8", maxBuffer: 2e8 }).trim(); const sh = (c) => adb("shell", c); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
createServer((q, r) => { const f = `release/${q.url.split("/").pop()}`; if (!existsSync(f)) return r.writeHead(404).end(); const b = readFileSync(f); console.log("  served", q.url); r.writeHead(200, { "content-length": b.length }).end(b); }).listen(8123, "0.0.0.0");
let failed = 0; const said = []; let lastPid = ""; const note = (l) => { console.log("  " + l); said.push("     " + l); }; const check = (what, ok, more = "") => { const l = `${ok ? "ok  " : "FAIL"} ${what} ${more}`; console.log(l); said.push(l); if (!ok) failed++; };
const end = (extra) => { const all = [...said, ...(extra ? [extra] : [])].join("%0A").replaceAll("\n", "%0A"); console.log(`::notice title=Results::${all}`); if (failed || extra) console.log(`::error title=Log::${execFileSync(ADB, ["logcat", "-d", "-t", "9000"], { encoding: "utf8", maxBuffer: 1e8 }).split("\n").filter((l) => /Secretary|chromium|PackageInstaller|AndroidRuntime|BackgroundActivity|Killing|has died|FATAL|lowmemory|am_kill|WindowManager.*secretary|StorageManager/i.test(l) && !/katniss|AppInfo|ApkAssets/.test(l)).map((l) => l.slice(6, 330)).slice(-70).join("%0A").replaceAll("\r", "").slice(0, 60000)}`); process.exit(failed || extra ? 1 : 0); };
process.on("uncaughtException", (e) => end(`stopped: ${e.stack}`)); process.on("unhandledRejection", (e) => end(`stopped: ${e?.stack ?? e}`));
async function page() {
  for (let i = 0; i < 40; i++) { try {
    const pid = sh(`pidof ${P}`); const port = adb("forward", "tcp:0", `localabstract:webview_devtools_remote_${pid.split(" ")[0]}`);
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const t = list.find((x) => x.url.startsWith("file:///android_asset")); if (!t) throw 0;
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); let id = 0; const wait = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d.result); };
    const run = (expression) => new Promise((ok, no) => { const n = ++id; wait.set(n, (r) => ok(r.result?.value ?? r.exceptionDetails?.exception?.description)); setTimeout(() => no(new Error("no answer")), 20000); ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); });
    if ((await run("document.getElementById('root')?.childElementCount")) > 0) return { run, close: () => ws.close() };
    ws.close(); throw 0;
  } catch { await sleep(1500); } } throw new Error("the page did not come up"); }
const front = () => sh("dumpsys activity activities | grep -m1 -E 'topResumedActivity|ResumedActivity'");
const version = () => /versionName=(\S+)/.exec(sh(`dumpsys package ${P}`))?.[1];
adb("install", `${T}/one.apk`); sh(`am start -n ${P}/.MainActivity`); let p = await page();
check("the installed app is 1.0.0 with its key", version() === "1.0.0" && (await p.run("window.__sectvSetup.__TMDB_API_KEY__")) === "fake-tmdb-key");
const HOOK = "window.heard=[]; if(!window.hooked){ window.hooked=1; const on=window.__secretaryAndroid; window.__secretaryAndroid=(e)=>{ if(e.t==='update') window.heard.push(e.state+(e.why?':'+e.why:'')); on&&on(e); }; } 1"; lastPid = sh(`pidof ${P}`); const alive = async () => { const pid = sh(`pidof ${P} || true`); if (pid !== lastPid) { note(`the process changed: ${lastPid} -> ${pid || "none"}`); if (!pid) sh(`am start -n ${P}/.MainActivity`); p = await page(); lastPid = sh(`pidof ${P}`); await p.run(HOOK); } };
await p.run("localStorage.setItem('try.signin','still here'); 1"); await p.run(HOOK); 0 && await p.run(" window.heard=[]; const on=window.__secretaryAndroid; window.__secretaryAndroid=(e)=>{ if(e.t==='update') window.heard.push(e.state+(e.why?':'+e.why:'')); on&&on(e); }; 1");
const latest = JSON.parse(readFileSync("release/latest.json", "utf8")); const apk = latest.android;
const ask = async (file, until, ms = 60000) => { await alive(); await p.run(`window.heard.length=0; SecretaryAndroid.post(${JSON.stringify(JSON.stringify({ m: "update", ...file }))}); 1`); for (let t = 0; t < ms; t += 500) { const h = await p.run("window.heard.join(' ')"); if (until.test(h)) return h.replace(/(loading ?)+/, "loading… "); await sleep(500); } return `(nothing) ${await p.run("window.heard.join(' ')")}`; };
// Not allowed yet: the device's own page opens; back without allowing it, nothing happens.
let h = await ask(apk, /allow/); await sleep(2500); check("asks to be allowed first, and opens the device's page for it", h === "allow" && !front().includes("MainActivity"), front());
sh("input keyevent KEYCODE_BACK"); await sleep(1500); sh(`am start -n ${P}/.MainActivity`); await sleep(2500); check("coming back without allowing it ends quietly", (await p.run("window.heard.join(' ')")) === "allow idle", await p.run("window.heard.join(' ')"));
// Allowed on the device's page, as a viewer does it: Secretary goes on by itself, or was closed by Android for it.
{ const before = sh(`pidof ${P}`); await ask({ ...apk, sha256: "1".repeat(64) }, /allow/); await sleep(2000); sh(`appops set ${P} REQUEST_INSTALL_PACKAGES allow`); await sleep(4000); const after = sh(`pidof ${P} || true`); note(`allowed: process ${before} -> ${after || "none"}, in front: ${front()}`);
  if (after === before) { sh("input keyevent KEYCODE_BACK"); await sleep(4000); const h = await p.run("window.heard.join(' ')"); check("allowed and back: it goes on by itself", /failed:damaged/.test(h), h.replace(/(loading ?)+/, "loading… ")); } else await alive(); }
check("a damaged file is refused", /failed:damaged/.test(h = await ask({ ...apk, sha256: "0".repeat(64) }, /failed/)), h);
check("another address is refused", /^\S* ?failed:refused/.test(h = await ask({ ...apk, url: "http://10.0.2.2:8123/elsewhere/a.apk" }, /failed/)), h);
check("a missing file is said", /failed:network/.test(h = await ask({ ...apk, url: apk.url + "x" }, /failed/)), h);
const w = readFileSync("release/wrong.apk"); check("another key's APK is refused by Android", /failed:refused/.test(h = await ask({ url: apk.url.replace(/[^/]+$/, "wrong.apk"), bytes: w.length, sha256: createHash("sha256").update(w).digest("hex") }, /failed/)), h);
check("still 1.0.0 after all of that", version() === "1.0.0");
/** Presses the button of Android's own question by its words, as a viewer does with the remote. */
const agree = () => { try { sh("uiautomator dump /sdcard/q.xml >/dev/null 2>&1"); const x = sh("cat /sdcard/q.xml"); const words = [...x.matchAll(/text="([^"]+)"/g)].map((m) => m[1]); const b = /text="(?:Update|Update anyway|Install|INSTALL|UPDATE)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(x); if (b) sh(`input tap ${(+b[1] + +b[3]) >> 1} ${(+b[2] + +b[4]) >> 1}`); return words.join(" | "); } catch (e) { return `(${e.message.slice(0, 60)})`; } };
// Android asks when an app updates itself twice within half a minute: the try with the wrong key was one.
await sleep(35000); await alive();
await p.run(`window.heard.length=0; SecretaryAndroid.post(${JSON.stringify(JSON.stringify({ m: "update", ...apk }))}); 1`);
let asked = ""; for (let i = 0; i < 60 && version() !== "1.1.0"; i++) { await sleep(1000); if (/packageinstaller/i.test(front())) asked = agree() || asked; }
check("the release is installed over it", version() === "1.1.0", asked ? `(Android asked: ${asked})` : "(without a question)");
await sleep(4000); const back = front(); note(`in front afterwards: ${back}`); sh(`am start -n ${P}/.MainActivity`); p = await page();
check("sign-ins stay", (await p.run("localStorage.getItem('try.signin')")) === "still here");
check("the released build uses the key that was kept", (await p.run("window.__sectvSetup.__TMDB_API_KEY__")) === "fake-tmdb-key");
check("no crash", !/FATAL EXCEPTION/.test(adb("logcat", "-d")));
// Again, now that Secretary installed the last one, and as the device's home: it comes back by itself.
sh(`settings put secure enabled_accessibility_services ${P}/${P}.HomeService`); sh("settings put secure accessibility_enabled 1"); await sleep(3000);
await p.run(`SecretaryAndroid.post(${JSON.stringify(JSON.stringify({ m: "update", ...apk }))}); 1`); const pid = sh(`pidof ${P} || true`); let q = ""; for (let i = 0; i < 60; i++) { await sleep(1000); if (/packageinstaller/i.test(front())) q = agree() || q; if (sh(`pidof ${P} || true`) !== pid) break; }
await sleep(8000); check("as the home, it is back by itself after an update", front().includes("tv.secretary.app/.MainActivity"), `${q ? `(Android asked: ${q})` : "(without a question)"} ${front()}`);
end();
