// Makes public/kit-kids.json, the collection for children's profiles in both languages, and its backdrops and covers in
// public/art/: a picture from each folder's own list, whose titles are all checked, without words, as the TV writes the
// folder's name.
//   pnpm --filter @secretary/edge kids
import { mkdir, writeFile } from "node:fs/promises";
import { createCached, memoryCache } from "@secretary/meta/src/http.ts";
import { createTmdb } from "@secretary/meta/src/tmdb.ts";
import { LISTS_ID } from "../src/addon.ts";
import { createIds } from "../src/ids.ts";
import { FOLDERS, kidsKit } from "../src/kids.ts";
import { readPage, titles } from "../src/lists.ts";
import { rowById, type TmdbAsk } from "../src/rows.ts";
import { card, createHeroes, save, secret } from "./pictures.ts";

const tmdb = createTmdb({ key: await secret("TMDB_API_KEY"), cached: createCached(memoryCache(), Date.now), fetch });
const heroes = createHeroes({ tmdb, fanartKey: await secret("FANART_API_KEY") });
const ids = createIds([]);
const today = new Date().toISOString().slice(0, 10);
await mkdir(new URL("../public/art/", import.meta.url), { recursive: true });
const used = new Set<string>();
const covers = new Map<string, string>();
const backs = new Map<string, string>();
for (const f of FOLDERS) {
  const ask = rowById.get(f.rows[0][0])!.ask as TmdbAsk;
  const list = await titles((n) => readPage(ask, n, { tmdb, ids, language: "en-US", today }), 0);
  const pick = await heroes.pick(list, used);
  if (!pick) throw new Error(`no picture for ${f.id}`);
  console.log(`${f.title.en}: ${list.length} titles, picture of ${pick.title.name} from ${pick.hero.from}`);
  backs.set(f.id, await save(pick.hero.picture));
  covers.set(f.id, await save(await card(pick.hero.picture)));
}
const kit = (lang: "en" | "fr") => kidsKit(lang, (id) => covers.get(id), (id) => backs.get(id), LISTS_ID);
await writeFile(new URL("../public/kit-kids.json", import.meta.url), JSON.stringify({ en: kit("en"), fr: kit("fr") }));
