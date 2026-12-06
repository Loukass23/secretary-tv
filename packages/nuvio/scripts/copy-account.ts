// Copies watch progress, watched history and the library from one Nuvio account to another.
//
//   node --experimental-strip-types packages/nuvio/scripts/copy-account.ts            # dry run: counts only
//   node --experimental-strip-types packages/nuvio/scripts/copy-account.ts --apply    # writes to the new account
//   ... --map 2:1,3:1   # send source profile 2 and 3 to the new account's profile 1
//   ... --only 1        # copy only the old account's profile 1
//
// Asks for both accounts' email and password in the terminal (the password is not echoed) and keeps the sessions in
// memory only. Nothing is deleted on either account.

import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { createClient, memoryKv, nuvioConfig, signInPassword, signOut } from "../src/index.ts";
import { applyTransfer, parseProfileMap, planTransfer } from "../src/transfer.ts";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const mapAt = args.indexOf("--map");
const mapping = mapAt >= 0 ? parseProfileMap(args[mapAt + 1] ?? "") : new Map<number, number>();
const onlyAt = args.indexOf("--only");
let only: Set<number> | undefined;
if (onlyAt >= 0) {
  const spec = args[onlyAt + 1] ?? "";
  if (!/^\d(,\d)*$/.test(spec)) {
    console.error(`--only takes source profile numbers, e.g. --only 1 or --only 1,3 (got "${spec}")`);
    process.exit(1);
  }
  only = new Set(spec.split(",").map(Number));
}

function ask(question: string, hidden = false): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
    muted = hidden;
  });
}

async function signIn(label: string) {
  const c = createClient({ config: nuvioConfig(), kv: memoryKv() });
  const email = (await ask(`${label} account email: `)).trim();
  const password = await ask(`${label} account password: `, true);
  await signInPassword(c, email, password);
  return { c, email };
}

const from = await signIn("Old");
const to = await signIn("New");
if (from.c.session.get()?.userId === to.c.session.get()?.userId) {
  console.error("Both are the same account; nothing to copy.");
  process.exit(1);
}

try {
  console.log("\nReading both accounts…");
  const plan = await planTransfer(from.c, to.c, mapping, only);
  if (!plan.profiles.length && !plan.unmatched.length) console.log("\nNo old-account profile matches --only.");

  for (const p of plan.profiles) {
    console.log(`\n${p.from.name} (profile ${p.from.index}) → ${p.to.name} (profile ${p.to.index})`);
    console.log(`  progress:  ${p.copy.progress.length} to copy of ${p.source.progress}`);
    console.log(`  watched:   ${p.copy.watched.length} to copy of ${p.source.watched}`);
    console.log(`  library:   ${p.copy.library.length} to copy of ${p.source.library}`);
  }
  for (const u of plan.unmatched) {
    console.log(`\n${u.name} (profile ${u.index}): the new account has no profile ${u.index}; skipped (use --map ${u.index}:1)`);
  }

  if (!apply) {
    console.log("\nDry run: nothing was written. Run again with --apply to copy.");
  } else {
    console.log(`\nCopying to ${to.email}…`);
    await applyTransfer(to.c, plan, (line) => console.log(line));
    console.log("Done. Secretary picks it up on its next sync (open the app or wake the TV).");
  }
} finally {
  await signOut(from.c);
  await signOut(to.c);
}
