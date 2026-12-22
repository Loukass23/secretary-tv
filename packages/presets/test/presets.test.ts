import { test } from "node:test";
import assert from "node:assert/strict";
import { COLLECTION_CAPS, parseCollections } from "@secretary/nuvio";
import { tmdbFilters } from "@secretary/catalog-kit/src/lib/nuviocollections.ts";
import { ADDON_ROWS, catalogsFor, checksOf, compile, type Facts, presetOf, PRESETS, putCollections, readCatalogId, REGIONS, usesAddon } from "../src/index.ts";

const fr = { lang: "fr", region: "FR" } as const;
const en = { lang: "en", region: "US" } as const;
/** Every studio and saga named as its preset expects, and a few services. */
const facts: Facts = {
  services: new Map([[8, "Netflix"], [119, "Amazon Prime Video"], [381, "Canal+"]]),
  names: new Map(checksOf(PRESETS).map((c) => [`${c.kind}:${c.id}`, /[a-z0-9]/i.test(c.name.source) ? c.name.source.replace(/\^|\$|\\|\?|\[e[^\]]*\]/g, (x) => (x.startsWith("[") ? "e" : "")).replace("spider-man", "Spider-Man") : ""])),
};
const all = (l: typeof fr | typeof en, f = facts) => PRESETS.map((p) => compile(p, l, f));

test("every collection is one the TV reads whole, inside its limits, in both languages", () => {
  for (const l of [fr, en]) {
    const made = all(l);
    const raw = made.map((m) => m.collection);
    const read = parseCollections(raw)!;
    assert.equal(read.length, PRESETS.length);
    read.forEach((c, i) => {
      const folders = raw[i].folders as { sources: unknown[] }[];
      assert.equal(c.folders.length, folders.length, c.title);
      c.folders.forEach((f, j) => assert.equal(f.catalogSources.length, folders[j].sources.length, `${c.title} / ${f.title}`));
    });
    assert.ok(read.flatMap((c) => c.folders).length <= COLLECTION_CAPS.folders);
    assert.ok(read.flatMap((c) => c.folders.flatMap((f) => f.catalogSources)).length <= COLLECTION_CAPS.sources);
    assert.deepEqual(made.filter((m) => m.leftOut.length).map((m) => m.collection.id), ["sectv:streaming"]);
  }
});

test("ids are unique and the same in both languages; the words are not", () => {
  const ids = (l: typeof fr | typeof en) => all(l).flatMap((m) => [m.collection.id, ...(m.collection.folders as { id: string }[]).map((f) => f.id)]);
  assert.deepEqual(ids(fr), ids(en));
  assert.equal(new Set(ids(fr)).size, ids(fr).length);
  const rows = PRESETS.flatMap((p) => p.folders.flatMap((f) => f.rows.filter((r) => "ask" in r)));
  assert.equal(ADDON_ROWS.size, rows.length, "no addon row takes another's id");
  for (const p of PRESETS) for (const t of [p.title, p.about, ...p.folders.flatMap((f) => [f.title, ...f.rows.map((r) => r.title)])]) assert.ok(t.en.trim() && t.fr.trim());
  assert.notEqual(all(fr)[0].collection.title, all(en)[0].collection.title);
});

test("a service the country lacks, or a number TMDB gives another name, is left out and said", () => {
  const p = (id: string) => PRESETS.find((x) => x.id === id)!;
  const streaming = compile(p("streaming"), fr, facts);
  assert.deepEqual((streaming.collection.folders as { title: string }[]).map((f) => f.title), ["Netflix", "Prime Video", "Canal+"]);
  assert.ok(streaming.leftOut.includes("Hulu"));
  const [source] = (streaming.collection.folders as { sources: { filters: Record<string, unknown> }[] }[])[1].sources;
  assert.deepEqual([source.filters.watchRegion, source.filters.withWatchProviders], ["FR", "119"]);
  const wrong = compile(p("studios"), en, { ...facts, names: new Map([...facts.names, ["company:3", "Another Company"]]) });
  assert.deepEqual(wrong.leftOut, ["Pixar"]);
});

test("Paramount+ is found under either of the numbers TMDB gives it", () => {
  const p = PRESETS.find((x) => x.id === "streaming")!;
  for (const [id, name] of [[531, "Paramount Plus"], [2303, "Paramount Plus Premium"]] as const) {
    const made = compile(p, en, { ...facts, services: new Map([[id, name]]) });
    const [folder] = made.collection.folders as { title: string; sources: { filters: Record<string, unknown> }[] }[];
    assert.deepEqual([folder.title, folder.sources[0].filters.withWatchProviders], ["Paramount+", String(id)]);
  }
});

test("putting collections: replaced where they stand, added at the end, the family's untouched", () => {
  const mine = { id: "sectv:kids", title: "old" };
  const own = { id: "x", title: "Ours" };
  const list = [own, mine, { title: "no id" }];
  const out = putCollections(list, [{ id: "sectv:kids", title: "new" } as { id: string }, { id: "sectv:anime" }]);
  assert.deepEqual(out, [own, { id: "sectv:kids", title: "new" }, { title: "no id" }, { id: "sectv:anime" }]);
  assert.equal(out[0], own);
  assert.deepEqual([presetOf(mine), presetOf(own), presetOf(null)], ["kids", null, null]);
});

test("addon rows: catalog ids carry the language and read back; no address in a collection", () => {
  const made = all(fr);
  assert.equal(made.filter((m) => usesAddon(m.collection)).length, 5);
  for (const { id, row } of catalogsFor([fr, en])) assert.equal(readCatalogId(id)?.row, row);
  assert.deepEqual(readCatalogId("kids-films.fr-FR")?.locale, fr);
  for (const bad of ["kids-films", "kids-films.de-DE", "nope.fr-FR", ".fr-FR", "kids-films.fr-XX"]) assert.equal(readCatalogId(bad), null, bad);
  assert.doesNotMatch(JSON.stringify(made), /https?:/);
  assert.equal(REGIONS.length, new Set(REGIONS).size);
});

test("filters are ones the TV turns into TMDB's own", () => {
  const known = /^(with_genres|vote_count\.gte|(primary_release|first_air)_date\.[gl]te|with_original_language|with_origin_country|watch_region|with_watch_providers|with_watch_monetization_types)$/;
  for (const c of parseCollections(all(fr).map((m) => m.collection))!) for (const s of c.folders.flatMap((f) => f.catalogSources)) {
    if (s.provider !== "tmdb") continue;
    for (const [k] of new URLSearchParams(tmdbFilters(s.filters, s.mediaType === "TV"))) assert.match(k, known);
  }
});

test("kids: every film row is held to an age rating, and series to children's ones", () => {
  const kids = PRESETS.find((p) => p.id === "kids")!;
  for (const r of kids.folders.flatMap((f) => f.rows)) {
    assert.ok("ask" in r && r.ask.kind === "discover", "the apps cannot filter by age themselves");
    const q = r.ask.params;
    assert.ok(r.type === "movie" ? q["certification.lte"] === "PG" && q.certification_country === "US" : q.with_genres === "10762");
  }
});
