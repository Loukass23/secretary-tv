// What the device's screensaver shows on Android (Screensaver.kt): wide artwork of the profile's titles. Pure but for
// the sending, so it is unit tested.
import { isAndroid, postAndroid } from "@secretary/tv-kit";
import { backdropUrl, type SearchResult, type UnifiedResumeEntry } from "./apps.ts";

export interface SaverItem {
  src: string;
  title: string;
}
const MOST = 24;

/**
 * What is in progress, then the day's titles. For a child, only what the children's collection holds (`folders`): what
 * is in progress there was somebody's choice, but the day's titles are for everyone. None at all is a plain clock.
 */
export function saverItems(kids: boolean, going: readonly UnifiedResumeEntry[], trending: readonly SearchResult[], folders: readonly { name: string; background?: string }[]): SaverItem[] {
  const all: SaverItem[] = kids
    ? folders.flatMap((t) => (t.background ? [{ src: t.background, title: t.name }] : []))
    : [...going, ...trending].map((e) => ({ src: backdropUrl(e).replace("/background/medium/", "/background/big/"), title: e.title.name }));
  const seen = new Set<string>();
  return all.filter((i) => i.src.startsWith("https://") && !seen.has(i.src) && seen.add(i.src)).slice(0, MOST);
}

let last = "";
export function sendSaver(items: SaverItem[]): void {
  const now = JSON.stringify(items);
  if (!isAndroid() || now === last) return;
  last = now;
  postAndroid("saver", { items });
}
