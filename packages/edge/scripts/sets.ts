// Makes public/kit-<set>.json for each set, or only for the ones named, both languages each, with each folder's backdrop and cover in
// public/art/: a picture from the folder's own list, and on the cover its name, or the logo of its studio or service. It
// first checks that every studio, saga and director number, and every title of the timelines, is who it should be.
//   pnpm --filter @secretary/edge sets [set ...]
import { mkdir, writeFile } from "node:fs/promises";
import sharp, { type OverlayOptions } from "sharp";
import { createCached, memoryCache, pooled } from "@secretary/meta/src/http.ts";
import { createTmdb, image } from "@secretary/meta/src/tmdb.ts";
import { LISTS_ID } from "../src/addon.ts";
import { createIds } from "../src/ids.ts";
import { type Folder, kitOf, type Lang } from "../src/kit.ts";
import { rowById } from "../src/rows.ts";
import { DIRECTORS, isSet, SAGAS, SETS, STUDIOS } from "../src/sets.ts";
import { card, checkTimelines, createHeroes, H, known, lettering, load, save, secret, shade, W } from "./pictures.ts";

const only = process.argv.slice(2);
if (!only.every(isSet)) throw new Error(`the sets are ${Object.keys(SETS).join(", ")}`);

const tmdb = createTmdb({ key: await secret("TMDB_API_KEY"), cached: createCached(memoryCache(), Date.now), fetch });
const deps = { tmdb, ids: createIds([]), language: "en-US", today: new Date().toISOString().slice(0, 10), region: "FR" };
const heroes = createHeroes({ tmdb, fanartKey: await secret("FANART_API_KEY") });

const wrong: string[] = [];
await pooled(STUDIOS, 8, async ([, name, id, check]) => { const n = await tmdb.nameOf("company", id); if (!check.test(n)) wrong.push(`${name}: ${n || "nothing"}`); });
await pooled(SAGAS, 8, async ([, name, id, check]) => { const n = await tmdb.nameOf("collection", id); if (!check.test(n)) wrong.push(`${name.en}: ${n || "nothing"}`); });
const people = new Map<string, string | undefined>();
await pooled(DIRECTORS, 8, async ([name, id]) => { const p = await tmdb.get<{ name?: string }>(`/person/${id}`, { language: "en-US" }, 1); people.set(name, p.name); if (p.name !== name) wrong.push(`${name}: ${p.name}`); });
if (wrong.length) throw new Error(`these numbers are not who they should be: ${wrong.join("; ")}`);
await checkTimelines(tmdb, deps.today);

const providers = await Promise.all((["movie", "tv"] as const).map((k) => tmdb.get<{ results: { provider_id: number; logo_path: string }[] }>(`/watch/providers/${k}`, { watch_region: "FR" }, 1)));
const logoOf = new Map(providers.flatMap((p) => p.results.map((x) => [x.provider_id, x.logo_path] as const)));

/** Their logos are a filled shape: in white nothing of them would show. */
const LETTERED = new Set(["dc", "warner"]);
/** A logo in white: many are black, and would not show. Null when it has no transparency to cut it out by. */
async function whiteLogo(path: string): Promise<Buffer | null> {
  const fitted = await sharp(await load(image(path, "w500")!)).ensureAlpha().trim().resize(250, 84, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  const alpha = await sharp(fitted.data).extractChannel("alpha").raw().toBuffer();
  if (alpha.reduce((a, b) => a + b, 0) / alpha.length > 200) return null;
  return sharp({ create: { width: fitted.info.width, height: fitted.info.height, channels: 3, background: "#fff" } }).joinChannel(alpha, { raw: { width: fitted.info.width, height: fitted.info.height, channels: 1 } }).png().toBuffer();
}

await mkdir(new URL("../public/art/", import.meta.url), { recursive: true });
const drawn = new Map<string, string>();
async function draw(set: string, collection: string, f: Folder, used: Set<string>): Promise<{ hero: string; covers: Map<Lang, string> }> {
  const pick = await heroes.pick(await known(rowById.get(f.rows[0][0])!, deps, "film.gems"), used);
  if (!pick) throw new Error(`no picture for ${collection} ${f.id}`);
  const back = pick.hero.picture;
  const row = rowById.get(f.rows[0][0])!;
  const service = collection === "sectv:streaming" && row.ask.kind === "tmdb" ? logoOf.get(Number(row.ask.film?.with_watch_providers)) : undefined;
  const studio = collection === "sectv:studios" ? STUDIOS.find(([id]) => id === f.id) : undefined;
  const company = studio && !LETTERED.has(studio[0]) && (await tmdb.get<{ logo_path?: string | null }>(`/company/${studio[2]}`, {}, 1)).logo_path;
  const mark = company ? await whiteLogo(company) : null;
  const out = new Map<Lang, string>();
  for (const lang of ["en", "fr"] as const) {
    const name = f.title[lang];
    const same = `${set}/${collection}/${f.id}/${service || mark ? "" : name}`;
    if (!drawn.has(same)) {
      const layers: OverlayOptions[] = [{ input: Buffer.from(`<svg width="${W}" height="${H}">${shade(Boolean(service))}${service || mark ? "" : lettering(name)}</svg>`) }];
      if (service) {
        const round = Buffer.from('<svg width="150" height="150"><rect width="150" height="150" rx="30"/></svg>');
        layers.push({ input: await sharp(await load(image(service, "original")!)).resize(150, 150).composite([{ input: round, blend: "dest-in" }]).png().toBuffer(), gravity: "centre" });
      }
      if (mark) layers.push({ input: mark, left: 28, top: H - 28 - (await sharp(mark).metadata()).height! });
      drawn.set(same, await save(await card(back, layers)));
    }
    out.set(lang, drawn.get(same)!);
  }
  return { hero: await save(back), covers: out };
}

for (const [set, list] of Object.entries(SETS)) {
  if (only.length && !only.includes(set)) continue;
  const drawings = new Map<string, Awaited<ReturnType<typeof draw>>>();
  // A picture is used once in a set, as long as a folder's list has another.
  const used = new Set<string>();
  await pooled(list, 5, async (c) => {
    for (const f of c.folders) drawings.set(`${c.id}/${f.id}`, await draw(set, c.id, f, used));
  });
  const kit = (lang: Lang) => kitOf(list, lang, { rows: rowById, cover: (c, f) => drawings.get(`${c}/${f}`)?.covers.get(lang), hero: (c, f) => drawings.get(`${c}/${f}`)?.hero, addonId: LISTS_ID, named: true });
  await writeFile(new URL(`../public/kit-${set}.json`, import.meta.url), JSON.stringify({ en: kit("en"), fr: kit("fr") }));
  console.log(`${set}: ${list.map((c) => `${c.title.en} ${c.folders.length}`).join(", ")}; ${drawings.size} folders`);
}
console.log(`backdrops: ${Object.entries(heroes.count).map(([from, n]) => `${n} from ${from}`).join(", ")}`);
