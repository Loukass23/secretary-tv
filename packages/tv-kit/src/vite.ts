import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const script = (name: string) => readFileSync(new URL(`../tizen/${name}.js`, import.meta.url), "utf8");
const watchdog = script("boot-watchdog");
/** The two that are handed something: a function expression each, after their comment. */
const call = (name: string, ...args: unknown[]) => `${script(name).trimEnd()}(${args.map((a) => JSON.stringify(a).replaceAll("<", "\\u003c")).join(", ")});`;

/** The device a build is for: SECRETARY_TV_TARGET, set by tv-kit's android.mjs. */
export type TvTarget = "tizen" | "android";

export interface TvPage {
  /** The names of the keys and addresses the code reads (launcher/setup.ts). */
  names: readonly string[];
  /** Their values in a build of the owner's own; null in a released one, which uses what the TV kept (tizen/setup.js). */
  carried: Record<string, string> | null;
  /** This build's number, and the number of its package's permissions and set-up (launcher package.json, tizen.shell). */
  build?: number;
  shell?: number;
}

/**
 * The TV loads the build over file://. Rules from docs/lessons.md: relative
 * paths only, no crossorigin attributes, and Samsung's webapis.js added after
 * bundling so Vite never tries to resolve it. Inlines the boot watchdog, the TV's keys and, for Samsung, the choice
 * between this page and a newer one the TV downloaded. The Android shell loads the same build over file:// too, without
 * Samsung's script and that choice (docs/android.md).
 */
export function tizenHtml(target: TvTarget = "tizen", page: TvPage = { names: [], carried: null }): Plugin {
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
            () => `<head>\n<script>\n${call("setup", page.names, page.carried)}\n</script>\n<script>\n${watchdog}</script>${vendor}`,
          );
        if (target === "tizen") out = choosePage(out, page);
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

/** Hands the page's own script and styles to tizen/page.js, which starts them or a newer page kept on the TV. */
function choosePage(html: string, { build = 0, shell = 0 }: TvPage): string {
  const js = /[ \t]*<script type="module"[^>]*\ssrc="(\.\/[^"]+)"[^>]*><\/script>\n?/.exec(html);
  if (!js) return html;
  const css = /[ \t]*<link rel="stylesheet"[^>]*\shref="(\.\/[^"]+)"[^>]*>\n?/.exec(html);
  const start = `<script>\n${call("page", { js: js[1], css: css?.[1] ?? "", build, shell })}\n</script>\n`;
  return (css ? html.replace(css[0], "") : html).replace(js[0], () => start);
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
