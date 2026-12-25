import { test } from "node:test";
import assert from "node:assert/strict";
import { CLOSE, isKey, ownerMark, pairUrl, randomKey, readAsked, readPair, readShort, readTold, showShort } from "../src/relay/protocol.ts";
import { openLine, type SocketLike } from "../src/relay/socket.ts";

test("what the QR code holds comes back out of it", () => {
  const [tv, code] = [randomKey(), randomKey()];
  assert.ok(isKey(tv));
  assert.deepEqual(readPair(pairUrl("https://app.example.com", tv, code)), { tv, code });
  assert.equal(readPair(`https://app.example.com/#/pair/${tv}`), null);
  assert.equal(readPair(`${tv}.${code.slice(1)}`), null);
});

test("a short code is read however it is typed", () => {
  assert.equal(showShort("abcd2345"), "ABCD-2345");
  assert.equal(readShort(" abcd 2345 "), "abcd2345");
  assert.equal(readShort("ABCD-2345"), "abcd2345");
  assert.equal(readShort("abcd234"), null);
  assert.deepEqual([readShort("2WB4-U15Q"), readShort("2wb4 ul5q")], ["2wb4ui5q", "2wb4ui5q"], "an I read as a 1 or an L");
  assert.equal(readShort("abcd2340"), null);
});

test("a profile's mark is the same on both ends and names nobody", () => {
  assert.equal(ownerMark("user:1"), ownerMark("user:1"));
  assert.notEqual(ownerMark("user:1"), ownerMark("user:2"));
  assert.equal(ownerMark(null), "");
  assert.ok(ownerMark("user:1").length < 8);
});

test("what a phone asks is built anew from checked parts", () => {
  const open = { do: "open", play: true, n: 4, title: { type: "series", id: "tt0000001", name: "Low\u0000 Tide", poster: "https://example.com/p.jpg", background: "javascript:alert(1)", more: 1 }, episode: { season: 1, episode: 2, x: 3 }, extra: true };
  assert.deepEqual(readAsked(open), { do: "open", play: true, n: 4, title: { type: "series", id: "tt0000001", name: "Low  Tide", poster: "https://example.com/p.jpg" }, episode: { season: 1, episode: 2 } });
  for (const bad of [
    null, [], "x", { do: "open" }, { ...open, n: undefined }, { ...open, n: -1 }, { ...open, title: { ...open.title, id: "tmdb:movie:1" } }, { ...open, title: { ...open.title, id: "tt1/../x" } }, { ...open, title: { ...open.title, type: "channel" } },
    { ...open, episode: { season: "1", episode: 2 } }, { ...open, play: "yes" }, { do: "type", field: 1, text: "x".repeat(2001), rev: 1, n: 1 }, { do: "type", field: 1, text: 5, rev: 1, n: 1 },
    { do: "player", act: "seek", to: Infinity, n: 1 }, { do: "player", act: "seek", to: -4, n: 1 }, { do: "player", act: "fly", n: 1 }, { do: "link", service: "bank", n: 1 }, { do: "constructor", n: 1 },
    { do: "changed", mark: "", n: 1 }, { do: "changed", mark: "a", watched: { type: "movie", id: "tt0000001", on: 1 }, n: 1 }, { do: "changed", mark: "a", watched: { type: "series", id: "tt0000001", on: true, episodes: Array(401).fill({ season: 1, episode: 1 }) }, n: 1 },
  ]) assert.equal(readAsked(bad), null, JSON.stringify(bad)?.slice(0, 80));
  for (const good of [{ do: "player", act: "toggle", n: 1 }, { do: "player", act: "seek", to: 12.5, n: 1 }, { do: "player", act: "subs", id: "fr", n: 1 }, { do: "enter", field: 3, n: 1 }, { do: "unlink", n: 1 }, { do: "changed", mark: "abc", n: 1 }]) assert.deepEqual(readAsked(good), good);
});

test("a TV's state is whole even when parts are missing", () => {
  assert.deepEqual(readTold({ say: "state", state: { field: { id: 1, label: "Search", text: "" } } }), { say: "state", state: { who: null, field: { id: 1, label: "Search", text: "" }, playing: null, linking: null, services: {} } });
  assert.deepEqual(readTold({ say: "done", n: 2, ok: false, why: "child" }), { say: "done", n: 2, ok: false, why: "child" });
  for (const bad of [null, {}, { say: "state" }, { say: "done" }, { say: "other" }]) assert.equal(readTold(bad), null);
});

/** A line on sockets and a clock of the test's own. */
function line() {
  const made: (SocketLike & { sent: string[]; gone: boolean })[] = [];
  const due: { fn: () => void; ms: number }[] = [];
  const heard: unknown[] = [];
  const ups: boolean[] = [];
  let refused = 0;
  const l = openLine({
    url: "https://app.example.com/tv/x", hello: { hello: "tv", key: "k", name: "Kino" }, onMessage: (m) => void heard.push(m), onLine: (u) => void ups.push(u), onRefused: () => void refused++,
    open: (url) => {
      assert.equal(url, "wss://app.example.com/tv/x/ws");
      const s = { sent: [] as string[], gone: false, readyState: 1, onopen: null, onmessage: null, onclose: null, send: (d: string) => void s.sent.push(d), close: () => void (s.gone = true) } as (typeof made)[number];
      made.push(s);
      return s;
    },
    timers: { set: (fn, ms) => (due.push({ fn, ms }), due.at(-1)), clear: (h) => void due.splice(0, due.length, ...due.filter((d) => d !== h)) },
  });
  const run = (ms: number) => { const i = due.findIndex((d) => d.ms === ms); assert.ok(i >= 0, `nothing due in ${ms}: ${due.map((d) => d.ms)}`); due.splice(i, 1)[0].fn(); };
  return { l, made, due, heard, ups, run, refused: () => refused };
}

test("a line says hello, is good once answered, and comes back slower each time", () => {
  const t = line();
  t.made[0].onopen!({});
  assert.deepEqual(t.made[0].sent, ['{"hello":"tv","key":"k","name":"Kino"}']);
  assert.equal(t.l.send({ a: 1 }), false, "not before the relay answered");
  t.made[0].onmessage!({ data: '{"phones":[]}' });
  assert.deepEqual([t.ups, t.heard], [[true], [{ phones: [] }]]);
  assert.equal(t.l.send({ a: 1 }), true);
  t.made[0].onclose!({ code: 1006 });
  t.run(800);
  t.made[1].onclose!({ code: 1006 });
  t.run(1600);
  t.made[2].onopen!({});
  t.made[2].onmessage!({ data: "{}" });
  t.made[2].onclose!({ code: 1006 });
  t.run(800);
  assert.deepEqual(t.ups, [true, false, true, false]);
});

test("a line rests while nobody looks, and ends when it is refused", () => {
  const t = line();
  t.made[0].onopen!({});
  t.made[0].onmessage!({ data: "{}" });
  t.l.use(false);
  assert.ok(t.made[0].gone);
  assert.deepEqual([t.ups, t.due.length], [[true, false], 0]);
  t.l.use(true);
  assert.equal(t.made.length, 2);
  t.made[1].onclose!({ code: CLOSE.unknown });
  assert.equal(t.refused(), 1);
  t.l.use(true);
  assert.deepEqual([t.made.length, t.due.length], [2, 0]);
});
