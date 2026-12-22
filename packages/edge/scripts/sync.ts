// Shows what the sync would write, service by service, and keeps the whole plan in .edge/sync-plan.json.
// `--write` then sends it, once. `--remember` only keeps what each service has now, to notice later removals.
//   pnpm --filter @secretary/edge sync <worker address> [profile] [--write]
import { readFile, writeFile } from "node:fs/promises";
import type { Entry, Plan, Resume } from "../src/sync.ts";

const [address, profile = "1"] = process.argv.slice(2);
if (!address) throw new Error("give the Worker's address");
const key = /^ADMIN_KEY="?([^"\r\n]+)/m.exec(await readFile(new URL("../.dev.vars", import.meta.url), "utf8"))![1];
const step = async (name: string, plan = 0) => {
  const res = await fetch(`${address}/admin/sync/${name}?profile=${profile}&plan=${plan}`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: "{}" });
  const out = await res.json().catch(() => ({ error: `answered ${res.status}` }));
  if (!res.ok) throw new Error(`${name}: ${out.error}`);
  return out;
};
console.log(Object.fromEntries(await Promise.all(["nuvio", "mdblist", "simkl"].map(async (s) => [s, await step(s)]))));
const { id, ...p } = (await step("plan")) as Plan & { id: number };
await writeFile(new URL("../.edge/sync-plan.json", import.meta.url), JSON.stringify(p, null, 1));
const by = (list: readonly (Entry | Resume)[]) => {
  const n = new Map<string, number>();
  for (const e of list) n.set(e.name || e.key.split(":")[0], (n.get(e.name || e.key.split(":")[0]) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, c]) => (c > 1 ? `${k} (${c})` : k)).join(", ");
};
for (const [k, list] of Object.entries(p)) console.log(`${k}: ${list.length}${list.length ? ` - ${by(list)}` : ""}`);

if (process.argv.includes("--write")) {
  const show = (part: string, out: unknown) => console.log(`\n${part}:`, JSON.stringify(out).slice(0, 1500));
  if (p.redate.length) {
    // Whether Nuvio changes a row's date or keeps both is found out on one title.
    const one = await step("write/redate-one", id);
    show("one title dated again", one);
    if (one.copies !== 1 || one.rowsAfter !== one.rowsBefore) throw new Error("that made a second row: nothing more was sent");
  }
  for (const part of ["nuvio", "mdblist", "simkl"]) show(part, await step(`write/${part}`, id));
}

if (process.argv.includes("--write") || process.argv.includes("--remember")) {
  // Read again after writing, and kept: what is missing next time was taken away by someone, and is not put back.
  await step("nuvio");
  await step("mdblist");
  await step("base");
  console.log("\nremembered what each has now");
}
