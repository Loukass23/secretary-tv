import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWatchIntent } from "../src/intent.ts";
import { describeWeather, weatherPlaceFromEnv } from "../src/weather.ts";

test("watch prompts become a search or a browse", () => {
  assert.deepEqual(parseWatchIntent("Play Dune"), { term: "dune", kind: undefined });
  assert.deepEqual(parseWatchIntent("show me the matrix movie"), { term: "the matrix", kind: "movie" });
  assert.deepEqual(parseWatchIntent("Show me a comedy"), { kind: undefined, genre: "Comedy" });
  assert.deepEqual(parseWatchIntent("something for tonight"), { kind: undefined, genre: undefined });
  assert.deepEqual(parseWatchIntent("What should I watch?"), { kind: undefined, genre: undefined });
  assert.deepEqual(parseWatchIntent("find me scary anime"), { kind: "anime", genre: "Horror" });
  assert.deepEqual(parseWatchIntent("highest rated series this week"), null);
  assert.deepEqual(parseWatchIntent("show me highest rated series this week"), { kind: "series", genre: undefined });
});

test("lights, reminders and chat are not watch prompts", () => {
  assert.equal(parseWatchIntent("cinema mode"), null);
  assert.equal(parseWatchIntent("put on cinema mode"), null);
  assert.equal(parseWatchIntent("show me my reminders"), null);
  assert.equal(parseWatchIntent("remind me to call mum"), null);
  assert.equal(parseWatchIntent("I like it"), null);
  assert.equal(parseWatchIntent("play"), null);
});

test("weather codes and the place from the environment", () => {
  assert.deepEqual(describeWeather(0, false), { label: "Clear", icon: "🌙" });
  assert.equal(describeWeather(63, true).label, "Rain");
  assert.deepEqual(weatherPlaceFromEnv({ WEATHER_LAT: "52.5", WEATHER_LON: "13.4" }), { lat: 52.5, lon: 13.4 });
  assert.deepEqual(weatherPlaceFromEnv({ WEATHER_CITY: " Berlin " }), { city: "Berlin" });
  assert.equal(weatherPlaceFromEnv({}), undefined);
});
