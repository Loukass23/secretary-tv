#!/usr/bin/env node
// Drives the app on the TV over the inspector port printed by `tizen.mjs debug`.
//   node scripts/cdp.mjs <port> eval "<expression>"
//   node scripts/cdp.mjs <port> keys Right Right Enter [--wait ms]   (named remote keys)
//   node scripts/cdp.mjs <port> logs <ms>                            (console output for a while)
//   node scripts/cdp.mjs <port> layers                               (what covers the video plane)
//   node scripts/cdp.mjs <port> walk|frames|profile <ms> Key,Key,... (the page's frames, the screen's, and where time goes)
// Node 22 has a global WebSocket, so there are no dependencies.
const KEYS = {
  Enter: 13,
  Back: 27,
  Left: 37,
  Up: 38,
  Right: 39,
  Down: 40,
  Play: 415,
  Pause: 19,
  PlayPause: 10252,
  FastForward: 417,
  Rewind: 412,
  ChannelUp: 427,
  ChannelDown: 428,
  Search: 405,
  SearchVoice: 10225,
  Red: 403,
  Green: 404,
  Blue: 406,
};

const [port, command, ...rest] = process.argv.slice(2);
if (!port || !command) {
  console.error("usage: cdp.mjs <port> eval|keys|logs ...");
  process.exit(1);
}

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((t) => t.webSocketDebuggerUrl);
if (!target) throw new Error("no inspectable page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const logs = [];
const trace = [];
let traced = () => {};
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) pending.get(m.id)(m);
  else if (m.method === "Runtime.consoleAPICalled") {
    logs.push(`[${m.params.type}] ${m.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`);
  } else if (m.method === "Tracing.dataCollected") trace.push(...m.params.value);
  else if (m.method === "Tracing.tracingComplete") traced();
};
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pending.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A TV that stops answering (asleep, the app gone) ends the command instead of holding it for ever.
if (command !== "soak" && command !== "logs") {
  setTimeout(() => {
    console.error("no answer from the TV for 45 s");
    process.exit(1);
  }, 45_000).unref();
}
await send("Runtime.enable");

if (command === "eval") {
  const res = await send("Runtime.evaluate", { expression: rest.join(" "), returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(res.result?.result?.value ?? res.result?.exceptionDetails ?? res.result));
} else if (command === "keys") {
  const w = rest.indexOf("--wait");
  const wait = w >= 0 ? Number(rest[w + 1]) : 400;
  const names = w >= 0 ? rest.slice(0, w) : rest;
  for (const name of names) {
    const code = KEYS[name];
    if (!code) throw new Error(`unknown key ${name}`);
    for (const type of ["keyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: name });
    }
    await sleep(wait);
  }
  console.log(`sent ${names.join(" ")}`);
} else if (command === "walk") {
  // Fixed key walk with a frame-gap recorder in the page: the number to compare between builds.
  await send("Runtime.evaluate", {
    // Reset before the loop starts, so a second walk on the same page records too.
    expression: `window.__gaps=[];window.__stop=false;window.__last=0;(function f(t){if(window.__last)window.__gaps.push(t-window.__last);window.__last=t;if(!window.__stop)requestAnimationFrame(f)})(performance.now());1`,
  });
  // `walk <ms> Key,Key,...` replaces the default path (the glass lab has its own: docs/performance.md).
  const walk = rest[1]
    ? rest[1].split(",")
    : ["Right", "Right", "Right", "Right", "Right", "Right", "Down", "Right", "Right", "Right", "Down", "Left", "Left", "Left", "Left", "Up", "Up", "Left", "Left", "Left", "Left", "Left"];
  const bad = walk.filter((name) => !KEYS[name]);
  if (bad.length) throw new Error(`unknown key ${bad.join(", ")}`);
  for (const name of walk) {
    const code = KEYS[name];
    for (const type of ["keyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: name });
    }
    await sleep(Number(rest[0] ?? 250));
  }
  const res = await send("Runtime.evaluate", {
    returnByValue: true,
    expression: `window.__stop=true;(()=>{const g=window.__gaps.slice().sort((a,b)=>a-b);const n=g.length;return JSON.stringify({frames:n,medianMs:Math.round(g[n>>1]),p95Ms:Math.round(g[Math.floor(n*0.95)]),maxMs:Math.round(g[n-1]),over50:g.filter(x=>x>50).length})})()`,
  });
  const heap = await send("Runtime.getHeapUsage");
  console.log(res.result.result.value, "heapMB", (heap.result.usedSize / 1048576).toFixed(1));
} else if (command === "frames") {
  // The frames that reach the screen over a key walk: `frames <ms> Key,Key,...`. `walk` times the page's own thread,
  // which the compositor does not wait for: a card can slide at 60 fps while the page is busy, and this sees it. Also
  // the time from each press to the first new frame after the page handled it.
  const names = (rest[1] ?? "Right,Right,Right,Left,Left,Left,Right,Right,Right,Left,Left,Left").split(",");
  const bad = names.filter((name) => !KEYS[name]);
  if (bad.length) throw new Error(`unknown key ${bad.join(", ")}`);
  const res = await send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["viz", "cc", "devtools.timeline"] } });
  if (res.error) throw new Error(`no tracing here: ${res.error.message}`);
  for (const name of names) {
    const code = KEYS[name];
    for (const type of ["keyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: name });
    }
    await sleep(Number(rest[0] ?? 250));
  }
  const end = new Promise((r) => (traced = r));
  await send("Tracing.end");
  await end;
  const at = (name) => trace.filter((e) => e.name === name && (e.ph === "X" || e.ph === "B")).map((e) => e.ts / 1000).sort((a, b) => a - b);
  const drawn = at("DirectRenderer::DrawFrame");
  const keys = trace.filter((e) => e.name === "EventDispatch" && e.args?.data?.type === "keydown").map((e) => e.ts / 1000).sort((a, b) => a - b);
  const activated = at("LayerTreeHostImpl::ActivateSyncTree");
  // Gaps count within 200 ms of a press, while something moves; a still screen draws nothing and is no lost frame.
  const gaps = drawn.slice(1).map((t, i) => [t - drawn[i], drawn[i]]).filter(([, from]) => keys.some((k) => from >= k && from < k + 200)).map(([g]) => g).sort((a, b) => a - b);
  const late = keys.flatMap((k) => {
    const ready = activated.find((t) => t > k);
    const shown = ready && drawn.find((t) => t >= ready);
    return shown ? [shown - k] : [];
  }).sort((a, b) => a - b);
  const pick = (l, q) => Math.round(l[Math.min(l.length - 1, Math.floor(l.length * q))] ?? 0);
  const fps = gaps.length ? Math.round(1000 / (gaps.reduce((s, g) => s + g, 0) / gaps.length)) : 0;
  console.log(JSON.stringify({ shown: gaps.length, fps, medianMs: pick(gaps, 0.5), p95Ms: pick(gaps, 0.95), maxMs: Math.round(gaps.at(-1) ?? 0), over34: gaps.filter((g) => g > 34).length, over50: gaps.filter((g) => g > 50).length, pressToFrameMs: pick(late, 0.5), pressToFrameP95: pick(late, 0.95) }));
} else if (command === "profile") {
  // Where the page's thread goes over a key walk: `profile <ms> Key,Key,...`, the busiest functions by their own time.
  const names = (rest[1] ?? "Right,Right,Right,Left,Left,Left,Right,Right,Right,Left,Left,Left").split(",");
  const bad = names.filter((name) => !KEYS[name]);
  if (bad.length) throw new Error(`unknown key ${bad.join(", ")}`);
  await send("Profiler.enable");
  await send("Profiler.setSamplingInterval", { interval: 500 });
  await send("Profiler.start");
  for (const name of names) {
    const code = KEYS[name];
    for (const type of ["keyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: name });
    }
    await sleep(Number(rest[0] ?? 250));
  }
  const { nodes, samples, timeDeltas, startTime, endTime } = (await send("Profiler.stop")).result.profile;
  const own = new Map();
  samples.forEach((s, i) => own.set(s, (own.get(s) ?? 0) + timeDeltas[i] / 1000));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = new Map(nodes.flatMap((n) => (n.children ?? []).map((c) => [c, n.id])));
  const nameOf = (n) => `${n.callFrame.functionName || "(anonymous)"} ${n.callFrame.url.split("/").at(-1)}:${n.callFrame.lineNumber + 1}:${n.callFrame.columnNumber + 1}`;
  const self = new Map();
  const total = new Map();
  for (const [sid, ms] of own) {
    self.set(nameOf(byId.get(sid)), (self.get(nameOf(byId.get(sid))) ?? 0) + ms);
    // Each function once a stack, so recursion does not count twice.
    const seen = new Set();
    for (let k = sid; k != null; k = parent.get(k)) seen.add(nameOf(byId.get(k)));
    for (const f of seen) total.set(f, (total.get(f) ?? 0) + ms);
  }
  const top = (m, n) => [...m].filter(([f]) => !/^\((root|idle)\)/.test(f)).sort((a, b) => b[1] - a[1]).slice(0, n);
  const idle = [...self].filter(([f]) => f.startsWith("(idle)")).reduce((s, [, ms]) => s + ms, 0);
  const all = (endTime - startTime) / 1000;
  console.log(`${names.length} keys in ${Math.round(all)} ms, page thread busy ${Math.round(all - idle)} ms (${((all - idle) / names.length).toFixed(1)} ms a key)`);
  console.log("own time");
  for (const [f, ms] of top(self, 18)) console.log(`  ${ms.toFixed(1).padStart(7)} ms  ${f}`);
  console.log("with what it calls");
  for (const [f, ms] of top(total, 18)) console.log(`  ${ms.toFixed(1).padStart(7)} ms  ${f}`);
} else if (command === "soak") {
  // Browses for <minutes>, sampling heap, DOM nodes and images. Resolve calls are blocked in the page so
  // opening titles never adds torrents to the TorBox account, and prepare-ahead is off for the same reason.
  const minutes = Number(rest[0] ?? 30);
  await send("Runtime.evaluate", {
    expression: `localStorage.setItem('sectv.prepareAhead','false');const f=window.fetch.bind(window);window.fetch=(u,o)=>String(u).includes('/resolve/')?Promise.resolve(new Response(null,{status:204})):f(u,o);1`,
  });
  const press = async (names, wait = 300) => {
    for (const name of names) {
      const code = KEYS[name];
      for (const type of ["keyDown", "keyUp"]) {
        await send("Input.dispatchKeyEvent", { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: name });
      }
      await sleep(wait);
    }
  };
  const rep = (n, name) => Array(n).fill(name);
  const sample = async (label) => {
    await send("HeapProfiler.collectGarbage");
    const heap = await send("Runtime.getHeapUsage");
    const dom = await send("Runtime.evaluate", {
      returnByValue: true,
      expression: `JSON.stringify({nodes:document.getElementsByTagName('*').length,imgs:document.images.length,view:document.querySelector('.detail-glass')&&getComputedStyle(document.querySelector('.detail-glass')).display!=='none'?'detail':'home'})`,
    });
    console.log(`${new Date().toISOString().slice(11, 19)} ${label} heapMB=${(heap.result.usedSize / 1048576).toFixed(2)} ${dom.result.result.value}`);
  };
  const end = Date.now() + minutes * 60_000;
  await sample("start");
  for (let i = 0; Date.now() < end; i++) {
    const k = i % 5;
    await press([...rep(4, "Right"), "Down", ...rep(2, "Right"), "Down", ...rep(6, "Left"), "Up", "Up"]);
    await press([...rep(k, "Right"), "Enter"]);
    await sleep(2500);
    await press(["Down", "Down", "Right", "Right", "Right", "Left", "Up", "Up", "Back"]);
    await press(rep(k, "Left"));
    await sleep(1500);
    if (i % 5 === 4) await sample(`cycle ${i + 1}`);
  }
  await sample("end");
} else if (command === "shot") {
  const res = await send("Page.captureScreenshot", { format: "png" });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(rest[0] ?? "shot.png", Buffer.from(res.result.data, "base64"));
  console.log(`wrote ${rest[0] ?? "shot.png"}`);
} else if (command === "layers") {
  // What is painted over AVPlay's video plane: screenshots show the plane blank, so check the stack instead.
  // Every element at five points, top first, with the styles that decide whether it hides the video.
  const res = await send("Runtime.evaluate", {
    returnByValue: true,
    expression: `JSON.stringify((()=>{const pts=[[960,540],[480,270],[1440,270],[480,810],[1440,810]];
const desc=(e)=>{const s=getComputedStyle(e);return [e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(e.classList.length?'.'+[...e.classList].join('.'):''),s.visibility,s.display,s.opacity,s.backgroundColor,s.zIndex].join(' ')};
const av=globalThis.webapis&&webapis.avplay;let state=null,pos=null;try{state=av.getState();pos=av.getCurrentTime()}catch(e){}
return {html:document.documentElement.className,avplay:{state,pos},points:pts.map(([x,y])=>({at:x+','+y,stack:document.elementsFromPoint(x,y).map(desc)}))}})())`,
  });
  console.log(JSON.stringify(JSON.parse(res.result.result.value), null, 2));
} else if (command === "logs") {
  await sleep(Number(rest[0] ?? 3000));
  console.log(logs.join("\n"));
}
ws.close();
process.exit(0);
