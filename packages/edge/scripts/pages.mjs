// Serves the player page (docs/youtube.md) on this computer with the headers of its `_headers`, for trying it without
// Cloudflare: node scripts/pages.mjs [port]. As there, /player is /player.html.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC = fileURLToPath(new URL("../player/public/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webp": "image/webp" };

/** `_headers`: a path, `*` at its end for everything under it, then its headers, indented. */
function headersFor(path) {
  const out = {};
  let on = false;
  for (const line of readFileSync(`${PUBLIC}_headers`, "utf8").split(/\r?\n/)) {
    if (/^\S/.test(line)) on = line.endsWith("*") ? path.startsWith(line.slice(0, -1)) : path === line;
    else if (on && line.includes(":")) out[line.slice(0, line.indexOf(":")).trim()] = line.slice(line.indexOf(":") + 1).trim();
  }
  return out;
}

const port = Number(process.argv[2] ?? 5181);
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  const file = normalize(PUBLIC + path.slice(1) + (extname(path) ? "" : ".html"));
  try {
    if (!file.startsWith(PUBLIC) || file.endsWith(`${sep}_headers`)) throw new Error("not public");
    const body = readFileSync(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", ...headersFor(path) }).end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}/player`));
