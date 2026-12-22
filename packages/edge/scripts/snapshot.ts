// Saves what the Worker reads of a profile in .edge/ (not in git) and prints the comparison. Writes to no service.
//   pnpm --filter @secretary/edge snapshot <worker address> [profile]
import { mkdir, readFile, writeFile } from "node:fs/promises";

const [base, profile = "1"] = process.argv.slice(2);
const vars = await readFile(new URL("../.dev.vars", import.meta.url), "utf8");
const key = /^ADMIN_KEY="?([^"\r\n]+)/m.exec(vars)?.[1];
if (!base || !key) throw new Error("give the Worker's address, with ADMIN_KEY in .dev.vars");
const res = await fetch(`${base.replace(/\/$/, "")}/admin/snapshot?profile=${profile}`, { headers: { authorization: `Bearer ${key}` } });
const out = (await res.json()) as { error?: string; report?: unknown };
if (!res.ok) throw new Error(out.error ?? String(res.status));
const dir = new URL("../.edge/", import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL(`profile-${profile}-${Date.now()}.json`, dir), JSON.stringify(out));
await writeFile(new URL(`profile-${profile}.json`, dir), JSON.stringify(out));
console.log(JSON.stringify(out.report, null, 2));
