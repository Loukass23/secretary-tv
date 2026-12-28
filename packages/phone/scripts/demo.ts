// A make-believe Nuvio and a make-believe addon, to try the phone app without an account: nothing leaves this computer and
// nothing is kept. `pnpm --filter @secretary/phone demo`, then `pnpm --filter @secretary/phone dev`.
// Invented titles, drawn pictures (CLAUDE.md: no sources).
import { createServer } from "node:http";
import { fakeNuvio } from "../../manager/test/fake-nuvio.ts";

const port = Number(process.env.PORT || 5183);
const here = `http://localhost:${port}`;

const NAMES = ["The Quiet Harbour", "Paper Lanterns", "North of Nowhere", "A Door in the Fog", "Salt and Cedar", "The Last Ferry", "Small Hours", "Copper Sky", "The Weather Keeper", "Night Garden", "Eleven Bridges", "The Long Way Down", "Foxglove", "Tin Orchestra", "Under Glass", "The Cartographer", "Marigold Street", "Low Tide", "The Hollow Year", "Winterlight"];
const HUES = [18, 210, 340, 160, 45, 265, 190, 2, 120, 300, 30, 230];
// Longer than any real one, so that no catalog knows it.
const id = (kind: number, i: number) => `tt99900${kind}${String(i).padStart(4, "0")}`;
const about = "A lighthouse keeper finds a boat nobody has reported missing, and a passenger list with one name on it: hers. What follows takes a whole winter, and most of a village, to untangle.";

/** `tmdb.` in the address: only pictures of some hosts are kept (catalog-kit cinemeta.ts toTitle). */
const art = (i: number, shape: "poster" | "wide") => `${here}/tmdb.art/${shape}/${i}.svg`;
const preview = (type: "movie" | "series", i: number) => ({ id: id(type === "movie" ? 1 : 2, i), type, name: NAMES[i % NAMES.length], poster: art(i, "poster"), background: art(i, "wide"), releaseInfo: String(1999 + ((i * 7) % 27)), imdbRating: (6 + ((i * 3) % 30) / 10).toFixed(1), description: about, genres: ["Drama", "Mystery"] });
/** The third season airs now, an episode a week: each show on a day of its own, one of them not before next year. */
const airs = (i: number, k: number) => Date.now() + ((k - (i % 4)) * 7 + (i % 6) - 2 + (i % 8 === 0 ? 40 : 0)) * 86_400_000;
const EPISODES = ["Pilot", "The Long Night", "Two Letters", "A Door in the Fog", "Undertow", "Homecoming"];
const meta = (type: "movie" | "series", i: number) => ({
  ...preview(type, i), runtime: type === "movie" ? "112 min" : "48 min", cast: ["Ada Example", "Noor Sample", "Leo Placeholder"], director: ["Sam Fixture"],
  ...(type === "series" && {
    videos: [1, 2, 3].flatMap((season) => EPISODES.map((title, k) => ({ id: `${id(2, i)}:${season}:${k + 1}`, season, episode: k + 1, title, overview: about, thumbnail: art(i + k + season, "wide"), released: new Date(season < 3 ? Date.UTC(2024 + season, 1, 3 + k * 7) : airs(i, k)).toISOString() }))),
  }),
});
const catalogs = [["movie", "evening", "Films du soir"], ["movie", "sea", "Au bord de la mer"], ["series", "short", "Séries courtes"], ["series", "north", "Du nord"], ["movie", "heist", "Braquages"], ["movie", "sixties", "Années 60"], ["movie", "family", "En famille"], ["series", "crime", "Enquêtes"], ["series", "space", "Dans l'espace"], ["movie", "festival", "Primés en festival"]].map(([type, cat, name]) => ({ type, id: cat, name, extra: [{ name: "skip" }], showInHome: cat === "evening" || cat === "short" }));
const manifest = (kids: boolean) => ({ id: "org.secretary.edge", version: "1.0.0", name: "Example lists", resources: ["catalog", { name: "meta", types: ["movie", "series"], idPrefixes: ["tt"] }], types: ["movie", "series"], catalogs: kids ? [{ ...catalogs[0], id: "kids", name: "Petits films", showInHome: false }, { type: "movie", id: "find", name: "Films", extra: [{ name: "search", isRequired: true }] }] : catalogs });

const source = (type: string, catalogId: string, title: string) => ({ provider: "addon", addonId: "org.secretary.edge", type, catalogId, title });
const folder = (n: number, title: string, tileShape: string, sources: unknown[]) => ({ id: `f${n}`, title, tileShape, coverImageUrl: art(n, tileShape === "POSTER" ? "poster" : "wide"), heroBackdropUrl: art(n, "wide"), catalogSources: sources });
const collections = [
  { id: "sectv:demo", title: "Univers", pinToTop: true, folders: ["Le phare", "Les îles", "Hiver", "La gare"].map((t, n) => folder(n + 3, t, "LANDSCAPE", [source("movie", "sea", "Films"), source("series", "north", "Séries")])) },
  { id: "5f1c", title: "Soirées", viewMode: "TABBED_GRID", folders: ["Avec les amis", "Sous la couette", "Dimanche soir"].map((t, n) => folder(n + 13, t, "LANDSCAPE", [{ provider: "tmdb", tmdbSourceType: "LIST", tmdbId: 1, mediaType: "MOVIE", title: "TMDB" }, source("movie", ["heist", "family", "sixties"][n], ["Braquages", "En famille", "Années 60"][n])])) },
  { id: "sectv:years", title: "Décennies", folders: ["1990", "2000", "2010", "2020"].map((t, n) => folder(n + 8, t, "SQUARE", [source("movie", "evening", "Films")])) },
];
const at = (i: number) => Date.now() - i * 3_600_000;
const progress = [
  { content_id: id(2, 3), content_type: "series", video_id: `${id(2, 3)}:2:3`, season: 2, episode: 3, position: 1_500_000, duration: 2_880_000, last_watched: at(1) },
  { content_id: id(1, 7), content_type: "movie", video_id: id(1, 7), position: 3_100_000, duration: 6_720_000, last_watched: at(5) },
  { content_id: id(2, 12), content_type: "series", video_id: `${id(2, 12)}:1:2`, season: 1, episode: 2, position: 2_200_000, duration: 2_880_000, last_watched: at(30) },
];
const watched = [1, 2, 3, 4, 5, 6].map((e) => ({ content_id: id(2, 3), content_type: "series", season: 1, episode: e, watched_at: at(400 - e) })).concat([1, 2].map((e) => ({ content_id: id(2, 3), content_type: "series", season: 2, episode: e, watched_at: at(60 - e) })));

const lists = (key: string) => [{ url: `${here}/${key}/manifest.json`, name: "Example lists" }, { url: `${here}/sound/manifest.json`, name: "Example sound" }];
const nuvio = fakeNuvio(here, [
  {
    id: "home",
    profiles: [
      { index: 1, name: "Camille", color: "#3f6f8f", addons: lists("addon"), collections, progress, watched, settings: { secretary: { v: 1, lang: "fr", cards: {} } } },
      { index: 2, name: "Noor", color: "#a8562f", addons: lists("addon"), collections, settings: { secretary: { v: 1, lang: "en", cards: { anime: false } } }, pin: true },
      { index: 3, name: "Petit", color: "#6a7f3a", addons: lists("kids"), collections: [{ id: "sectv:kids", title: "Pour les petits", folders: [folder(5, "Animaux", "SQUARE", [source("movie", "kids", "Films")]), folder(6, "Chansons", "SQUARE", [source("movie", "kids", "Films")])] }], settings: { secretary: { v: 1, kids: true, lang: "fr", cards: {} } } },
    ],
  },
]);
type Item = { content_id: string; content_type: string };
const library = new Map<string, Item[]>([["1", [...[2, 9, 14, 5].map((i) => ({ content_id: id(1, i), content_type: "movie", name: NAMES[i], poster: art(i, "poster"), background: art(i, "wide"), release_info: "2021", added_at: at(i) })), ...[5, 8, 13, 18].map((i) => ({ content_id: id(2, i), content_type: "series", name: NAMES[i], poster: art(i, "poster"), background: art(i, "wide"), release_info: "2024", added_at: at(i + 20) }))]]]);

/** What the fake server of the manager's tests does not have: My List, and taking marks and progress away. */
function more(path: string, body: Record<string, unknown>): unknown {
  const rpc = path.replace("/rest/v1/rpc/", "");
  const p = String(body.p_profile_id);
  const same = (a: Item) => (b: Item) => a.content_id === b.content_id && a.content_type === b.content_type;
  if (rpc === "sync_pull_library") return (library.get(p) ?? []).slice(Number(body.p_offset) || 0);
  if (rpc === "sync_push_library_items") return void library.set(p, [...(body.p_items as Item[]), ...(library.get(p) ?? []).filter((x) => !(body.p_items as Item[]).some(same(x)))]);
  if (rpc === "sync_delete_library_items") return void library.set(p, (library.get(p) ?? []).filter((x) => !(body.p_keys as Item[]).some(same(x))));
  if (rpc === "verify_profile_pin") return [{ unlocked: body.p_pin === "1234" }];
  return undefined;
}

/** The code of the last sign-in that was started. */
let newest = "";

/** Fifty minutes of silence, for the TV's player to have something to play. */
const SILENCE = (() => {
  const [rate, seconds] = [4000, 3000];
  const wav = Buffer.alloc(44 + rate * seconds, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + rate * seconds, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(rate * seconds, 40);
  return wav;
})();

function picture(shape: string, i: number): string {
  const [w, h] = shape === "poster" ? [400, 600] : [1280, 720];
  const hue = HUES[i % HUES.length];
  const name = NAMES[i % NAMES.length].toUpperCase().split(" ");
  const hills = Array.from({ length: 5 }, (_, k) => `<path d="M0 ${h * (0.5 + k * 0.1)} Q ${w * (0.2 + ((i + k) % 4) * 0.16)} ${h * (0.36 + k * 0.11)} ${w} ${h * (0.56 + k * 0.09)} V ${h} H 0z" fill="hsl(${hue + k * 7} ${42 - k * 4}% ${26 - k * 4}%)"/>`).join("");
  const text = shape === "poster" ? name.map((t, k) => `<text x="28" y="${h - 36 - (name.length - 1 - k) * 44}" font-family="sans-serif" font-weight="800" font-size="42" fill="#fff">${t}</text>`).join("") : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="hsl(${hue} 46% 34%)"/><circle cx="${w * (0.3 + (i % 5) * 0.12)}" cy="${h * 0.3}" r="${h * 0.11}" fill="hsl(${hue + 24} 78% 74%)"/>${hills}${text}</svg>`;
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", here);
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey,authorization,content-type,prefer" };
  const send = (body: unknown, status = 200) => res.writeHead(status, { ...cors, "content-type": "application/json" }).end(JSON.stringify(body));
  if (req.method === "OPTIONS") return void res.writeHead(204, { ...cors, "access-control-allow-methods": "GET,POST" }).end();
  const pic = /^\/tmdb\.art\/(poster|wide)\/(\d+)\.svg$/.exec(url.pathname);
  if (pic) return void res.writeHead(200, { ...cors, "content-type": "image/svg+xml", "cache-control": "max-age=3600" }).end(picture(pic[1], Number(pic[2])));
  if (url.pathname === "/tv-login") {
    // `?code=last`: the newest sign-in, for a TV whose code is only in its picture.
    if (url.searchParams.get("code") === "last") url.searchParams.set("code", newest);
    nuvio.approve(url.href, "home");
    return void res.writeHead(200, { "content-type": "text/plain" }).end("Approved. Go back to Secretary.");
  }
  if (url.pathname === "/sound/manifest.json") return void send({ id: "org.example.sound", version: "1.0.0", name: "Example sound", resources: ["stream", "subtitles"], types: ["movie", "series"], idPrefixes: ["tt"], catalogs: [] });
  if (url.pathname.startsWith("/sound/stream/")) return void send({ streams: [{ name: "Example 1080p", title: "Example.1080p.WEB-DL.x264\n1.2 GB", url: `${here}/silence.wav` }] });
  if (url.pathname.startsWith("/sound/subtitles/")) return void send({ subtitles: ["fra", "eng"].map((lang) => ({ id: lang, lang, url: `${here}/${lang}.srt` })) });
  if (url.pathname.endsWith(".srt")) return void res.writeHead(200, { ...cors, "content-type": "text/plain" }).end("1\n00:00:01,000 --> 00:49:00,000\nExample subtitle\n");
  if (url.pathname === "/silence.wav") {
    const [, a, b] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "") ?? [];
    const from = Number(a ?? 0);
    const to = Math.min(Number(b || SILENCE.length - 1), SILENCE.length - 1);
    return void res.writeHead(a ? 206 : 200, { ...cors, "content-type": "audio/wav", "accept-ranges": "bytes", "content-length": to - from + 1, ...(a && { "content-range": `bytes ${from}-${to}/${SILENCE.length}` }) }).end(req.method === "HEAD" ? undefined : SILENCE.subarray(from, to + 1));
  }
  const addon = /^\/(addon|kids)\/(.+)$/.exec(decodeURIComponent(url.pathname));
  if (addon) {
    if (addon[2] === "manifest.json") return void send(manifest(addon[1] === "kids"));
    const m = /^meta\/(movie|series)\/tt99900[12](\d{4})\.json$/.exec(addon[2]);
    // A child's address describes only what its list has.
    if (m) return void (addon[1] === "kids" && Number(m[2]) > 11 ? send({ err: "not found" }, 404) : send({ meta: meta(m[1] as "movie", Number(m[2])) }));
    const c = /^catalog\/(movie|series)\/([^/]+?)(?:\/(.+))?\.json$/.exec(addon[2]);
    const skip = Number(new URLSearchParams(c?.[3]).get("skip") ?? 0);
    const from = (c?.[2] ?? "").length * 3;
    const n = addon[1] === "kids" ? 12 : 60;
    return void send({ metas: c && skip < n ? Array.from({ length: Math.min(20, n - skip) }, (_, k) => preview(c[1] as "movie", addon[1] === "kids" ? k : skip + k + from)) : [] });
  }
  const chunks: Buffer[] = [];
  for await (const x of req) chunks.push(x as Buffer);
  const text = Buffer.concat(chunks).toString();
  const extra = req.method === "POST" && text ? more(url.pathname, JSON.parse(text)) : undefined;
  if (extra !== undefined) return void send(extra);
  if (/library_items$/.test(url.pathname)) return void res.writeHead(204, cors).end();
  const rpc = url.pathname.replace("/rest/v1/rpc/", "");
  // An approved phone or TV approves another one, as nuvio.tv's page does.
  if (rpc === "approve_tv_login_session") return void (nuvio.approve(`${here}/?code=${(JSON.parse(text) as { p_code: string }).p_code}`, "home"), send([{ success: true }]));
  const out = await nuvio.fetch(url, { method: req.method, headers: { authorization: req.headers.authorization ?? "" }, body: text || undefined });
  const answer = out.status === 204 ? undefined : Buffer.from(await out.arrayBuffer());
  if (rpc === "start_tv_login_session" && answer) newest = (JSON.parse(answer.toString()) as { code: string }[])[0]?.code ?? "";
  res.writeHead(out.status, { ...cors, "content-type": "application/json" }).end(answer);
}).listen(port, "127.0.0.1", () => console.log(`Make-believe Nuvio: ${here}`));
