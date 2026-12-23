// Makes public/kit-kids.json, the collection for children's profiles in both languages, and its covers in public/art/:
// a picture from each folder's own list, without words, as the TV writes the folder's name.
//   pnpm --filter @secretary/edge kids
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { createCached, memoryCache } from "@secretary/meta/src/http.ts";
import { createTmdb } from "@secretary/meta/src/tmdb.ts";
import { LISTS_ID } from "../src/addon.ts";
import { createIds } from "../src/ids.ts";
import { FOLDERS, kidsKit } from "../src/kids.ts";
import { readPage, titles } from "../src/lists.ts";
import { rowById, type TmdbAsk } from "../src/rows.ts";

const vars = await readFile(new URL("../.dev.vars", import.meta.url), "utf8");
const key = /^TMDB_API_KEY="?([^"\r\n]+)/m.exec(vars)![1];
const tmdb = createTmdb({ key, cached: createCached(memoryCache(), Date.now), fetch });
const ids = createIds([]);
const today = new Date().toISOString().slice(0, 10);
await mkdir(new URL("../public/art/", import.meta.url), { recursive: true });
const used = new Set<string>();
const covers = new Map<string, string>();
for (const f of FOLDERS) {
  const ask = rowById.get(f.rows[0][0])!.ask as TmdbAsk;
  const list = await titles((n) => readPage(ask, n, { tmdb, ids, language: "en-US", today }), 0);
  const pick = list.find((x) => x.background && !used.has(x.id));
  console.log(`${f.title.en}: ${list.length} titles, picture from ${pick?.name ?? "none"}`);
  if (!pick) continue;
  used.add(pick.id);
  const res = await fetch(pick.background!, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`a picture answered ${res.status}`);
  const image = await sharp(Buffer.from(await res.arrayBuffer())).resize(640, 360, { fit: "cover", position: "attention" }).webp({ quality: 84 }).toBuffer();
  const name = `${createHash("sha256").update(image).digest("hex").slice(0, 20)}.webp`;
  await writeFile(new URL(`../public/art/${name}`, import.meta.url), image);
  covers.set(f.id, `$ORIGIN/art/${name}`);
}
const kit = (lang: "en" | "fr") => kidsKit(lang, (id) => covers.get(id), LISTS_ID);
await writeFile(new URL("../public/kit-kids.json", import.meta.url), JSON.stringify({ en: kit("en"), fr: kit("fr") }));
