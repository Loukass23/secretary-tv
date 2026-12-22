// Works out what would change on a profile and prints it; `--apply` writes the collections and the addon, `--ticks`
// adds the whole-title rows, `--undo` puts the collections and addons back.
//   pnpm --filter @secretary/edge plan <worker address> <profile> <addon id to replace> [--drop id,id] [--apply | --ticks | --undo]
import { readFile, writeFile } from "node:fs/promises";
import { hashOf, type Shape } from "../src/apply.ts";
import { convert } from "../src/convert.ts";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const [address, profileArg, old] = args;
const profile = Number(profileArg);
if (!address || !profile || !old) throw new Error("give the Worker's address, the profile and the addon id to replace");
const drop = flag("--drop") ? args[args.indexOf("--drop") + 1].split(",") : [];
const vars = await readFile(new URL("../.dev.vars", import.meta.url), "utf8");
const secret = (k: string) => new RegExp(`^${k}="?([^"\\r\\n]+)`, "m").exec(vars)![1];
const edge = new URL("../.edge/", import.meta.url);
const read = async (f: string) => JSON.parse(await readFile(new URL(f, edge), "utf8"));

async function call(path: string, body?: unknown) {
  const res = await fetch(`${address}/admin/${path}`, { method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${secret("ADMIN_KEY")}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const out = await res.json().catch(() => ({ error: `answered ${res.status}` }));
  if (!res.ok) throw new Error(out.error ?? String(res.status));
  return out;
}

if (flag("--undo")) {
  console.log(await call("undo", {}));
  process.exit();
}

const now = (await call(`state?profile=${profile}`)) as Shape;
const next = convert(now, { old, base: `${address}/a/${secret("ADDON_TOKEN")}`, drop, art: await read("art.json"), covers: await read("covers.json").catch(() => ({})), off: flag("--off") });
const host = (u: string) => new URL(u).host;
console.log(`converted ${next.converted} sources, ${next.pictures} pictures; removed: ${next.dropped.join(", ") || "none"}`);
console.log(`${flag("--off") ? "folders taken away" : "still on the old addon"}: ${next.left.join(", ") || "none"}`);
const switched = next.addons.filter((a) => !a.enabled && now.addons.find((b) => b.url === a.url)?.enabled).map((a) => a.name);
if (flag("--off")) console.log(`switched off: ${switched.join(", ") || "NOTHING"}`);
console.log(`addons now:   ${now.addons.map((a) => `${a.name} (${host(a.url)})`).join(", ")}`);
console.log(`addons after: ${next.addons.map((a) => `${a.name} (${host(a.url)})`).join(", ")}`);

// Whole-title rows Nuvio lacks, by MDBList: every watched film, and series with every aired episode watched.
type Ids = { ids?: { imdb?: string | null }; title?: string };
const { raw } = await read(`profile-${profile}.json`);
const have = new Set(raw.watched.filter((r: { season?: number | null }) => r.season == null).map((r: { content_id: string }) => r.content_id));
const films = raw.mdblist.movies.map((m: { movie: Ids; last_watched_at?: string }) => ({ ...m.movie, at: m.last_watched_at, type: "movie" }));
const shows = raw.mdblist.shows.filter((s: { show: { total_aired_episodes?: number; watched_episodes?: number } }) => s.show.total_aired_episodes && (s.show.watched_episodes ?? 0) >= s.show.total_aired_episodes)
  .map((s: { show: Ids; last_watched_at?: string }) => ({ ...s.show, at: s.last_watched_at, type: "series" }));
const items = [...films, ...shows].filter((x) => /^tt\d+$/.test(x.ids?.imdb ?? "") && !have.has(x.ids.imdb)).sort((a, b) => String(b.at).localeCompare(String(a.at))).map((x) => ({ imdb: x.ids.imdb, type: x.type, title: x.title ?? "" }));
console.log(`titles to tick: ${items.filter((x) => x.type === "movie").length} films, ${items.filter((x) => x.type === "series").length} series`);
await writeFile(new URL("titles.md", edge), `# Titles to tick on profile ${profile}\n\n${(["movie", "series"] as const).map((t) => `## ${t === "movie" ? "Films" : "Series"}\n\n${items.filter((x) => x.type === t).map((x) => `- ${x.title} (${x.imdb})`).join("\n")}`).join("\n\n")}\n`);

if (flag("--apply")) {
  await writeFile(new URL(`before-${Date.now()}.json`, edge), JSON.stringify(now));
  console.log(await call("apply", { profile, expect: await hashOf(now), to: { addons: next.addons, collections: next.collections } }));
}
if (flag("--ticks")) console.log(await call("ticks", { profile, items }));
