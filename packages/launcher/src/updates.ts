// New versions of Secretary, from the app itself (docs/releases.md): once a day the TV asks GitHub for the newest
// release, Settings › Updates shows it, and OK installs it. Android's own installer takes the APK (Updates.kt). Samsung
// lets no app install a package, so there the page is swapped for the release's (tv-kit/tizen/page.js starts it).
// Everything outside comes in through `UpdateDeps`, so this is unit tested.
import { kidsMode } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { isAndroid, onAndroid, postAndroid } from "@secretary/tv-kit";

declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILD__: number | undefined;
declare const __UPDATES_URL__: string | undefined;

const RELEASES = "https://github.com/Loukass23/secretary-tv/releases";
const DAY_MS = 24 * 60 * 60_000;
const TICK_MS = 30 * 60_000;
/** What was read last, and when. */
const SEEN = "sectv.updates";
/** The page a Samsung TV downloaded: this, `.js` and `.css` (tv-kit/tizen/page.js reads them). */
const PAGE = "sectv.page";
/** As in page.js: a page that failed to start this often is not started again. */
const TRIES = 2;

export interface ReleaseFile {
  url: string;
  bytes: number;
  sha256: string;
}
export interface Release {
  version: string;
  /** Minutes since 1970 when it was built: a TV is offered only a higher one than its own. */
  build: number;
  notes: string[];
  android: ReleaseFile | null;
  /** `needs`: the Samsung package this page asks for (launcher package.json, tizen.shell). */
  page: (ReleaseFile & { needs: number }) | null;
}

/** Why something did not work; Settings has the words (updates-settings.tsx). */
export type Why = "network" | "damaged" | "refused" | "room";
export type Phase =
  | { phase: "idle" | "checking" | "installing" | "allow" | "restart" }
  | { phase: "loading"; part: number }
  | { phase: "failed"; why: Why };

export interface UpdateState {
  version: string;
  /** The newest release, when it is newer than what runs here. */
  offer: Release | null;
  /** It is out of this app's reach: a Samsung package has to be installed from the computer first. */
  byComputer: boolean;
  /** It was tried here and never came to a first screen. */
  gaveUp: boolean;
  /** When GitHub last answered, 0 never. */
  at: number;
  /** A downloaded page is running, with the packaged one still there to go back to. */
  swapped: boolean;
  now: Phase;
}

export interface Updates {
  state(): UpdateState;
  check(): Promise<void>;
  install(): Promise<void>;
  /** Samsung: back to the page that came with the package. */
  goBack(): void;
  subscribe(fn: () => void): () => void;
}

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}
interface KeptPage {
  version: string;
  build: number;
  needs: number;
  js: number;
  css: number;
  starts: number;
}

export interface UpdateDeps {
  version: string;
  build: number;
  source: string;
  store: Store;
  fetch: typeof fetch;
  now(): number;
  /** The package the page runs in on a Samsung TV; null when it cannot swap its page (an older one). */
  own: { build: number; shell: number } | null;
  /** On Android: hands the APK to the shell, which reports through `heard`. */
  android: { install(file: ReleaseFile): void } | null;
  restart(): void;
}

const isFile = (f: unknown, source: string): f is ReleaseFile => {
  const x = f as ReleaseFile | null;
  return !!x && typeof x.url === "string" && x.url.startsWith(`${source}/download/`) && !x.url.includes("..") && Number.isInteger(x.bytes) && x.bytes > 0 && /^[0-9a-f]{64}$/.test(x.sha256);
};

/** `latest.json` (tv-kit/scripts/release.mjs), or null when it is not one: files from anywhere else are left out. */
export function parseRelease(raw: unknown, source: string): Release | null {
  const r = raw as Partial<Release> | null;
  if (!r || typeof r.version !== "string" || !/^\d+\.\d+\.\d+$/.test(r.version) || !Number.isInteger(r.build)) return null;
  const page = isFile(r.page, source) && Number.isInteger(r.page.needs) ? r.page : null;
  return {
    version: r.version,
    build: r.build!,
    notes: (Array.isArray(r.notes) ? r.notes : []).filter((n): n is string => typeof n === "string").slice(0, 8).map((n) => n.slice(0, 160)),
    android: isFile(r.android, source) ? r.android : null,
    page,
  };
}

class Failed extends Error {
  why: Why;
  constructor(why: Why) {
    super(why);
    this.why = why;
  }
}

async function download(f: typeof fetch, file: ReleaseFile, part: (n: number) => void): Promise<Uint8Array> {
  const res = await f(file.url, { cache: "no-store" }).catch(() => null);
  if (!res?.ok || !res.body) throw new Failed("network");
  const out = new Uint8Array(file.bytes);
  let at = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new Failed("network"); });
    if (done) break;
    if (at + value.length > out.length) throw new Failed("damaged");
    out.set(value, at);
    at += value.length;
    part(at / out.length);
  }
  if (at !== out.length) throw new Failed("network");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", out));
  if ([...hash].map((b) => b.toString(16).padStart(2, "0")).join("") !== file.sha256) throw new Failed("damaged");
  return out;
}

export function createUpdates(d: UpdateDeps): Updates & { heard(e: Record<string, unknown>): void; due(): boolean; tidy(): void } {
  const listeners = new Set<() => void>();
  const read = <T>(key: string): T | null => {
    try {
      return JSON.parse(d.store.getItem(key) ?? "null") as T | null;
    } catch {
      return null;
    }
  };
  const seen = read<{ at?: unknown; release?: unknown }>(SEEN);
  let at = typeof seen?.at === "number" ? seen.at : 0;
  let release = parseRelease(seen?.release, d.source);
  let now: Phase = { phase: "idle" };
  const go = (next: Phase) => {
    now = next;
    for (const l of [...listeners]) l();
  };
  const kept = () => read<KeptPage>(PAGE);
  const offer = () => (release && release.build > d.build && (d.android ? release.android : release.page) ? release : null);
  const byComputer = (r: Release | null) => !!r && !d.android && (!d.own || r.page!.needs > d.own.shell);

  /** Kept whole or not at all: page.js starts only what `PAGE` describes, so that is written last. */
  const keep = (r: Release, bytes: Uint8Array) => {
    const p = JSON.parse(new TextDecoder().decode(bytes)) as { build: number; js: string; css: string };
    if (p.build !== r.build || typeof p.js !== "string" || typeof p.css !== "string" || !p.js) throw new Failed("damaged");
    try {
      d.store.removeItem(PAGE);
      d.store.setItem(`${PAGE}.js`, p.js);
      d.store.setItem(`${PAGE}.css`, p.css);
      d.store.setItem(PAGE, JSON.stringify({ version: r.version, build: r.build, needs: r.page!.needs, js: p.js.length, css: p.css.length, starts: 0 } satisfies KeptPage));
    } catch {
      forget();
      throw new Failed("room");
    }
  };
  const forget = () => [PAGE, `${PAGE}.js`, `${PAGE}.css`].forEach((k) => d.store.removeItem(k));

  return {
    state() {
      const o = offer();
      const page = d.android ? null : kept();
      return {
        version: d.version,
        offer: o,
        byComputer: byComputer(o),
        gaveUp: !!o && page?.build === o.build && page.starts >= TRIES,
        at,
        swapped: !d.android && !!d.own && d.build > d.own.build,
        now,
      };
    },
    /** A page older than the package it is kept beside is never started again: its room is given back. */
    tidy() {
      const page = kept();
      if (page && d.own && page.build <= d.own.build) forget();
    },
    /** A day since GitHub last answered. A clock set back counts as one too. */
    due: () => Math.abs(d.now() - at) >= DAY_MS,
    async check() {
      if (now.phase !== "idle" && now.phase !== "failed") return;
      go({ phase: "checking" });
      try {
        const res = await d.fetch(`${d.source}/latest/download/latest.json`, { cache: "no-store" });
        // No release yet is an answer like any other.
        const next = res.status === 404 ? null : parseRelease(res.ok ? await res.json() : null, d.source);
        if (!next && res.status !== 404) throw new Failed("network");
        release = next;
        at = d.now();
        d.store.setItem(SEEN, JSON.stringify({ at, release }));
        go({ phase: "idle" });
      } catch {
        go({ phase: "failed", why: "network" });
      }
    },
    async install() {
      const r = offer();
      if (now.phase === "restart") return d.restart();
      if (!r || byComputer(r) || (now.phase !== "idle" && now.phase !== "failed" && now.phase !== "allow")) return;
      go({ phase: "loading", part: 0 });
      if (d.android) return d.android.install(r.android!);
      try {
        // Drawn again at every whole percent, not at every piece.
        let shown = 0;
        keep(r, await download(d.fetch, r.page!, (part) => {
          if (part - shown < 0.01) return;
          shown = part;
          go({ phase: "loading", part });
        }));
        go({ phase: "restart" });
      } catch (err) {
        go({ phase: "failed", why: err instanceof Failed ? err.why : "damaged" });
      }
    },
    goBack() {
      forget();
      d.restart();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    /** What the Android shell says of the install (Updates.kt). */
    heard(e) {
      if (e.state === "loading") go({ phase: "loading", part: Number(e.part) || 0 });
      else if (e.state === "installing" || e.state === "allow" || e.state === "idle") go({ phase: e.state });
      else if (e.state === "failed") go({ phase: "failed", why: (["network", "damaged", "refused", "room"] as const).find((w) => w === e.why) ?? "refused" });
    },
  };
}

const browser = typeof window !== "undefined";
const live = createUpdates({
  version: typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "",
  build: typeof __APP_BUILD__ !== "undefined" ? __APP_BUILD__ : 0,
  source: (typeof __UPDATES_URL__ !== "undefined" && __UPDATES_URL__) || RELEASES,
  store: browser && typeof localStorage !== "undefined" ? localStorage : { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  fetch: (...a) => fetch(...a),
  now: () => Date.now(),
  own: (globalThis as { __sectvOwn?: UpdateDeps["own"] }).__sectvOwn ?? null,
  android: isAndroid() ? { install: (file) => postAndroid("update", { ...file }) } : null,
  restart: () => location.reload(),
});
export const updates: Updates = live;

let playing = false;
/** Something plays (app.tsx): no asking meanwhile. */
export const notePlaying = (on: boolean): void => void (playing = on);

/** Asks once a day, when nothing plays and no child is watching. */
export function startUpdates(): void {
  // The dev server and the workbench have no build number, and nothing to update.
  if (typeof __APP_BUILD__ === "undefined" || !__APP_BUILD__) return;
  if (isAndroid()) onAndroid("update", live.heard);
  live.tidy();
  const tick = () => {
    if (live.due() && !playing && !kidsMode()) void live.check().then(() => live.state().now.phase === "failed" && live.heard({ state: "idle" }));
  };
  setTimeout(tick, 60_000);
  setInterval(tick, TICK_MS);
}
