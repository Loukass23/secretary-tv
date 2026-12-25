// What Continue watching shows, on Secretary's home and in the catalog: the profile's progress (resume.ts) without what
// was only glanced at, what is over and what was watched since. A show whose episode is over goes on with the next one
// that has aired; that one is looked up once and kept. Nothing is taken off Nuvio here.
import { stageOf } from "@secretary/nuvio/src/progress.ts";
import { fetchMeta } from "./cinemeta.ts";
import { nextEpisode } from "./episodes.ts";
import { readMine, sameOwner, writeMine } from "./owner.ts";
import { episodeKey, loadAllResume, loadMarks, type Marks, nextAirs, type ResumeEntry, setCaughtUp, type UnifiedResumeEntry } from "./resume.ts";
import type { CatalogType, Video } from "./types.ts";

const NEXT_KEY = "sectv.resume.next.v1";
const NEXT_MAX = 60;
/** How long "nothing more has aired" is believed. */
const NONE_MS = 12 * 60 * 60_000;
const SHOWN = 20;
const LOOKUPS = 12;

type Episode = NonNullable<ResumeEntry["episode"]>;
type Kept = Record<string, { ep: Episode | null; at: number }>;

/**
 * One entry as it is shown: itself, itself from the start when its episode was only glanced at, "next" when another
 * episode has to take its place, or null. Pure, so it is unit tested.
 */
export function settle(e: UnifiedResumeEntry, marks: Marks): UnifiedResumeEntry | "next" | null {
  const at = e.episode ? marks.episode(e.title.id, e.episode) : marks.film(e.title.id);
  // Watched since; or at a time nobody knows, which is taken for since.
  const seen = at === null || (at !== undefined && at >= e.updated);
  const stage = stageOf(e.posSec, e.durSec);
  if (!e.episode) return seen || stage !== "going" ? null : e;
  if (seen || stage === "done") return "next";
  if (stage === "going") return e;
  const begun = marks.episodes(e.title.id).size > 0;
  // At 0:00 it was put there as the next one.
  if (!(e.posSec > 0)) return begun || e.episode.season > 1 || e.episode.episode > 1 ? e : null;
  return begun && at === undefined ? { ...e, posSec: 0, durSec: 0 } : null;
}

/** The first aired episode after `ep` that is not watched, or null. By number: catalogs differ in their ids. Pure. */
export function nextUnwatched(videos: readonly Video[], ep: Pick<Episode, "season" | "episode">, watched: ReadonlySet<string>, now = Date.now()): Video | null {
  let v = videos.find((x) => x.season === ep.season && x.episode === ep.episode) ?? null;
  while (v) {
    v = nextEpisode(videos, v.id, now);
    if (v && !watched.has(episodeKey(v))) return v;
  }
  return null;
}

const loadNext = (): Kept => readMine<Kept>(NEXT_KEY) ?? {};
const nextKey = (e: UnifiedResumeEntry) => `${e.title.id}|${episodeKey(e.episode!)}`;

function pass(all: readonly UnifiedResumeEntry[], now = Date.now()): { list: UnifiedResumeEntry[]; ask: UnifiedResumeEntry[] } {
  const [marks, kept] = [loadMarks(), loadNext()];
  const [list, ask]: [UnifiedResumeEntry[], UnifiedResumeEntry[]] = [[], []];
  for (const e of all) {
    const s = settle(e, marks);
    if (s !== "next") {
      if (s) list.push(s);
      continue;
    }
    const n = kept[nextKey(e)];
    if (n?.ep && !marks.episodes(e.title.id).has(episodeKey(n.ep))) list.push({ ...e, episode: n.ep, posSec: 0, durSec: 0 });
    else if (!n || n.ep || now - n.at > NONE_MS) ask.push(e);
  }
  return { list: list.slice(0, SHOWN), ask };
}

/** Continue watching as this TV knows it now. */
export const continueWatching = (ids?: ReadonlySet<string>): UnifiedResumeEntry[] => pass(loadAllResume(ids, Infinity)).list;

/** The same for a list that is not kept here (the home server's). */
export const settled = (list: readonly UnifiedResumeEntry[]): UnifiedResumeEntry[] => pass(list).list;

const asking = new Set<string>();

/** Looks up the episodes that follow those that are over; true when Continue watching has more to show for it. */
export async function findNext(
  videosOf: (type: CatalogType, id: string) => Promise<readonly Video[] | undefined> = (type, id) => fetchMeta(type, id).then((t) => t?.videos),
  now = Date.now(),
): Promise<boolean> {
  const still = sameOwner();
  const ask = pass(loadAllResume(undefined, Infinity), now).ask.filter((e) => !asking.has(nextKey(e))).slice(0, LOOKUPS);
  if (!ask.length) return false;
  for (const e of ask) asking.add(nextKey(e));
  const got = await Promise.all(ask.map((e) => videosOf(e.type, e.title.id).catch(() => undefined)));
  for (const e of ask) asking.delete(nextKey(e));
  if (!still()) return false;
  const [marks, kept] = [loadMarks(), loadNext()];
  let more = false;
  ask.forEach((e, i) => {
    const videos = got[i];
    // Not answered: asked again on the next return home.
    if (!videos?.length) return;
    const v = nextUnwatched(videos, e.episode!, marks.episodes(e.title.id), now);
    kept[nextKey(e)] = { ep: v && { id: v.id, season: v.season, episode: v.episode, name: v.name }, at: now };
    if (v) more = true;
    else setCaughtUp(e.title.id, true, nextAirs(videos, now));
  });
  const old = Object.keys(kept).sort((a, b) => kept[b].at - kept[a].at).slice(NEXT_MAX);
  for (const k of old) delete kept[k];
  writeMine(NEXT_KEY, kept);
  return more;
}
