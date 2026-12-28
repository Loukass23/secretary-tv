import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// The app carries nobody's keys: what the catalog code would read from a TV's build is empty here (docs/phone.md).
const EMPTY = ["NUVIO_URL", "NUVIO_KEY", "SYNC_BACKEND", "TMDB_API_KEY", "TVDB_API_KEY", "TRAKT_CLIENT_ID", "SIMKL_CLIENT_ID", "SIMKL_CLIENT_SECRET", "FANART_API_KEY"];

// `pnpm dev` serves the app alone and passes the relay's calls to `pnpm relay` (wrangler dev, port 8788).
const relay = { target: "http://localhost:8788", ws: true, changeOrigin: false };

export default defineConfig(({ command }) => ({
  plugins: [preact()],
  define: {
    __BUILT__: command === "build",
    ...Object.fromEntries(EMPTY.map((k) => [`__${k}__`, JSON.stringify("")])),
    // Served from this computer, it talks to the make-believe Nuvio (scripts/demo.ts) unless told otherwise, so that trying
    // things out changes nobody's lists. A build knows Nuvio Cloud only.
    ...(command === "serve" && { __NUVIO_URL__: JSON.stringify(process.env.PHONE_NUVIO_URL ?? "http://localhost:5183") }),
  },
  // Nothing inlined: the content policy allows the app's own files only.
  build: { target: "es2022", assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  server: { port: 5182, strictPort: true, proxy: { "/tv": relay, "/mdblist": relay, "/lists": relay, "/alerts": relay } },
}));
