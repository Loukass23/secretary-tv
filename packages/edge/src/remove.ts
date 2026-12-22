import { deleteWatched, type NuvioClient, pullWatched, pushWatched, type WatchedRow } from "@secretary/nuvio";
import { epKey } from "./sync.ts";

const MOST = 100;
const keyOf = (r: WatchedRow) => (r.season == null || r.episode == null ? r.content_id : epKey(r.content_id, r.season, r.episode));
const count = (rows: readonly WatchedRow[]) => new Map(rows.map((r) => [keyOf(r), r]));

/**
 * Takes single episodes out of Nuvio's history. Without `go` it only says which. The rows are handed to `keep` before
 * they are deleted, and everything else is compared after: a delete that took more is put back at once.
 */
export async function removeEpisodes(c: NuvioClient, profile: number, keys: readonly string[], go: boolean, keep: (rows: WatchedRow[]) => void) {
  if (!keys.length || keys.length > MOST || keys.some((k) => !/^tt\d+:\d+:\d+$/.test(k))) throw new Error(`1 to ${MOST} episodes`);
  const before = await pullWatched(c, profile);
  const wanted = new Set(keys);
  const rows = before.filter((r) => wanted.has(keyOf(r))).map(({ content_id, content_type, title, season, episode, watched_at }) => ({ content_id, content_type, title: title ?? "", season, episode, watched_at }) as WatchedRow);
  if (!go) return { would: rows.map(keyOf), notThere: keys.filter((k) => !rows.some((r) => keyOf(r) === k)), rows: before.length };
  if (!rows.length) return { removed: 0, rows: before.length };
  keep(rows);
  await deleteWatched(c, profile, rows.map((r) => ({ content_id: r.content_id, season: r.season!, episode: r.episode! })));
  const after = count(await pullWatched(c, profile));
  const lost = [...count(before)].filter(([k]) => !wanted.has(k) && !after.has(k)).map(([, r]) => r);
  if (lost.length) await pushWatched(c, profile, lost.slice(0, 500).map(({ content_id, content_type, title, season, episode, watched_at }) => ({ content_id, content_type, title: title ?? "", ...(season == null ? {} : { season, episode }), watched_at })));
  return { removed: rows.filter((r) => !after.has(keyOf(r))).length, stillThere: rows.filter((r) => after.has(keyOf(r))).length, alsoLostAndPutBack: lost.length, rowsBefore: before.length, rowsAfter: after.size };
}
