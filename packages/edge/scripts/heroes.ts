// Gives public/kit.json, the anime kit, a backdrop for each folder, and the collections it has beside the converted ones
// (rankings and timelines). Run it after scripts/kit.ts; a second run changes nothing but pictures.
//   pnpm --filter @secretary/edge heroes
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createCached, memoryCache, pooled } from "@secretary/meta/src/http.ts";
import { createTmdb } from "@secretary/meta/src/tmdb.ts";
import { LISTS_ID } from "../src/addon.ts";
import { createIds } from "../src/ids.ts";
import { kitOf } from "../src/kit.ts";
import { ANIME_EXTRA, rowById } from "../src/rows.ts";
import { card, checkTimelines, createHeroes, known, save, secret } from "./pictures.ts";

type Folder = { id: string; title: string; heroBackdropUrl?: string | null; sources: { catalogId: string }[] };
type Collection = { id: string; title: string; folders: Folder[] };
const file = new URL("../public/kit.json", import.meta.url);
const extra = new Set(ANIME_EXTRA.map((c) => c.id));
const kit = (JSON.parse(await readFile(file, "utf8")) as Collection[]).filter((c) => !extra.has(c.id));

const tmdb = createTmdb({ key: await secret("TMDB_API_KEY"), cached: createCached(memoryCache(), Date.now), fetch });
const deps = { tmdb, ids: createIds([]), language: "en-US", today: new Date().toISOString().slice(0, 10), region: "FR" };
const heroes = createHeroes({ tmdb, fanartKey: await secret("FANART_API_KEY") });
await checkTimelines(tmdb, deps.today);
await mkdir(new URL("../public/art/", import.meta.url), { recursive: true });

async function pick(list: string, name: string, used: Set<string>) {
  const row = rowById.get(list);
  const found = row && (await heroes.pick(await known(row, deps, "discover.popular"), used));
  if (!found) throw new Error(`no picture for ${name}`);
  return found.hero.picture;
}

// A picture is used once, as long as a folder's list has another.
const used = new Set<string>();
await pooled(kit, 5, async (c) => {
  // Two at a time in the long ones: each reads a list and some large pictures.
  await pooled(c.folders, 2, async (f) => { f.heroBackdropUrl = await save(await pick(f.sources[0].catalogId, `${c.title} / ${f.title}`, used)); });
});
const drawings = new Map<string, { hero: string; cover: string }>();
await pooled(ANIME_EXTRA, 2, async (c) => {
  for (const f of c.folders) {
    const back = await pick(f.rows[0][0], `${c.id} / ${f.id}`, used);
    // The kit is in English, and the manager puts a French name in its place: the cover has none, and the app writes it.
    drawings.set(`${c.id}/${f.id}`, { hero: await save(back), cover: await save(await card(back)) });
  }
});
const made = kitOf(ANIME_EXTRA, "en", { rows: rowById, cover: (c, f) => drawings.get(`${c}/${f}`)?.cover, hero: (c, f) => drawings.get(`${c}/${f}`)?.hero, addonId: LISTS_ID, named: false }).map((c) => ({ ...c, pinToTop: false }));
// After the first one, which is where these profiles begin.
const all = [...kit.slice(0, 1), ...made, ...kit.slice(1)];
await writeFile(file, JSON.stringify(all));
console.log(all.map((c) => `${c.title} ${c.folders.length}`).join(", "));
console.log(`backdrops: ${Object.entries(heroes.count).map(([from, n]) => `${n} from ${from}`).join(", ")}`);
