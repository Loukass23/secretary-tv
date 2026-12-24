// A manager on a fake Nuvio, and browsers to use it with.
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nuvioConfig } from "@secretary/nuvio";
import { createApp, createServices } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { createVault } from "../src/vault.ts";
import { fakeEdge, type FakeMdblist } from "./fake-edge.ts";
import { fakeStreams } from "./fake-streams.ts";
import { fakeYoutube } from "./fake-youtube.ts";
import { type FakeAccount, fakeNuvio } from "./fake-nuvio.ts";

export const SECRET = "test-secret-".repeat(4);
export const NUVIO = "https://nuvio.example";
export const URL_ = "https://manager.example";
export const EDGE = "https://edge.example";
export const STREAMS = "https://streams.example";
export const HOUR = 3600_000;
export const PASSWORD = "correct horse battery";

export const ACCOUNTS = (): FakeAccount[] => [
  {
    id: "home",
    profiles: [
      { index: 1, name: "Parents", addons: [{ url: "https://addon.example/KEY-IN-PATH/manifest.json", name: "Catalog" }, { url: "https://other.example/x", name: "https://other.example/SECOND-KEY", enabled: false }],
        collections: [{ id: "c", title: "Sagas", folders: [{ id: "f", title: "Space", sources: [{ provider: "tmdb", tmdbSourceType: "COLLECTION", tmdbId: 10, mediaType: "MOVIE" }] }] }],
        keys: { mdblist: "MDB-KEY", tmdb: "" }, counts: { library: 4, inProgress: 2, watched: 9 } },
      { index: 2, name: "Kids", pin: true, sharesAddons: true, avatar_url: "http://insecure.example/a.png" },
    ],
  },
  { id: "away", profiles: [{ index: 1, name: "Grandma" }] },
];

export function setup({ path = ":memory:", secret = SECRET, accounts = ACCOUNTS(), tmdbKey = "", metaFetch, edge: withEdge = false, mdblist = {}, streamAddons, through = (f) => f }: { through?: (nuvio: typeof fetch) => typeof fetch; streamAddons?: Record<string, unknown[]>; tmdbKey?: string; metaFetch?: typeof fetch; edge?: boolean; mdblist?: Record<string, FakeMdblist>; path?: string; secret?: string; accounts?: FakeAccount[] } = {}) {
  const clock = { t: Date.parse("2026-12-22T10:00:00Z") };
  const now = () => clock.t;
  const nuvio = fakeNuvio(NUVIO, accounts, now);
  const edge = fakeEdge(EDGE, "edge-key", mdblist);
  const streams = fakeStreams(STREAMS, "streams-key", streamAddons);
  const youtube = fakeYoutube();
  const vault = createVault(secret);
  const db = openDb(path, vault);
  const config = { nuvio: nuvioConfig(NUVIO, "pk"), publicUrl: URL_, webDir: join(tmpdir(), "no-web"), tmdbKey, tvdbKey: "", tvdbPin: "", edge: withEdge ? { url: EDGE, key: "edge-key" } : { url: "", key: "" }, streams: streamAddons ? { url: STREAMS, key: "streams-key" } : { url: "", key: "" } };
  const services = createServices({ db, vault, config, fetch: through(nuvio.fetch), metaFetch, edgeFetch: edge.fetch, streamsFetch: streams.fetch, youtubeFetch: youtube.fetch, now, sleep: () => new Promise((r) => setTimeout(r, 1)) });
  const app = createApp({ db, config, services, now });

  /** A browser: keeps its cookie and calls the API as the web app does. */
  function browser(ip = "1.1.1.1") {
    let cookie = "";
    const call = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const res = await app.request(`${URL_}/api${path}`, {
        method,
        headers: { origin: URL_, cookie, "x-manager-ip": ip, "content-type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      return { status: res.status, body: (await res.json()) as T, set };
    };
    return { call, get cookie() { return cookie; } };
  }
  const invited = async (url: string, username: string) => {
    const b = browser();
    const r = await b.call("POST", "/invite/accept", { token: url.split("/").pop(), username, name: username, password: PASSWORD });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return Object.assign(b, { id: r.body.id as string });
  };
  const admin = () => invited(`#/invite/${services.members.setupToken()}`, "lucas");

  async function link(as: Awaited<ReturnType<typeof admin>>, account: string, extra: Record<string, unknown> = {}) {
    const p = await as.call<{ id: string; url: string }>("POST", "/admin/links", { label: account, ...extra });
    assert.equal(p.status, 200);
    nuvio.approve(p.body.url, account);
    for (;;) {
      const s = await as.call<{ state: string; linkId?: string }>("GET", `/admin/links/pending/${p.body.id}`);
      if (s.body.state !== "waiting") return { ...s.body, url: p.body.url };
      await new Promise((r) => setTimeout(r, 2));
    }
  }
  return { app, db, clock, nuvio, edge, streams, youtube, services, browser, invited, admin, link };
}
