// Secretary Edge and MDBList in memory, for the tests and the demo.
import type { IdRow } from "@secretary/edge/src/ids.ts";

const lists = (catalogId: string, title: string) => ({ provider: "addon", addonId: "org.secretary.edge", addonBaseUrl: "$BASE", type: "anime", catalogId, catalogName: title, title });
export const KIT = [
  { id: "kit-anime", title: "Discover - Anime", viewMode: "TABBED_GRID", folders: [
    { id: "w", title: "Watchlist", coverImageUrl: "$ORIGIN/art/w.webp", sources: [lists("discover.watchlist", "Watchlist"), lists("discover.watching", "Watching")] },
    { id: "t", title: "Trending", coverImageUrl: "$ORIGIN/art/t.webp", heroBackdropUrl: "$ORIGIN/art/th.webp", sources: [lists("discover.trending", "Trending")] },
  ] },
  { id: "kit-studios", title: "Anime Studios", viewMode: "TABBED_GRID", folders: [{ id: "m", title: "MAPPA", coverImageUrl: "$ORIGIN/art/m.webp", sources: [lists("studio.mappa", "MAPPA")] }] },
  { id: "sectv:streaming", title: "Streaming services", viewMode: "ROWS", folders: [{ id: "sectv:streaming:netflix", title: "Netflix", coverImageUrl: "$ORIGIN/art/n.webp", sources: [lists("service.netflix.films", "Films")] }] },
];

const kids = (title: string) => [{ id: "sectv:kids", title, folders: [{ id: "sectv:kids:films", title: "Films", coverImageUrl: "$ORIGIN/art/k.webp", sources: [{ ...lists("kids.films", "Films"), type: "movie" }] }] }];
export const KIDS_KIT = { en: kids("Kids"), fr: kids("Enfants") };

const one = (id: string, title: string, catalogId: string) => ({ id, title, folders: [{ id: `${id}:a`, title: "A", coverImageUrl: "$ORIGIN/art/a.webp", sources: [{ ...lists(catalogId, "A"), type: "movie" }] }] });
export const FILMS_KIT = Object.fromEntries((["en", "fr"] as const).map((l) => [l, [one("sectv:discover", l === "fr" ? "Découvrir" : "Discover", "film.watchlist"), one("sectv:directors", "Directors", "film.from-x")]]));

export interface FakeMdblist {
  films: { imdb: string; title: string; at: string }[];
  /** `finished`: every aired episode is watched. */
  shows: { imdb: string; title: string; finished: boolean; episodes: { s: number; e: number; at: string }[] }[];
}

export function fakeEdge(url: string, key: string, mdblist: Record<string, FakeMdblist> = {}, idmap: IdRow[] = []) {
  const tenants = new Map<string, Record<string, string | boolean>>();
  const state: { down: string; memory: unknown; old?: boolean } = { down: "", memory: { base: null, ticks: {} } };
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  const f = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(input));
    if (state.down && u.href.includes(state.down)) return json({ error: "down" }, 500);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (u.origin === url) {
      if (u.pathname === "/kit.json") return json(KIT);
      if (u.pathname === "/kit-kids.json") return json(KIDS_KIT);
      if (u.pathname === "/kit-films.json") return json(FILMS_KIT);
      if (u.pathname === "/kit-general.json") return json(FILMS_KIT);
      if (u.pathname === "/idmap.json") return json(idmap);
      if ((init.headers as Record<string, string>)?.authorization !== `Bearer ${key}`) return json({ error: "wrong key" }, 401);
      if (u.pathname === "/admin/tenant") return tenants.set(body.id, body), json({ id: body.id, ...(state.old ? {} : { kids: body.kids, kit: body.kit }) });
      if (u.pathname === "/admin/memory") return json(state.memory);
    }
    if (u.hostname === "api.mdblist.com") {
      const m = mdblist[u.searchParams.get("apikey") ?? ""];
      if (!m) return json({ error: "Invalid API key" }, 401);
      if (u.pathname === "/sync/playback") return json([]);
      if (u.pathname === "/sync/watched" && init.method === "POST") {
        for (const x of body.movies) m.films.push({ imdb: x.ids.imdb, title: "", at: x.watched_at });
        for (const s of body.shows) {
          let show = m.shows.find((y) => y.imdb === s.ids.imdb);
          if (!show) m.shows.push((show = { imdb: s.ids.imdb, title: "", finished: false, episodes: [] }));
          for (const n of s.seasons) for (const e of n.episodes) show.episodes.push({ s: n.number, e: e.number, at: e.watched_at });
        }
        return json({ updated: {} });
      }
      if (u.pathname === "/sync/watched") {
        const ids = (x: { imdb: string }) => ({ imdb: x.imdb });
        return json({
          movies: m.films.map((x) => ({ last_watched_at: x.at, movie: { title: x.title, ids: ids(x) } })),
          shows: m.shows.map((x) => ({ show: { title: x.title, ids: ids(x), total_aired_episodes: x.episodes.length + (x.finished ? 0 : 1), watched_episodes: x.episodes.length } })),
          episodes: m.shows.flatMap((x) => x.episodes.map((e) => ({ last_watched_at: e.at, episode: { season: e.s, number: e.e, show: { title: x.title, ids: ids(x) }, tvdb_ids: null } }))),
          pagination: { next_cursor: null },
        });
      }
    }
    return json({ error: `no route ${u.pathname}` }, 404);
  }) as typeof fetch;
  return { fetch: f, tenants, state };
}
