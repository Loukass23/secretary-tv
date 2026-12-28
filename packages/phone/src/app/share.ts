// What another app shared with this one (docs/phone.md, "Installing"): the service worker keeps it for a moment, so it never
// leaves the phone. A page of IMDb or TMDB is a title; anything else is words to search for.
import { isVideoId } from "../relay/protocol.ts";
import type { CatalogType } from "./data.ts";

export interface Shared {
  title?: string;
  text?: string;
  url?: string;
}
export type Meant =
  | { is: "imdb"; id: string }
  | { is: "tmdb"; type: CatalogType; id: string; words: string }
  /** `id` when it is one video, and not a channel or a list. */
  | { is: "youtube"; id?: string }
  | { is: "words"; words: string }
  | null;

const LINK = /https?:\/\/[^\s<>"]+/gi;
const YOUTUBE = /(?:^|\.)(?:youtube\.com|youtu\.be)$/;
const videoOf = (u: URL): string | undefined => {
  const [first, second] = u.pathname.split("/").filter(Boolean);
  const id = u.hostname.toLowerCase().endsWith("youtu.be") ? first : first === "watch" ? u.searchParams.get("v") : /^(?:shorts|live|embed)$/.test(first ?? "") ? second : null;
  return isVideoId(id) ? id : undefined;
};
/** Pages whose address has the title's name in it. */
const NAMED = /^\/(?:[a-z]{2}\/)?(?:film|movies|shows|movie|show|tv)\/(?:\d+-)?([a-z0-9-]{2,80})/i;

const unslug = (s: string) => s.replace(/-+/g, " ").replace(/\b(?:19|20)\d{2}$/, "").trim();
/** A page's title without what sites put around the film's name. */
export const cleanWords = (s: string): string =>
  s.replace(LINK, " ").replace(/\s[-–—|·•]\s(?:IMDb|The Movie Database|TMDB|Letterboxd|Trakt|AlloCiné|Rotten Tomatoes|Google).*$/i, " ").replace(/\((?:[^)]*\s)?(?:19|20)\d{2}[^)]*\)/g, " ").replace(/⭐.*$/u, " ").replace(/\s+/g, " ").trim().slice(0, 100);

export function readShared({ title = "", text = "", url = "" }: Shared): Meant {
  const links = [url, ...(text.match(LINK) ?? []), ...(title.match(LINK) ?? [])].flatMap((l) => {
    try {
      return [new URL(l.replace(/[).,;!]+$/, ""))];
    } catch {
      return [];
    }
  });
  const said = cleanWords(title) || cleanWords(text);
  for (const u of links) {
    const host = u.hostname.toLowerCase();
    const imdb = /(?:^|\.)imdb\.com$/.test(host) && /\/title\/(tt\d{5,12})(?:\/|$)/.exec(u.pathname);
    if (imdb) return { is: "imdb", id: imdb[1] };
    const tmdb = /(?:^|\.)themoviedb\.org$/.test(host) && /\/(movie|tv)\/(\d{1,9})(?:-([^/]+))?/.exec(u.pathname);
    if (tmdb) return { is: "tmdb", type: tmdb[1] === "movie" ? "movie" : "series", id: `tmdb:${tmdb[1]}:${tmdb[2]}`, words: tmdb[3] ? unslug(tmdb[3]) : said };
    if (YOUTUBE.test(host)) return { is: "youtube", ...(videoOf(u) && { id: videoOf(u) }) };
  }
  if (said) return { is: "words", words: said };
  const slug = links.map((u) => NAMED.exec(u.pathname)?.[1]).find(Boolean);
  return slug ? { is: "words", words: unslug(slug) } : null;
}

const BOX = "secretary-share";
/** Takes what was shared, once. */
export async function takeShared(): Promise<Shared | null> {
  if (!("caches" in globalThis)) return null;
  const box = await caches.open(BOX);
  const hit = await box.match("/shared");
  await box.delete("/shared");
  return hit ? ((await hit.json().catch(() => null)) as Shared | null) : null;
}
