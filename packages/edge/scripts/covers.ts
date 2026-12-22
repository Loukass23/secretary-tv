// Makes covers for collection folders that have only an emoji, which some TV apps do not draw: a picture from the
// folder's own list, darkened, with the service's logo or the folder's name. Writes public/art/ and .edge/covers.json
// (folder id -> path).   pnpm --filter @secretary/edge covers <worker address> <profile>
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const [address, profile = "1"] = process.argv.slice(2);
if (!address) throw new Error("give the Worker's address");
const vars = await readFile(new URL("../.dev.vars", import.meta.url), "utf8");
const secret = (k: string) => new RegExp(`^${k}="?([^"\\r\\n]+)`, "m").exec(vars)![1];
const json = async (u: string, headers: Record<string, string> = {}) => {
  const r = await fetch(u, { headers, signal: AbortSignal.timeout(30_000) });
  // Not the address: it can have a key in it.
  if (!r.ok) throw new Error(`${new URL(u).host} ${r.status}`);
  return (await r.json()) as any;
};
const bytes = async (u: string) => Buffer.from(await (await fetch(u, { signal: AbortSignal.timeout(30_000) })).arrayBuffer());
const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const state = await json(`${address}/admin/state?profile=${profile}`, { authorization: `Bearer ${secret("ADMIN_KEY")}` });
const lists = await Promise.all(["tv", "movie"].map((k) => json(`https://api.themoviedb.org/3/watch/providers/${k}?watch_region=FR&api_key=${secret("TMDB_API_KEY")}`)));
const logos = new Map<number, string>(lists.flatMap((l) => l.results.map((p: any) => [p.provider_id, p.logo_path])));
const PROVIDER: Record<string, number> = { netflix: 8, prime: 119, disney: 337, apple: 350, max: 1899, canal: 381, paramount: 531, arte: 234, crunchyroll: 283 };

const used = new Set<string>();
const out: Record<string, string> = {};
for (const c of state.collections) {
  for (const f of c.folders) {
    if (f.coverImageUrl || !f.coverEmoji) continue;
    const portrait = f.tileShape === "POSTER";
    const [w, h] = portrait ? [480, 720] : [640, 360];
    const s = f.sources.at(-1);
    const { metas } = await json(`${s.addonBaseUrl}/catalog/${s.type}/${s.catalogId}.json`);
    const pick = metas.find((m: any) => (portrait ? m.poster : m.background) && !used.has(m.id));
    if (pick) used.add(pick.id);
    const service = /^service\.([a-z]+)\./.exec(s.catalogId)?.[1];
    const back = pick ? sharp(await bytes(portrait ? pick.poster : pick.background)) : sharp({ create: { width: w, height: h, channels: 3, background: "#1b1e26" } });
    const shade = `<svg width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="${service ? 0.45 : 0.1}"/><stop offset="1" stop-color="#000" stop-opacity="0.85"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${service ? "" : `<text x="${w * 0.06}" y="${h - h * 0.08}" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="${f.title.length > 12 ? 40 : 54}" fill="#fff">${xml(f.title)}</text>`}</svg>`;
    const layers: sharp.OverlayOptions[] = [{ input: Buffer.from(shade) }];
    const logo = service && logos.get(PROVIDER[service]);
    if (logo) {
      const size = 150;
      const round = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="30"/></svg>`);
      layers.push({ input: await sharp(await bytes(`https://image.tmdb.org/t/p/original${logo}`)).resize(size, size).composite([{ input: round, blend: "dest-in" }]).png().toBuffer(), gravity: "centre" });
    }
    const image = await back.resize(w, h, { fit: "cover", position: "attention" }).composite(layers).webp({ quality: 84 }).toBuffer();
    const name = `${createHash("sha256").update(image).digest("hex").slice(0, 20)}.webp`;
    await writeFile(new URL(`../public/art/${name}`, import.meta.url), image);
    out[f.id] = `/art/${name}`;
    console.log(`${c.title} / ${f.title}: ${pick?.name ?? "plain"}${logo ? " + logo" : ""}, ${(image.length / 1000).toFixed(0)} kB`);
  }
}
await writeFile(new URL("../.edge/covers.json", import.meta.url), JSON.stringify(out, null, 1));
