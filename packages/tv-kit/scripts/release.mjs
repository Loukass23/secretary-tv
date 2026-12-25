#!/usr/bin/env node
// Puts a release together (docs/releases.md); .github/workflows/release.yml runs it. From the repository root:
//   node packages/tv-kit/scripts/release.mjs version <major|minor|patch>   prints the version after the newest tag
//   node packages/tv-kit/scripts/release.mjs collect <folder>              the files of a release, from builds made with
//                                                                         `android.mjs build package --release` and `tizen.mjs page`
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gitTags, newest, nextVersion } from "./version.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
/** Where a TV finds a release's files. The app takes them from nowhere else (launcher src/updates.ts, Updates.kt). */
export const RELEASES = "https://github.com/Loukass23/secretary-tv/releases";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** What a TV reads to know what is new: `latest.json` of the newest release. */
export function describe({ version, build, notes, apk, page, shell, base = `${RELEASES}/download/v${version}` }) {
  const file = (name, bytes) => ({ url: `${base}/${name}`, bytes: bytes.byteLength, sha256: sha256(bytes) });
  return {
    version,
    build,
    notes,
    android: file(apk.name, apk.bytes),
    // `needs`: the package a Samsung TV must have for this page (launcher package.json, tizen.shell).
    page: { ...file(page.name, page.bytes), needs: shell },
  };
}

/**
 * What is new, in at most eight lines: the ones given, else the titles of the pull requests merged since the last
 * release. A title GitHub made from a branch's name says nothing to a viewer.
 */
export function whatsNew(given, titles) {
  const lines = (s) => s.split(/\r?\n|\|/).map((l) => l.replace(/^[-*\s]+/, "").trim()).filter(Boolean);
  const own = lines(given ?? "");
  return (own.length ? own : titles.flatMap(lines).filter((t) => !/^[a-z]+\//i.test(t))).slice(0, 8);
}

function mergedTitles() {
  const last = newest(gitTags(REPO));
  const range = last ? [`v${last.join(".")}..HEAD`] : ["-n", "20"];
  // GitHub writes the pull request's title as the first line of the merge commit's body.
  const out = execFileSync("git", ["log", "--merges", "--first-parent", "--format=%b%x00", ...range], { cwd: REPO, encoding: "utf8" });
  return out.split("\0").map((b) => b.trim().split(/\r?\n/)[0]).filter(Boolean);
}

function collect(out) {
  const version = process.env.SECRETARY_VERSION;
  const build = Number(process.env.SECRETARY_BUILD);
  if (!version || !build) throw new Error("set SECRETARY_VERSION and SECRETARY_BUILD, the same as for the builds");
  const launcher = join(REPO, "packages/launcher");
  const shell = JSON.parse(readFileSync(join(launcher, "package.json"), "utf8")).tizen.shell;
  mkdirSync(out, { recursive: true });
  const read = (p) => readFileSync(join(launcher, "dist-page", p), "utf8");
  const page = { name: `secretary-${version}-samsung.json`, bytes: Buffer.from(JSON.stringify({ version, build, needs: shell, js: read("page.js"), css: read("page.css") })) };
  const apk = { name: `secretary-${version}-android.apk`, bytes: readFileSync(join(REPO, "packages/android/app/build/outputs/apk/release/app-release.apk")) };
  writeFileSync(join(out, page.name), page.bytes);
  writeFileSync(join(out, apk.name), apk.bytes);
  const notes = whatsNew(process.env.SECRETARY_NOTES, mergedTitles());
  const base = process.env.SECRETARY_RELEASE_BASE || undefined;
  writeFileSync(join(out, "latest.json"), `${JSON.stringify(describe({ version, build, notes, apk, page, shell, base }), null, 2)}\n`);
  for (const f of ["LICENSE", "packages/android/LICENSE-APK.md", "packages/android/GPL-3.0.txt"]) copyFileSync(join(REPO, f), join(out, f.split("/").pop()));
  console.log(`${out}: ${apk.name}, ${page.name}, latest.json\n${notes.map((n) => `- ${n}`).join("\n")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, arg] = process.argv.slice(2);
  try {
    if (command === "version") console.log(nextVersion(gitTags(REPO), arg));
    else if (command === "collect" && arg) collect(resolve(arg));
    else throw new Error("version <major|minor|patch>, or collect <folder>");
  } catch (err) {
    console.error(`release: ${err.message}`);
    process.exit(1);
  }
}
