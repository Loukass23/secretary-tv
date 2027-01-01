import { isAndroid, readJson, writeJson } from "@secretary/tv-kit";
import { readMine, writeMine } from "../lib/owner.ts";
import { createDeadLinks } from "../lib/deadlinks.ts";
import { createSkipFinder } from "../lib/skip.ts";
import { createSourcePrefs } from "../lib/sourcepref.ts";
import { playable } from "../lib/plugins.ts";
import { createAndroidPlayer } from "./android.ts";
import { createAvplayPlayer } from "./avplay.ts";
import type { SoundWish } from "./tracks.ts";
import type { PlayerEvents, TvPlayer } from "./types.ts";
import { webapis } from "./webapis.ts";

/** Sources that failed to play in the last six hours (lib/deadlinks.ts), shared by the detail page and the player. */
export const deadLinks = createDeadLinks({ get: readJson, set: writeJson });
/** Where episodes' intros, recaps and credits are (lib/skip.ts). */
export const skipFinder = createSkipFinder({ kv: { get: readJson, set: writeJson } });

/** The viewer's source per title (lib/sourcepref.ts), shared by the detail page, the player and Next. */
export const sourcePrefs = createSourcePrefs({ get: readMine, set: writeMine });
export const isDead = (s: Parameters<typeof deadLinks.get>[0]) => deadLinks.get(s) != null;

/** Handlers the player calls. Reassigned by whichever view owns the player now. */
export function noopEvents(): PlayerEvents {
  return { onTime() {}, onEnded() {}, onBuffering() {}, onError() {} };
}

/** The TV's own player: AVPlay on Samsung, ExoPlayer in the Android shell; null in a desktop browser. */
export function makePlayer(events: PlayerEvents): TvPlayer | null {
  if (isAndroid()) return createAndroidPlayer(events);
  const api = webapis();
  if (!api) return null;
  return createAvplayPlayer({ api, events, screen: window.screen, doc: document });
}

/**
 * Prepare-ahead cut OK-to-first-frame from 5.1 s to 0.8 s on the reference TV
 * (docs/performance.md), so it is on unless localStorage sectv.prepareAhead is false. It is the one switch for work a
 * title page does before the viewer asks: the source search for what Play would start, once the page rests, and the
 * decoder prepared with its top source. Off, a title page searches only on Play or Sources.
 */
export const prepareAheadEnabled = () => readJson<boolean>("sectv.prepareAhead") !== false;

interface Preloaded {
  url: string;
  startSec: number;
  player: TvPlayer;
  events: PlayerEvents;
  ready: Promise<void>;
}

let pre: Preloaded | null = null;

/** Opens and prepares `url` behind the detail page. The decoder is held until used or cancelled. */
export function preload(url: string, startSec: number, sound?: SoundWish): void {
  if (pre?.url === url && pre.startSec === startSec) return;
  cancelPreload();
  const events = noopEvents();
  const player = makePlayer(events);
  if (!player) return;
  // A plugin torrent becomes a link here, so preparing ahead also covers the debrid round trip.
  const ready = playable(url).then((link) => player.load(link, startSec, sound));
  const entry: Preloaded = { url, startSec, player, events, ready };
  pre = entry;
  ready.catch(() => {
    if (pre === entry) cancelPreload();
  });
}

/** Hands the prepared player over, or null when `url` or `startSec` was not preloaded. */
export function consumePreload(url: string, startSec?: number): Preloaded | null {
  if (!pre) return null;
  if (pre.url !== url || (startSec !== undefined && pre.startSec !== startSec)) {
    cancelPreload();
    return null;
  }
  const taken = pre;
  pre = null;
  return taken;
}

export function cancelPreload(): void {
  if (!pre) return;
  const old = pre;
  pre = null;
  old.player.stop();
}
