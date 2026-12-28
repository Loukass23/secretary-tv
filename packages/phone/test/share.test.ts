import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanWords, readShared } from "../src/app/share.ts";

test("a page of IMDb or TMDB is its title, wherever the link stands", () => {
  assert.deepEqual(readShared({ url: "https://www.imdb.com/title/tt0133093/?ref_=ext_shr" }), { is: "imdb", id: "tt0133093" });
  assert.deepEqual(readShared({ title: "Example (1999) ⭐ 8.7 | Action", text: "Look: https://m.imdb.com/fr/title/tt0133093/." }), { is: "imdb", id: "tt0133093" });
  assert.deepEqual(readShared({ text: "https://www.themoviedb.org/movie/603-the-quiet-harbour?language=fr" }), { is: "tmdb", type: "movie", id: "tmdb:movie:603", words: "the quiet harbour" });
  assert.deepEqual(readShared({ title: "Low Tide (2021)", url: "https://www.themoviedb.org/tv/12" }), { is: "tmdb", type: "series", id: "tmdb:tv:12", words: "Low Tide" });
});

test("anything else is words to search for", () => {
  assert.deepEqual(readShared({ title: "Low Tide (TV Series 2021–2023) - IMDb", text: "https://example.com/x" }), { is: "words", words: "Low Tide" });
  assert.deepEqual(readShared({ text: "The Last Ferry" }), { is: "words", words: "The Last Ferry" });
  assert.deepEqual(readShared({ url: "https://example.com/film/night-garden-2020/" }), { is: "words", words: "night garden" });
  assert.equal(readShared({}), null);
  assert.equal(readShared({ url: "https://example.com/about" }), null);
  assert.equal(readShared({ url: "not a link", text: "  " }), null);
  assert.equal(cleanWords("x".repeat(500)).length, 100);
});

test("a video is known as one, and a name that only looks like a site is not", () => {
  for (const link of ["https://youtu.be/dQw4w9WgXcQ?si=abc", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "https://m.youtube.com/shorts/dQw4w9WgXcQ"]) assert.deepEqual(readShared({ text: link }), { is: "youtube", id: "dQw4w9WgXcQ" });
  assert.deepEqual(readShared({ text: "https://www.youtube.com/@example" }), { is: "youtube" });
  assert.equal(readShared({ url: "https://notimdb.com/title/tt0133093/" }), null);
  assert.equal(readShared({ url: "https://imdb.com.example.com/title/tt0133093/" }), null);
});
