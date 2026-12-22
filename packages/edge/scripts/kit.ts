// Makes public/kit.json: the converted collections of a profile, without its address, for the manager to put on others.
//   pnpm --filter @secretary/edge kit <worker address> [profile]
import { readFile, writeFile } from "node:fs/promises";
import { rowById } from "../src/rows.ts";

const [address, profile = "1"] = process.argv.slice(2);
if (!address) throw new Error("give the Worker's address");
const vars = await readFile(new URL("../.dev.vars", import.meta.url), "utf8");
const secret = (k: string) => new RegExp(`^${k}="?([^"\\r\\n]+)`, "m").exec(vars)![1];
const res = await fetch(`${address}/admin/state?profile=${profile}`, { headers: { authorization: `Bearer ${secret("ADMIN_KEY")}` } });
if (!res.ok) throw new Error(`the Worker answered ${res.status}`);
const { collections } = (await res.json()) as { collections: { title: string; folders: { title: string; sources: { catalogId?: string }[] }[] }[] };
// Only collections whose every row is one of these lists: anything else is that person's own.
const ours = collections.filter((c) => c.folders.length && c.folders.every((f) => f.sources.length && f.sources.every((s) => rowById.has(s.catalogId ?? ""))));
const text = JSON.stringify(ours).replaceAll(`${address}/a/${secret("ADDON_TOKEN")}`, "$BASE").replaceAll(address, "$ORIGIN");
if (text.includes(secret("ADDON_TOKEN"))) throw new Error("the profile's address is still in it");
await writeFile(new URL("../public/kit.json", import.meta.url), text);
console.log(ours.map((c) => `${c.title} (${c.folders.length})`).join(", "));
console.log(`left out: ${collections.filter((c) => !ours.includes(c)).map((c) => c.title).join(", ") || "none"}`);
