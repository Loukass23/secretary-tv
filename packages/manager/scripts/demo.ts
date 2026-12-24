// The manager with a make-believe Nuvio, to look at it without an account: nothing leaves this computer and nothing is
// kept. Build the web app first (`pnpm --filter @secretary/manager-web build`), then `pnpm --filter @secretary/manager demo`.
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nuvioConfig } from "@secretary/nuvio";
import { createApp, createServices, IP_HEADER } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { createVault } from "../src/vault.ts";
import { fakeEdge } from "../test/fake-edge.ts";
import { fakeNuvio } from "../test/fake-nuvio.ts";
import { fakeStreams } from "../test/fake-streams.ts";
import { fakeTmdb } from "../test/fake-tmdb.ts";
import { fakeYoutube, uc } from "../test/fake-youtube.ts";

const port = Number(process.env.PORT || 7101);
const publicUrl = `http://localhost:${port}`;
const folder = (title: string) => ({ id: title, title, sources: [{ provider: "tmdb", tmdbSourceType: "COLLECTION", tmdbId: 10, mediaType: "MOVIE" }] });
const nuvio = fakeNuvio(publicUrl, [
  {
    id: "home",
    profiles: [
      { index: 1, name: "Parents", color: "#3f6f8f", addons: [{ url: "https://catalog.example/secret/manifest.json", name: "Family catalogue" }, { url: "https://subtitles.example/manifest.json", name: "Subtitles", enabled: false }, { url: "https://first.example/key/manifest.json", name: "First streams" }, { url: "https://second.example/key/manifest.json", name: "Second streams" }, { url: "https://asleep.example/manifest.json", name: "Asleep" }], plugins: [{ url: "https://plugins.example/manifest.json", name: "House plugins" }], collections: [{ id: "a", title: "Sagas", folders: [folder("Space"), folder("Wizards")] }, { id: "b", title: "Cinéma français", folders: [folder("Années 60")] }], keys: { mdblist: "demo-mdblist", tmdb: "y" }, watched: [{ content_id: "tt0903747", content_type: "series", title: "Breaking Bad", season: 1, episode: 1, watched_at: 1.7e12 }], counts: { library: 48, inProgress: 6, watched: 1312 } },
      { index: 2, name: "Léa", color: "#a8562f", addons: [{ url: "https://catalog.example/other/manifest.json", name: "Family catalogue" }], counts: { library: 12, inProgress: 3, watched: 204 }, settings: { "secretary-youtube": { v: 1, channels: [{ id: uc(1), name: "The Harbour" }, { id: uc(2), name: "Salt & Sea" }] }, "secretary-tv-youtube": { v: 1, follows: { [uc(2)]: { on: false, at: 1.7e12, name: "Salt & Sea" }, [uc(4)]: { on: true, at: 1.7e12, name: "Night Ferry" } }, later: {} } } },
      { index: 3, name: "Kids", color: "#6a7f3a", pin: true, sharesAddons: true, counts: { library: 20, inProgress: 2, watched: 97 } },
    ],
  },
  { id: "away", profiles: [{ index: 1, name: "Mamie", color: "#7c5a86", addons: [], counts: { library: 5, inProgress: 1, watched: 40 } }] },
]);
const day = "2026-11-02T20:00:00.000Z";
const edge = fakeEdge("https://edge.example", "demo", { "demo-mdblist": { films: [{ imdb: "tt0468569", title: "The Dark Knight", at: day }, { imdb: "tt0245429", title: "Spirited Away", at: day }], shows: [{ imdb: "tt0877057", title: "Death Note", finished: true, episodes: [1, 2, 3].map((e) => ({ s: 1, e, at: day })) }] } });
const streams = fakeStreams("https://streams.example", "demo", { "catalog.example": ["catalog", "meta"], "subtitles.example": ["subtitles"], "first.example": ["stream"], "second.example": ["stream"] });
const vault = createVault("demo-only-demo-only-demo-only-demo-only");
const db = openDb(":memory:", vault);
const config = { nuvio: nuvioConfig(publicUrl, "demo"), publicUrl, tmdbKey: "demo", tvdbKey: "", tvdbPin: "", edge: { url: "https://edge.example", key: "demo" }, streams: { url: "https://streams.example", key: "demo" }, webDir: resolve(dirname(fileURLToPath(import.meta.url)), "../../manager-web/dist") };
const services = createServices({ db, vault, config, fetch: nuvio.fetch, metaFetch: fakeTmdb().fetch, edgeFetch: edge.fetch, streamsFetch: streams.fetch, youtubeFetch: fakeYoutube().fetch });
const app = createApp({ db, config, services });

let turn = 0;
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", publicUrl);
  // Stands in for Nuvio's approval page: opening the link approves as the next make-believe account.
  if (url.pathname === "/tv-login") {
    nuvio.approve(url.href, ["home", "away"][turn++ % 2]);
    res.writeHead(200, { "content-type": "text/plain" }).end("Approved. Go back to the manager.");
    return;
  }
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers({ [IP_HEADER]: "demo" });
  for (const k of ["cookie", "origin", "content-type"] as const) if (req.headers[k]) headers.set(k, req.headers[k]!);
  const out = await app.fetch(new Request(url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
  res.writeHead(out.status, Object.fromEntries(out.headers)).end(Buffer.from(await out.arrayBuffer()));
}).listen(port, "127.0.0.1", () => console.log(`Demo: ${publicUrl}/#/invite/${services.members.setupToken()}`));
