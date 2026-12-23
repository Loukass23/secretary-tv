import { resolve } from "node:path";
import { type NuvioConfig, nuvioConfig } from "@secretary/nuvio";

export interface Config {
  /** Encrypts what the database keeps of other services. Losing it loses the links and backups. */
  secret: string;
  /** Where the family opens the manager, without a trailing slash; links and the origin check use it. */
  publicUrl: string;
  port: number;
  dataDir: string;
  /** The built web app. */
  webDir: string;
  /** Behind a reverse proxy that sets X-Forwarded-For (the Compose file's Caddy does). */
  trustProxy: boolean;
  /** Film and series data. Without a TMDB key there are no collections; TheTVDB is optional. */
  tmdbKey: string;
  tvdbKey: string;
  tvdbPin: string;
  nuvio: NuvioConfig;
  /** Secretary Edge, which serves the TV set-up's lists and pictures (docs/edge.md). Without it there is no TV set-up. */
  edge: { url: string; key: string };
  /** The server of the family's plugin (docs/manager.md, "Streams"). Without it there is no streams step. */
  streams: { url: string; key: string };
}

export function readConfig(env: Record<string, string | undefined>, root: string): Config {
  const secret = env.MANAGER_SECRET ?? "";
  if (secret.length < 32) throw new Error("Set MANAGER_SECRET to 32 or more characters (try: openssl rand -hex 32)");
  const port = Number(env.PORT || 7100);
  const publicUrl = (env.MANAGER_URL || `http://localhost:${port}`).replace(/\/+$/, "");
  const url = new URL(publicUrl);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !local) throw new Error("MANAGER_URL must be https: sign-ins would travel in the clear");
  if (url.origin !== publicUrl) throw new Error("MANAGER_URL is only the address, without a path (https://manager.example.com)");
  const edgeUrl = (env.EDGE_URL ?? "").replace(/\/+$/, "");
  if (edgeUrl && !edgeUrl.startsWith("https://")) throw new Error("EDGE_URL must be https: the TVs read it");
  const streamsUrl = (env.STREAMS_URL ?? "").replace(/\/+$/, "");
  if (streamsUrl && (!streamsUrl.startsWith("https://") || new URL(streamsUrl).origin !== streamsUrl)) throw new Error("STREAMS_URL must be https and without a path: the TVs read it");
  return {
    secret,
    publicUrl,
    port,
    dataDir: resolve(root, env.MANAGER_DATA || ".manager-data"),
    webDir: resolve(root, "packages/manager-web/dist"),
    trustProxy: env.TRUST_PROXY === "1",
    tmdbKey: env.TMDB_API_KEY ?? "",
    tvdbKey: env.TVDB_API_KEY ?? "",
    tvdbPin: env.TVDB_PIN ?? "",
    nuvio: nuvioConfig(env.NUVIO_URL, env.NUVIO_KEY),
    edge: { url: edgeUrl, key: env.EDGE_KEY ?? "" },
    streams: { url: streamsUrl, key: env.STREAMS_KEY ?? "" },
  };
}
