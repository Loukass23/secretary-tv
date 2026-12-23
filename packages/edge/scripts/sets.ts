// Makes public/kit-films.json and public/kit-balanced.json, both languages each, and their covers in public/art/: a
// picture from the folder's own list with its name, or the logo of its studio or service. It first checks that every
// studio, saga and director number is who it should be.   pnpm --filter @secretary/edge sets
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { createCached, memoryCache, pooled } from "@secretary/meta/src/http.ts";
import { createTmdb, image } from "@secretary/meta/src/tmdb.ts";
import { LISTS_ID } from "../src/addon.ts";
import { createIds } from "../src/ids.ts";
import { type Folder, kitOf, type Lang } from "../src/kit.ts";
import { type Preview, readFixed, readPage } from "../src/lists.ts";
import { type Row, rowById } from "../src/rows.ts";
import { DIRECTORS, SAGAS, SETS, STUDIOS } from "../src/sets.ts";

const vars = await readFile(new URL("../.dev.vars", import.meta.url), "utf8");
const key = /^TMDB_API_KEY="?([^"\r\n]+)/m.exec(vars)![1];
const tmdb = createTmdb({ key, cached: createCached(memoryCache(), Date.now), fetch });
const deps = { tmdb, ids: createIds([]), language: "en-US", today: new Date().toISOString().slice(0, 10), region: "FR" };

const wrong: string[] = [];
await pooled(STUDIOS, 8, async ([, name, id, check]) => { const n = await tmdb.nameOf("company", id); if (!check.test(n)) wrong.push(`${name}: ${n || "nothing"}`); });
await pooled(SAGAS, 8, async ([, name, id, check]) => { const n = await tmdb.nameOf("collection", id); if (!check.test(n)) wrong.push(`${name.en}: ${n || "nothing"}`); });
const people = new Map<string, string | undefined>();
await pooled(DIRECTORS, 8, async ([name, id]) => { const p = await tmdb.get<{ name?: string }>(`/person/${id}`, { language: "en-US" }, 1); people.set(name, p.name); if (p.name !== name) wrong.push(`${name}: ${p.name}`); });
if (wrong.length) throw new Error(`these numbers are not who they should be: ${wrong.join("; ")}`);

const load = async (url: string) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`a picture answered ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};
const providers = await Promise.all((["movie", "tv"] as const).map((k) => tmdb.get<{ results: { provider_id: number; logo_path: string }[] }>(`/watch/providers/${k}`, { watch_region: "FR" }, 1)));
const logoOf = new Map(providers.flatMap((p) => p.results.map((x) => [x.provider_id, x.logo_path] as const)));

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Their logos are a filled shape: in white nothing of them would show. */
const LETTERED = new Set(["dc", "warner"]);
const [W, H] = [640, 360];
/** Shaded at the foot, where the name goes. */
const shade = (middle: boolean) => `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="${middle ? 0 : 0.35}" stop-color="#000" stop-opacity="${middle ? 0.45 : 0}"/><stop offset="1" stop-color="#000" stop-opacity="0.85"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/>`;
const lettering = (name: string) => {
  const text = name.toUpperCase();
  const size = Math.min(76, Math.floor((W - 56) / (text.length * 0.5)));
  return `<text x="28" y="${H - 30}" font-family="Impact, 'Arial Narrow', sans-serif" font-size="${size}" letter-spacing="0.5" fill="#fff">${xml(text)}</text>`;
};
/** A logo in white: many are black, and would not show. Null when it has no transparency to cut it out by. */
async function whiteLogo(path: string): Promise<Buffer | null> {
  const fitted = await sharp(await load(image(path, "w500")!)).ensureAlpha().trim().resize(250, 84, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  const alpha = await sharp(fitted.data).extractChannel("alpha").raw().toBuffer();
  if (alpha.reduce((a, b) => a + b, 0) / alpha.length > 200) return null;
  return sharp({ create: { width: fitted.info.width, height: fitted.info.height, channels: 3, background: "#fff" } }).joinChannel(alpha, { raw: { width: fitted.info.width, height: fitted.info.height, channels: 1 } }).png().toBuffer();
}

/** What most people know of a list: for a search its most voted titles, whatever its order. */
async function known(row: Row): Promise<Preview[]> {
  const a = row.ask;
  if (a.kind === "tmdb") return (await readPage(a.trending ? a : { ...a, sort: "vote_count.desc" }, 1, deps)).items;
  if (a.kind === "watchlist" || a.kind === "watching") return (await readPage((rowById.get("film.gems")!.ask as typeof a & { kind: "tmdb" }), 1, deps)).items;
  return (await readFixed(a, 1, deps)).items;
}

await mkdir(new URL("../public/art/", import.meta.url), { recursive: true });
const drawn = new Map<string, string>();
async function draw(set: string, collection: string, f: Folder, used: Set<string>): Promise<Map<Lang, string>> {
  const list = (await known(rowById.get(f.rows[0][0])!)).filter((x) => x.background);
  const pick = list.find((x) => !used.has(x.id)) ?? list[0];
  if (!pick) throw new Error(`no picture for ${collection} ${f.id}`);
  used.add(pick.id);
  const back = await sharp(await load(pick.background!)).resize(W, H, { fit: "cover", position: "attention" }).toBuffer();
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
      const layers: sharp.OverlayOptions[] = [{ input: Buffer.from(`<svg width="${W}" height="${H}">${shade(Boolean(service))}${service || mark ? "" : lettering(name)}</svg>`) }];
      if (service) {
        const round = Buffer.from('<svg width="150" height="150"><rect width="150" height="150" rx="30"/></svg>');
        layers.push({ input: await sharp(await load(image(service, "original")!)).resize(150, 150).composite([{ input: round, blend: "dest-in" }]).png().toBuffer(), gravity: "centre" });
      }
      if (mark) layers.push({ input: mark, left: 28, top: H - 28 - (await sharp(mark).metadata()).height! });
      const cover = await sharp(back).composite(layers).webp({ quality: 82 }).toBuffer();
      const file = `${createHash("sha256").update(cover).digest("hex").slice(0, 20)}.webp`;
      await writeFile(new URL(`../public/art/${file}`, import.meta.url), cover);
      drawn.set(same, `$ORIGIN/art/${file}`);
    }
    out.set(lang, drawn.get(same)!);
  }
  return out;
}

for (const [set, list] of Object.entries(SETS)) {
  const covers = new Map<string, Map<Lang, string>>();
  // One picture is used once in a set, so folders are drawn in order inside a collection.
  await pooled(list, 5, async (c) => {
    const used = new Set<string>();
    for (const f of c.folders) covers.set(`${c.id}/${f.id}`, await draw(set, c.id, f, used));
  });
  const kit = (lang: Lang) => kitOf(list, lang, { rows: rowById, cover: (c, f) => covers.get(`${c}/${f}`)?.get(lang), addonId: LISTS_ID, named: true });
  await writeFile(new URL(`../public/kit-${set}.json`, import.meta.url), JSON.stringify({ en: kit("en"), fr: kit("fr") }));
  console.log(`${set}: ${list.map((c) => `${c.title.en} ${c.folders.length}`).join(", ")}; ${covers.size} folders`);
}
