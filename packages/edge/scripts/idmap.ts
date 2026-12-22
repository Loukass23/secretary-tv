// Makes public/idmap.json from Fribb/anime-lists. Run it before a deploy: new anime are not in an old table.
import { writeFile } from "node:fs/promises";
import { compact } from "../src/ids.ts";

const res = await fetch("https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json", { signal: AbortSignal.timeout(60_000) });
if (!res.ok) throw new Error(`the list answered ${res.status}`);
const rows = compact((await res.json()) as Parameters<typeof compact>[0]);
if (rows.length < 5000) throw new Error(`only ${rows.length} entries: not replacing the table`);
await writeFile(new URL("../public/idmap.json", import.meta.url), JSON.stringify(rows));
console.log(`${rows.length} entries`);
