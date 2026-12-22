import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// `pnpm dev` serves the app alone and passes /api to a manager started with MANAGER_URL=http://localhost:5181.
export default defineConfig({
  plugins: [preact()],
  // Nothing inlined: the server's content policy allows its own files only.
  build: { assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  server: { port: 5181, strictPort: true, proxy: { "/api": "http://localhost:7100" } },
});
