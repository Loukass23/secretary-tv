import { deleteWatched, type NuvioClient, pullWatched, pushWatched, type WatchedRow } from "@secretary/nuvio";

// Whole-title rows in Nuvio's history, the ones a poster's tick comes from. Some TV apps read only the newest few
// thousand rows, so these are dated now. That date is not when the title was watched: it must never go to another service.

export interface Tick {
  profile: number;
  imdb: string;
  type: "movie" | "series";
  title: string;
  at: number;
}
/** What this Worker added, so that it takes back nothing else. */
export interface TickLog {
  get(profile: number, imdb: string): Tick | undefined;
  add(t: Tick): void;
  remove(profile: number, imdb: string): void;
}

const whole = (rows: readonly WatchedRow[], imdb: string) => rows.filter((r) => r.content_id === imdb && r.season == null && r.episode == null);
const episodes = (rows: readonly WatchedRow[], imdb: string) => rows.filter((r) => r.content_id === imdb && r.season != null).length;

export interface Outcome {
  status: "added" | "already-there" | "removed" | "not-ours" | "has-episodes" | "not-kept";
  /** Where the row is, counted from the newest. */
  position?: number;
  rowsBefore: number;
  rowsAfter?: number;
}

export async function addTick(c: NuvioClient, log: TickLog, t: Tick): Promise<Outcome> {
  if (!/^tt\d+$/.test(t.imdb)) throw new Error("not an IMDb id");
  const before = await pullWatched(c, t.profile);
  if (whole(before, t.imdb).length) return { status: "already-there", rowsBefore: before.length };
  // Written down first: a row whose answer was lost can still be taken back.
  log.add(t);
  await pushWatched(c, t.profile, [{ content_id: t.imdb, content_type: t.type, title: t.title, watched_at: t.at }]);
  const after = await pullWatched(c, t.profile);
  const position = after.findIndex((r) => r.content_id === t.imdb && r.season == null) + 1;
  return { status: position ? "added" : "not-kept", position, rowsBefore: before.length, rowsAfter: after.length };
}

export async function removeTick(c: NuvioClient, log: TickLog, profile: number, imdb: string): Promise<Outcome> {
  const before = await pullWatched(c, profile);
  const mine = log.get(profile, imdb);
  if (!mine || !whole(before, imdb).some((r) => r.watched_at === mine.at)) return { status: "not-ours", rowsBefore: before.length };
  // Not known: whether Nuvio takes a series' episodes away with its whole-title row.
  if (episodes(before, imdb)) return { status: "has-episodes", rowsBefore: before.length };
  await deleteWatched(c, profile, [{ content_id: imdb }]);
  const after = await pullWatched(c, profile);
  if (whole(after, imdb).length) return { status: "not-kept", rowsBefore: before.length, rowsAfter: after.length };
  log.remove(profile, imdb);
  return { status: "removed", rowsBefore: before.length, rowsAfter: after.length };
}

const MOST = 700;

/** Many at once, the first of the list newest. What is there already stays as it is. */
export async function addTicks(c: NuvioClient, log: TickLog, profile: number, items: readonly Pick<Tick, "imdb" | "type" | "title">[], now: number) {
  if (!Number.isInteger(profile) || profile < 1 || profile > 6) throw new Error("no such profile");
  if (!items.length || items.length > MOST) throw new Error(`1 to ${MOST} titles`);
  if (items.some((x) => !/^tt\d+$/.test(x.imdb) || (x.type !== "movie" && x.type !== "series"))) throw new Error("not a title");
  const before = await pullWatched(c, profile);
  const there = new Set(before.filter((r) => r.season == null).map((r) => r.content_id));
  const add = [...new Map(items.map((x) => [x.imdb, x])).values()].filter((x) => !there.has(x.imdb)).map((x, i): Tick => ({ ...x, profile, at: now - i * 1000 }));
  for (const t of add) log.add(t);
  for (let i = 0; i < add.length; i += 200) {
    await pushWatched(c, profile, add.slice(i, i + 200).map((t) => ({ content_id: t.imdb, content_type: t.type, title: t.title, watched_at: t.at })));
  }
  const after = await pullWatched(c, profile);
  const now2 = new Set(after.filter((r) => r.season == null).map((r) => r.content_id));
  return { asked: items.length, added: add.filter((t) => now2.has(t.imdb)).length, notKept: add.filter((t) => !now2.has(t.imdb)).map((t) => t.imdb), rowsBefore: before.length, rowsAfter: after.length };
}
