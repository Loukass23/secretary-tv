// TMDB in a few lines, for the tests and the demo: made-up titles, real names for the studios and services asked about.
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

export function fakeTmdb({ names = {}, services = { FR: { 8: "Netflix", 119: "Amazon Prime Video", 381: "Canal+", 234: "Arte" }, US: { 8: "Netflix", 9: "Amazon Prime Video", 15: "Hulu" } } }: {
  /** Overrides, to stand for a number that changed hands: `{ "company:3": "Something else" }`. */
  names?: Record<string, string>;
  services?: Record<string, Record<number, string>>;
} = {}) {
  const calls: URL[] = [];
  const state = { down: false };
  const NAMES: Record<string, string> = {
    "company:2": "Walt Disney Pictures", "company:3": "Pixar", "company:10342": "Studio Ghibli", "company:420": "Marvel Studios", "company:9": "Gaumont",
    "collection:10": "Star Wars Collection", "collection:1241": "Harry Potter Collection", "collection:2396": "Asterix & Obelix (Live Action) Collection", ...names,
  };
  const f = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    calls.push(u);
    if (state.down) throw new TypeError("fetch failed");
    const path = u.pathname.replace("/3", "");
    const fr = u.searchParams.get("language") === "fr-FR";
    const item = (id: number, tv: boolean) => ({ id, [tv ? "name" : "title"]: `${tv ? (fr ? "Série" : "Series") : "Film"} ${id}`, overview: fr ? "Résumé" : "Overview", poster_path: `/p${id}.jpg`, backdrop_path: `/b${id}.jpg`, [tv ? "first_air_date" : "release_date"]: "2020-05-01" });
    let m: RegExpExecArray | null;
    if ((m = /^\/(?:discover|trending)\/(movie|tv)/.exec(path))) {
      const page = Number(u.searchParams.get("page") ?? 1);
      return json({ page, total_pages: 3, results: page > 3 ? [] : Array.from({ length: 20 }, (_, i) => item((page - 1) * 20 + i + 1, m![1] === "tv")) });
    }
    // Every seventh title has no IMDb id, as happens.
    if ((m = /^\/(movie|tv)\/(\d+)\/external_ids$/.exec(path))) return json({ imdb_id: Number(m[2]) % 7 === 0 ? null : `tt${String(m[2]).padStart(7, "0")}` });
    if ((m = /^\/find\/tt(\d+)$/.exec(path))) return json(Number(m[1]) === 404 ? {} : { movie_results: [item(Number(m[1]), false)] });
    if ((m = /^\/watch\/providers\/(movie|tv)$/.exec(path))) return json({ results: Object.entries(services[u.searchParams.get("watch_region") ?? ""] ?? {}).map(([id, provider_name]) => ({ provider_id: Number(id), provider_name })) });
    if ((m = /^\/(company|collection)\/(\d+)$/.exec(path))) return NAMES[`${m[1]}:${m[2]}`] ? json({ name: NAMES[`${m[1]}:${m[2]}`] }) : json({ status_message: "not found" }, 404);
    if ((m = /^\/movie\/(\d+)$/.exec(path))) return json({ ...item(Number(m[1]), false), runtime: 101, genres: [{ name: fr ? "Drame" : "Drama" }], credits: { cast: [{ name: "Someone" }], crew: [{ name: "Director", job: "Director" }] } });
    return json({ status_message: "no route" }, 404);
  }) as typeof fetch;
  return { fetch: f, calls, state };
}
