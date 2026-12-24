import { mkdirSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp, createServices, IP_HEADER } from "./app.ts";
import { AVATAR_MAX_BYTES } from "./avatars.ts";
import { readConfig } from "./config.ts";
import { openDb } from "./db.ts";
import { createPace } from "./pace.ts";
import { createVault } from "./vault.ts";

const MAX_BODY = 256_000;
/** Nuvio is asked through this: a call that hangs would hold a page, or the nightly backups, forever. */
const timed: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(30_000) });

function fatal(e: unknown): never {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}

function start() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const config = readConfig(process.env, root);
  mkdirSync(config.dataDir, { recursive: true });
  const vault = createVault(config.secret);
  const db = openDb(join(config.dataDir, "manager.db"), vault);
  // Only Nuvio is asked at a pace; the time a request may take starts when it goes out, not while it waits.
  const services = createServices({ db, vault, config, fetch: createPace({ fetch: timed, log: (l) => console.warn(l) }), metaFetch: timed, edgeFetch: timed, streamsFetch: timed, youtubeFetch: timed });
  const app = createApp({ db, config, services });

  const clientIp = (req: IncomingMessage) => {
    // The last address is the one the proxy itself saw; earlier ones are whatever the visitor sent.
    const forwarded = config.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").pop()?.trim() : "";
    return forwarded || req.socket.remoteAddress || "";
  };

  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      // Pictures are the only large thing sent here.
      const max = req.method === "POST" && req.url?.split("?")[0] === "/api/avatars" ? AVATAR_MAX_BYTES : MAX_BODY;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > max) {
          res.writeHead(413, { connection: "close" }).end();
          return;
        }
        chunks.push(chunk);
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v != null && k !== "content-length") headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      headers.set(IP_HEADER, clientIp(req));
      const out = await app.fetch(new Request(new URL(req.url ?? "/", config.publicUrl), { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
      res.writeHead(out.status, Object.fromEntries(out.headers));
      res.end(req.method === "HEAD" ? undefined : Buffer.from(await out.arrayBuffer()));
    } catch (e) {
      console.error("request failed:", e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  server.listen(config.port, () => {
    console.log(`Secretary Manager on ${config.publicUrl} (port ${config.port})`);
    const setup = services.members.setupToken();
    if (setup) console.log(`No admin yet. Open this once to make yours:\n  ${config.publicUrl}/#/invite/${setup}`);
  });

  // Backups first: a rule put back an hour later can then be compared with the account as it was.
  const hourly = async () => {
    await services.backups.nightly((label) => services.log("Secretary Manager", "backup-failed", label)).catch((e) => console.error("nightly backups:", e));
    services.pruneCache();
    await services.changes.refreshStreams().catch((e) => console.error("streams:", e));
    await services.changes.enforce((action, detail) => services.log("Secretary Manager", action, detail)).catch((e) => console.error("rules:", e));
  };
  setTimeout(hourly, 60_000).unref();
  setInterval(hourly, 3600_000).unref();

  const stop = () => {
    services.links.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

try {
  start();
} catch (e) {
  fatal(e);
}
