import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { tizenBuild, tizenHtml } from "../tv-kit/src/vite.ts";
import app from "./package.json" with { type: "json" };
import { SETUP } from "./setup.ts";

const target = process.env.SECRETARY_TV_TARGET === "android" ? "android" : "tizen";
/** A build for everyone (docs/releases.md): it carries nobody's keys, whatever the environment holds. */
const release = process.env.SECRETARY_RELEASE === "1";
/** One file for a Samsung TV to swap its page for (docs/releases.md, "Samsung"): no chunks, fonts inside. */
const page = process.env.SECRETARY_TV_PAGE === "1";

const build = Number(process.env.SECRETARY_BUILD ?? 0);

const carried = Object.fromEntries(Object.entries(SETUP).map(([name, env]) => [name, release ? "" : (process.env[env] ?? "")]));
// OAuth and a personal token are two ways to the same thing: with the app set up, the token stays out of the package.
if (carried.__ST_CLIENT_ID__) carried.__ST_TOKEN__ = "";

export default defineConfig(({ command }) => ({
  ...tizenBuild,
  build: {
    ...tizenBuild.build,
    outDir: page ? "dist-page" : target === "android" ? "dist-android" : tizenBuild.build.outDir,
    ...(page ? { assetsInlineLimit: 1_000_000, rollupOptions: { output: { inlineDynamicImports: true, entryFileNames: "page.js", assetFileNames: "page[extname]" } } } : {}),
  },
  plugins: [preact(), tizenHtml(target, { names: Object.keys(SETUP), carried: release ? null : carried, build, shell: app.tizen.shell })],
  define: {
    __TV_TARGET__: JSON.stringify(target),
    __APP_VERSION__: JSON.stringify(process.env.SECRETARY_VERSION ?? ""),
    __APP_BUILD__: JSON.stringify(build),
    // Where releases are looked for; another address is for trying an update out, and never in a release.
    __UPDATES_URL__: JSON.stringify((!release && process.env.SECRETARY_UPDATES_URL) || ""),
    // In a build the values come from the script in <head> (tv-kit/tizen/setup.js), so a released page can use the ones
    // this TV was set up with; the dev server has no such script and gets them as they are.
    ...Object.fromEntries(Object.keys(SETUP).map((name) => [name, command === "build" ? `window.__sectvSetup.${name}` : JSON.stringify(carried[name])])),
  },
}));
