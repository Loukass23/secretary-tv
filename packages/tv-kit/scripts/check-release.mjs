#!/usr/bin/env node
// Fails when a release would carry anyone's keys (docs/releases.md, "Keys"). Run from the repository root, with the
// folders to look through; .apk files are unpacked. It looks for the values of this computer's .env files, which a build
// made here could have picked up, and for the mark of a build of the owner's own.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

const ENV_FILES = [".env", ".env.tizen", ".env.android", ".env.manager"];
/** Not secret, and short or common enough to be in the code by themselves. */
const PUBLIC = /^(SECRETARY_TV_LAUNCHER_ID|SECRETARY_TV_PROFILE|PORT|SYNC_BACKEND|NEST_MOOD_\w+)$/;

/** The values that must not be found, by the name they are set under. */
export function secrets(text) {
  return text.split(/\r?\n/).flatMap((line) => {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    const value = m?.[2].replace(/^["']|["']$/g, "");
    return m && value && value.length >= 5 && !PUBLIC.test(m[1]) ? [{ name: m[1], value }] : [];
  });
}

/** The files of a .zip or .apk, by the list at its end. */
export function unzip(buf) {
  const files = [];
  let at = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (at < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(at + 10);
  at = buf.readUInt32LE(at + 16);
  for (let i = 0; i < count; i++) {
    const [method, size, n, extra, comment, local] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20), buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32), buf.readUInt32LE(at + 42)];
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    files.push({ name: buf.toString("utf8", at + 46, at + 46 + n), bytes: method === 0 ? raw : inflateRawSync(raw) });
    at += 46 + n + extra + comment;
  }
  return files;
}

/** What is wrong with these files, one line each; the values themselves are never in it. */
export function problems(files, wanted) {
  return files.flatMap(({ name, bytes }) => {
    const out = wanted.filter((s) => bytes.includes(s.value)).map((s) => `${name} holds the value of ${s.name}`);
    if (name.endsWith("index.html")) {
      // The call at the end of tv-kit/tizen/setup.js: a released build hands it null.
      const call = /\}\)\((\["__[^\]]*\]), (null|\{)/.exec(bytes.toString("utf8"));
      if (!call) out.push(`${name} has no setup script`);
      else if (call[2] !== "null") out.push(`${name} was built with keys: build it with --release`);
    }
    return out;
  });
}

function walk(path) {
  if (statSync(path).isDirectory()) return readdirSync(path).flatMap((f) => walk(join(path, f)));
  const bytes = readFileSync(path);
  return /\.apk$/.test(path) ? unzip(bytes).map((f) => ({ ...f, name: `${path}!${f.name}` })) : [{ name: path, bytes }];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const wanted = ENV_FILES.filter((f) => existsSync(f)).flatMap((f) => secrets(readFileSync(f, "utf8")));
  const files = process.argv.slice(2).flatMap(walk);
  const found = files.length ? problems(files, wanted) : ["name the folders to look through"];
  for (const p of found) console.error(`FAIL ${p}`);
  if (found.length) process.exit(1);
  console.log(`ok   ${files.length} files hold none of ${wanted.length} values`);
}
