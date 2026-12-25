// What a build is called and numbered (docs/releases.md). The version is the newest `v*` tag's, so nothing in the
// repository has to be changed for a release; the number is minutes since 1970, which only grows: Android refuses to
// install a lower one over a higher one, and a TV is offered a release only when its number is higher than its own.
import { execFileSync } from "node:child_process";

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** The newest of these tags as [major, minor, patch], or null when none is a version. */
export function newest(tags) {
  const found = tags.flatMap((t) => {
    const m = VERSION.exec(t.trim());
    return m ? [[Number(m[1]), Number(m[2]), Number(m[3])]] : [];
  });
  return found.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0] ?? null;
}

/** The version after `tags` for a "major", "minor" or "patch" release. */
export function nextVersion(tags, bump) {
  const [major, minor, patch] = newest(tags) ?? [0, 0, 0];
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  if (bump === "patch") return `${major}.${minor}.${patch + 1}`;
  throw new Error(`"${bump}" is not major, minor or patch`);
}

export function gitTags(cwd) {
  try {
    return execFileSync("git", ["tag", "--list", "v*"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split(/\r?\n/).filter(Boolean);
  } catch {
    // Not a clone (an archive of the source).
    return [];
  }
}

/** Sets SECRETARY_VERSION and SECRETARY_BUILD for this run, unless they are given, so every step of it agrees. */
export function stamp(cwd) {
  process.env.SECRETARY_VERSION ||= (newest(gitTags(cwd)) ?? [0, 0, 1]).join(".");
  process.env.SECRETARY_BUILD ||= String(Math.floor(Date.now() / 60_000));
  if (!VERSION.test(process.env.SECRETARY_VERSION)) throw new Error(`"${process.env.SECRETARY_VERSION}" is not a version (1.2.3)`);
  return { version: process.env.SECRETARY_VERSION, build: Number(process.env.SECRETARY_BUILD) };
}
