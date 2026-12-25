// The profile's own lists on Nuvio Cloud (docs/nuvio-cloud.md): the page's one client, and what resume.ts and library.ts
// sync through it. Secretary's first bundle has this and not the rest of lib/cloud.ts, which brings the addon client.
import {
  addToLibrary,
  createClient,
  deleteProgress,
  deleteWatched,
  type NuvioClient,
  nuvioConfig,
  progressKey,
  pullLibrary,
  pullProgress,
  pullWatched,
  pushProgress,
  pushWatched,
  removeFromLibrary,
  stageOf,
  toItems,
  toRow,
  watchedDates,
  watchedEpisodeKeys,
  watchedTitleIds,
  withMeta,
} from "@secretary/nuvio";
import { readJson, writeJson } from "@secretary/tv-kit";
import type { LibraryEntry, LibraryRemote } from "./library.ts";
import type { ResumeRemote, UnifiedResumeEntry } from "./resume.ts";
import type { CatalogType, Title, Video } from "./types.ts";

declare const __NUVIO_URL__: string | undefined;
declare const __NUVIO_KEY__: string | undefined;
declare const __SYNC_BACKEND__: string | undefined;

const kv = { get: readJson, set: writeJson };

/**
 * The Nuvio client. A live binding: embedded in Nest (docs/embedding-catalog.md) it is swapped for Nest's own through
 * `shareCloud`, so the page holds one session in memory, one refresh and one profile instead of two that can disagree.
 */
export let cloud: NuvioClient = createClient({
  config: nuvioConfig(
    typeof __NUVIO_URL__ !== "undefined" ? __NUVIO_URL__ : "",
    typeof __NUVIO_KEY__ !== "undefined" ? __NUVIO_KEY__ : "",
  ),
  kv,
});

/** Embedded: use the host's client from now on (the party API follows, it reads `cloud` when it is called). */
export function shareCloud(host: NuvioClient): void {
  cloud = host;
}

/** "secretary" builds keep the home server as the only backend (dev and tests). */
export const cloudEnabled = !(typeof __SYNC_BACKEND__ !== "undefined" && __SYNC_BACKEND__ === "secretary");

/** The account and profile this app's local lists belong to. */
export const owner = () => {
  const s = cloud.session.get();
  return s && !s.anonymous ? `${s.userId}:${cloud.session.profile()}` : null;
};

const contentType = (type: CatalogType) => (type === "movie" ? "movie" : "series");
/** The newest titles in progress that are looked up: more than any list shows. */
const PULL_MAX = 60;

/** Resume and watched sync with the signed-in profile; every call fails soft (the lists stay local). */
export function nuvioRemote(appType: CatalogType): ResumeRemote {
  const live = () => cloudEnabled && cloud.session.signedIn();
  const profile = () => cloud.session.profile();
  return {
    async pull(known) {
      if (!live()) return null;
      try {
        // A film that is over, or hardly begun, is not in progress: its name and art need not be asked for.
        const items = toItems(await pullProgress(cloud, profile()), known).filter((e) => e.episode || stageOf(e.posSec, e.durSec) === "going").slice(0, PULL_MAX);
        return (await withMeta(items, kv)) as UnifiedResumeEntry[];
      } catch {
        return null;
      }
    },
    async push(entries) {
      if (!live()) return false;
      try {
        await pushProgress(cloud, profile(), entries.map(toRow));
        return true;
      } catch {
        return false;
      }
    },
    async finished(type: CatalogType, title: Title, episode?: Pick<Video, "season" | "episode">) {
      if (!live()) return;
      const [c, p] = [cloud, profile()];
      try {
        await pushWatched(c, p, [
          {
            content_id: title.id,
            content_type: contentType(type),
            title: title.name,
            ...(episode ? { season: episode.season, episode: episode.episode } : {}),
            watched_at: Date.now(),
          },
        ]);
        await deleteProgress(c, p, [progressKey(title.id, episode?.season, episode?.episode)]);
      } catch {
        // The next sync pushes the local state again.
      }
    },
    async watched(id: string, watched: boolean, type: CatalogType = appType) {
      if (!live()) return;
      try {
        if (watched) {
          await pushWatched(cloud, profile(), [{ content_id: id, content_type: contentType(type), watched_at: Date.now() }]);
        } else {
          await deleteWatched(cloud, profile(), [{ content_id: id }]);
        }
      } catch {
        // Kept locally.
      }
    },
    async forget(id: string) {
      if (!live()) return true;
      const [c, p] = [cloud, profile()];
      try {
        const rows = (await pullProgress(c, p)).filter((r) => r.content_id === id);
        await deleteProgress(c, p, rows.map((r) => progressKey(r.content_id, r.season, r.episode)));
        return true;
      } catch {
        return false;
      }
    },
    async pullWatched() {
      if (!live()) return null;
      try {
        const rows = await pullWatched(cloud, profile());
        return { titles: watchedTitleIds(rows), episodes: watchedEpisodeKeys(rows), dates: watchedDates(rows) };
      } catch {
        return null;
      }
    },
  };
}

/** A stable id for this app on this TV, attached to library changes so other devices can tell where they came from. */
export function installId(): string {
  const key = "sectv.nuvio.installId";
  let id = readJson<string>(key);
  if (!id) {
    id = `secretary-tv-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
    writeJson(key, id);
  }
  return id;
}

/** My List synced with the profile's library; changes go in the order they were made. */
export function nuvioLibrary(): LibraryRemote {
  const live = () => cloudEnabled && cloud.session.signedIn();
  return {
    async pull() {
      if (!live()) return null;
      try {
        return (await pullLibrary(cloud, cloud.session.profile())) as LibraryEntry[];
      } catch {
        return null;
      }
    },
    async apply(changes) {
      if (!live()) return false;
      const [client, p] = [cloud, cloud.session.profile()];
      try {
        for (const c of changes) {
          if (c.op === "add") await addToLibrary(client, p, [c.entry], installId());
          else await removeFromLibrary(client, p, [{ type: c.type, title: { id: c.id, name: "", year: "", rating: "" } }], installId());
        }
        return true;
      } catch {
        return false;
      }
    },
  };
}
