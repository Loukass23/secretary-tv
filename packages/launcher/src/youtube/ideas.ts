// Channels to follow (docs/youtube.md, "Channels"): the best followed ones of a subject, and those YouTube puts beside what
// was watched here. `asks` are the words YouTube is asked with: one word finds channels of any country.
import { type Channel, followersOf, type Subscription, type Video } from "@secretary/youtube";
import type { YoutubeApi } from "./api.ts";
import type { Seen } from "./library.ts";

/** Named as the ready groups are (channel-lists.ts). */
export const SUBJECTS: readonly { key: string; asks: { fr: string; en: string } }[] = [
  { key: "News", asks: { fr: "journal actualités france info", en: "world news" } },
  { key: "Cooking", asks: { fr: "recettes de cuisine", en: "cooking" } },
  { key: "Science", asks: { fr: "vulgarisation scientifique", en: "science" } },
  { key: "Documentaries", asks: { fr: "histoire documentaire", en: "documentary" } },
  { key: "Games", asks: { fr: "jeux vidéo gaming français", en: "video game reviews" } },
  { key: "Tech", asks: { fr: "test high tech smartphone", en: "technology reviews" } },
  { key: "Sport", asks: { fr: "résumé match sport", en: "sports" } },
  { key: "DIY", asks: { fr: "bricolage maison tuto", en: "woodworking diy" } },
  { key: "Travel", asks: { fr: "voyage vlog découverte", en: "travel vlogs" } },
  { key: "Comedy", asks: { fr: "humour sketch", en: "stand up comedy" } },
];

export const wordsFor = (subject: string, lang: "fr" | "en"): string => SUBJECTS.find((s) => s.key === subject)?.asks[lang] ?? subject;

/** The best followed first: YouTube puts first whoever has the words in their name. */
export const best = (channels: readonly Channel[]): Channel[] => [...channels].sort((a, b) => followersOf(b) - followersOf(a));

/** How many of the last videos watched are asked about. */
const SEEDS = 4;
const NEAR_MAX = 18;

/** The channels beside what was watched, the most often there first, without those followed. */
export function near(beside: readonly (readonly Video[])[], followed: ReadonlySet<string>): Subscription[] {
  const found = new Map<string, { c: Subscription; n: number }>();
  for (const list of beside) {
    // Once for each list: a channel that fills one is not closer for it.
    for (const c of new Map(list.flatMap((v) => (v.channelId && !followed.has(v.channelId) ? [[v.channelId, { id: v.channelId, name: v.channel }] as const] : []))).values()) {
      const had = found.get(c.id);
      if (had) had.n++;
      else found.set(c.id, { c, n: 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.n - a.n).slice(0, NEAR_MAX).map((x) => x.c);
}

export async function nearWatched(api: YoutubeApi, history: readonly Seen[], followed: ReadonlySet<string>): Promise<Subscription[]> {
  const seeds = history.filter((s) => !s.video.live).slice(0, SEEDS);
  const got = await Promise.all(seeds.map((s) => api.related(s.video.id).catch(() => [])));
  return near(got, followed);
}
