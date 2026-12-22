// Downloads the pictures a collections file uses, makes them small, and names each after its content, so an address can
// be cached for ever. Writes public/art/ and .edge/art.json (old address -> new path); neither is in git.
//   pnpm --filter @secretary/edge art <collections.json>
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const WIDTH: Record<string, number> = { coverImageUrl: 640, titleLogoUrl: 640, heroBackdropUrl: 1280, backdropImageUrl: 1280, focusGifUrl: 480 };
const file = process.argv[2];
if (!file) throw new Error("give the collections file");
const wanted = new Map<string, number>();
(function walk(v: unknown): void {
  if (Array.isArray(v)) v.forEach(walk);
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === "string" && WIDTH[k] && /^https?:/.test(x)) wanted.set(x, Math.max(wanted.get(x) ?? 0, WIDTH[k]));
      else walk(x);
    }
  }
})(JSON.parse(await readFile(file, "utf8")));

const art = new URL("../public/art/", import.meta.url);
const map = new URL("../.edge/art.json", import.meta.url);
await mkdir(art, { recursive: true });
await mkdir(new URL("../.edge/", import.meta.url), { recursive: true });
const done: Record<string, string> = JSON.parse(await readFile(map, "utf8").catch(() => "{}"));
const queue = [...wanted].filter(([u]) => !done[u]);
let before = 0;
let after = 0;
const failed: string[] = [];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [url, width] = next;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(String(res.status));
      const input = Buffer.from(await res.arrayBuffer());
      const moving = ((await sharp(input).metadata()).pages ?? 1) > 1;
      const small = sharp(input, { animated: moving }).resize({ width, withoutEnlargement: true });
      // The TV app plays GIF everywhere it can animate; moving WebP only in some of its builds.
      const out = moving ? await small.gif({ colours: 128, effort: 7, interFrameMaxError: 8 }).toBuffer() : await small.webp({ quality: 82, effort: 5 }).toBuffer();
      const name = `${createHash("sha256").update(out).digest("hex").slice(0, 20)}.${moving ? "gif" : "webp"}`;
      await writeFile(new URL(name, art), out);
      done[url] = `/art/${name}`;
      before += input.length;
      after += out.length;
    } catch (e) {
      failed.push(`${url}: ${e instanceof Error ? e.message : e}`);
    }
  }
}));
await writeFile(map, JSON.stringify(done, null, 1));
console.log(`${wanted.size} pictures, ${wanted.size - failed.length} ready; this run ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
if (failed.length) {
  console.error(failed.join("\n"));
  process.exitCode = 1;
}
