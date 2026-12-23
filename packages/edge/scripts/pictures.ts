// What the kit scripts share: keys, downloads, pictures named after their content, and a folder's full-screen backdrop.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import sharp, { type OverlayOptions } from "sharp";
import { pooled } from "@secretary/meta/src/http.ts";
import type { Tmdb } from "@secretary/meta/src/tmdb.ts";
import { image } from "@secretary/meta/src/tmdb.ts";
import type { Ids } from "../src/ids.ts";
import { type Preview, readFixed, readPage } from "../src/lists.ts";
import { type Row, rowById, type TmdbAsk } from "../src/rows.ts";
import { UNIVERSES } from "../src/timelines.ts";

/** A key from .dev.vars, else from the TV app's .env.tizen; "" when neither has it. */
export async function secret(name: string): Promise<string> {
  for (const file of ["../.dev.vars", "../../../.env.tizen"]) {
    const text = await readFile(new URL(file, import.meta.url), "utf8").catch(() => "");
    const found = new RegExp(`^${name}="?([^"\\r\\n]+)`, "m").exec(text)?.[1];
    if (found) return found;
  }
  return "";
}

export async function load(url: string, f: typeof fetch = fetch): Promise<Buffer> {
  const r = await f(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`a picture answered ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** Writes it to public/art/ under its content's name, and gives its address in a kit. */
export async function save(picture: Buffer): Promise<string> {
  const name = `${createHash("sha256").update(picture).digest("hex").slice(0, 20)}.webp`;
  await writeFile(new URL(`../public/art/${name}`, import.meta.url), picture);
  return `$ORIGIN/art/${name}`;
}

type Deps = { tmdb: Tmdb; ids: Ids; language: string; today: string; region?: string };
/** What most people know of a list: for a search its most voted titles, whatever its order. For a list that is
 *  somebody's own, `instead`: a picture must not tell what they watch. */
export async function known(row: Row, deps: Deps, instead: string): Promise<Preview[]> {
  const a = row.ask;
  if (a.kind === "watchlist" || a.kind === "watching") return (await readPage(rowById.get(instead)!.ask as TmdbAsk, 1, deps)).items;
  if (a.kind !== "tmdb") return (await readFixed(a, 1, deps)).items;
  // What is still to come has no votes yet.
  const soon = /\.gte":"\$today"/.test(JSON.stringify([a.tv, a.film]));
  return (await readPage(a.trending || soon ? a : { ...a, sort: "vote_count.desc" }, 1, deps)).items;
}

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export const [W, H] = [640, 360];
/** Shaded at the foot, where the name goes. */
export const shade = (middle: boolean) => `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="${middle ? 0 : 0.35}" stop-color="#000" stop-opacity="${middle ? 0.45 : 0}"/><stop offset="1" stop-color="#000" stop-opacity="0.85"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/>`;
export const lettering = (name: string) => {
  const text = name.toUpperCase();
  const size = Math.min(76, Math.floor((W - 56) / (text.length * 0.5)));
  return `<text x="28" y="${H - 30}" font-family="Impact, 'Arial Narrow', sans-serif" font-size="${size}" letter-spacing="0.5" fill="#fff">${xml(text)}</text>`;
};
/** A folder's card, cut from its backdrop. */
export const card = (hero: Buffer, layers: OverlayOptions[] = []) => sharp(hero).resize(W, H, { fit: "cover", position: "attention" }).composite(layers).webp({ quality: 82 }).toBuffer();

/** Every title of the timelines is what it should be on TMDB, and is out. */
export async function checkTimelines(tmdb: Tmdb, today: string): Promise<void> {
  const wrong: string[] = [];
  await pooled(UNIVERSES.flatMap((u) => u.list), 8, async ([imdb, name, out, kind]) => {
    const x = await tmdb.find(imdb, "en-US");
    const date = x?.item.release_date ?? x?.item.first_air_date ?? "";
    // The day differs between countries, and is put right at times; the year is what tells two titles apart.
    if (!x || (x.kind === "tv" ? "s" : "f") !== kind || (x.item.title ?? x.item.name) !== name || date.slice(0, 4) !== out.slice(0, 4) || date > today) wrong.push(`${imdb} ${name}: ${x ? `${x.kind} ${x.item.title ?? x.item.name} ${date}` : "nothing"}`);
  });
  if (wrong.length) throw new Error(`these titles are not what they should be: ${wrong.join("; ")}`);
}

export const [HERO_W, HERO_H] = [1920, 1080];
/** Titles whose picture was looked at and will not do: words on it that nobody marked, or too bare for a family's TV. */
const NOT_THESE = new Set(["tt1392068", "tt11390530", "tt1524993", "tt13676344", "tt3985228", "tt5444308"]);
/** Mostly white, which dazzles on a large screen and hides the app's own words. */
async function glares(picture: Buffer): Promise<boolean> {
  const { data } = await sharp(picture).resize(64, 36, { fit: "fill" }).greyscale().raw().toBuffer({ resolveWithObject: true });
  return data.reduce((n, v) => n + (v > 225 ? 1 : 0), 0) / data.length > 0.25;
}
interface FanartPicture { url?: string; lang?: string; likes?: string }
interface TmdbPicture { file_path?: string; width?: number; iso_639_1?: string | null; vote_average?: number }
export type Hero = { picture: Buffer; from: "Fanart.tv" | "TMDB" };

/** Finds a title's full-screen backdrop: no words on it, and never enlarged. The TV shows at most 1920 pixels across. */
export function createHeroes({ tmdb, fanartKey, fetch: f = fetch }: { tmdb: Tmdb; fanartKey: string; fetch?: typeof fetch }) {
  const done = new Map<string, Promise<Hero | null>>();
  let busy = 0;
  const waiting: (() => void)[] = [];
  async function fanart(path: string): Promise<Record<string, unknown>> {
    if (busy >= 4) await new Promise<void>((go) => waiting.push(go));
    else busy++;
    try {
      const r = await f(`https://webservice.fanart.tv/v3/${path}?api_key=${encodeURIComponent(fanartKey)}`, { signal: AbortSignal.timeout(30_000) });
      if (r.status === 401 || r.status === 403) throw new Error("Fanart.tv refuses the key");
      return r.ok ? ((await r.json()) as Record<string, unknown>) : {};
    } catch (e) {
      // Its own message may hold the address, and so the key.
      if (e instanceof Error && e.message === "Fanart.tv refuses the key") throw e;
      return {};
    } finally {
      const next = waiting.shift();
      if (next) next();
      else busy--;
    }
  }

  async function addresses(x: Pick<Preview, "id">): Promise<{ url: string; from: Hero["from"] }[]> {
    const found = await tmdb.find(x.id, "en-US");
    const out: { url: string; from: Hero["from"] }[] = [];
    if (fanartKey) {
      const tvdb = found?.kind === "tv" ? (await tmdb.get<{ tvdb_id?: number | null }>(`/tv/${found.item.id}/external_ids`, {}, 1)).tvdb_id : undefined;
      const path = found?.kind === "tv" ? (tvdb ? `tv/${tvdb}` : "") : `movies/${x.id}`;
      const all = path ? await fanart(path) : {};
      for (const k of found?.kind === "tv" ? ["show4kbackground", "showbackground"] : ["movie4kbackground", "moviebackground"]) {
        const list = (Array.isArray(all[k]) ? all[k] : []) as FanartPicture[];
        // One in a language has words on it.
        const plain = list.filter((p) => p.url?.startsWith("https://") && (!p.lang || p.lang === "00")).sort((a, b) => Number(b.likes ?? 0) - Number(a.likes ?? 0));
        out.push(...plain.slice(0, 2).map((p) => ({ url: p.url!, from: "Fanart.tv" as const })));
      }
    }
    if (found) {
      const { backdrops = [] } = await tmdb.get<{ backdrops?: TmdbPicture[] }>(`/${found.kind}/${found.item.id}/images`, { include_image_language: "null" }, 1);
      const plain = backdrops.filter((p) => !p.iso_639_1 && (p.width ?? 0) >= HERO_W).sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0));
      out.push(...plain.slice(0, 2).map((p) => ({ url: image(p.file_path, "original")!, from: "TMDB" as const })));
    }
    return out;
  }

  async function find(x: Pick<Preview, "id">): Promise<Hero | null> {
    if (NOT_THESE.has(x.id)) return null;
    for (const { url, from } of await addresses(x)) {
      try {
        const input = await load(url, f);
        // What they say of its size is not always so.
        const { width = 0, height = 0 } = await sharp(input).metadata();
        if (width < HERO_W || height < HERO_H * 0.9 || (await glares(input))) continue;
        return { from, picture: await sharp(input).resize(HERO_W, HERO_H, { fit: "cover" }).webp({ quality: 82 }).toBuffer() };
      } catch {
        // A picture that is gone or broken: the next one.
      }
    }
    return null;
  }

  const of = (x: Pick<Preview, "id">): Promise<Hero | null> => {
    const old = done.get(x.id);
    if (old) return old;
    const p = find(x);
    done.set(x.id, p);
    return p;
  };
  const count = { "Fanart.tv": 0, TMDB: 0 };
  return {
    of,
    count,
    /** The first title of the list that has one, those not used yet before the others. */
    async pick(list: readonly Preview[], used: Set<string>): Promise<{ title: Preview; hero: Hero } | null> {
      for (const title of [...list.filter((x) => !used.has(x.id)), ...list.filter((x) => used.has(x.id))]) {
        const mine = !used.has(title.id);
        // Taken before the wait: two folders are looked for at once.
        used.add(title.id);
        const hero = await of(title);
        if (hero) return count[hero.from]++, { title, hero };
        if (mine) used.delete(title.id);
      }
      return null;
    },
  };
}
