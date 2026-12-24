import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const watchdog = readFileSync(new URL("../tizen/boot-watchdog.js", import.meta.url), "utf8");

/** The device a build is for: SECRETARY_TV_TARGET, set by tv-kit's android.mjs. */
export type TvTarget = "tizen" | "android";

/**
 * The TV loads the build over file://. Rules from docs/lessons.md: relative
 * paths only, no crossorigin attributes, and Samsung's webapis.js added after
 * bundling so Vite never tries to resolve it. Inlines the boot watchdog. The Android shell loads the same build over
 * file:// too, without Samsung's script (docs/android.md).
 */
export function tizenHtml(target: TvTarget = "tizen"): Plugin {
  const vendor = target === "tizen" ? '\n<script src="$WEBAPIS/webapis/webapis.js"></script>' : "";
  return {
    name: "tizen-html",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        let out = html
          .replace(/<(?:script|link)\b[^>]*>/g, (tag) =>
            /\s(?:src|href)="\.\//.test(tag)
              ? tag.replace(/\s+crossorigin(?:=(?:"[^"]*"|'[^']*'))?/, "")
              : tag,
          )
          .replace(
            "<head>",
            // A function, so "$" in the script is not read as a replacement pattern.
            () => `<head>\n<script>\n${watchdog}</script>${vendor}`,
          );
        // A WebView counts in density-scaled pixels (960 across). Laid out 1920 wide and fitted to the screen, with no
        // scale asked for, the page is what a Samsung TV shows; not scalable, or a field that takes focus is zoomed in on.
        if (target === "android") out = out.replace("width=device-width, initial-scale=1", "width=1920, user-scalable=no");
        const absolute = out.match(/\s(?:src|href)="\/(?!\/)[^"]*"/g);
        if (absolute) throw new Error(`absolute asset paths break file:// loading: ${absolute.join(", ")}`);
        return out;
      },
    },
  };
}

export const tizenBuild = {
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Tizen 8, the oldest the manifest accepts.
    target: "chrome108",
    modulePreload: false,
    cssCodeSplit: false,
  },
} as const;
