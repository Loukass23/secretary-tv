import { createHash } from "node:crypto";
import { listProfiles, type ProfileState, pullAddons, pullPlugins, type SourceRow } from "@secretary/nuvio";
import type { Locale } from "@secretary/presets";
import type { Db } from "./db.ts";
import type { Links } from "./links.ts";
import { Refused } from "./members.ts";
import { type At, createRemote, createTokens } from "./remote.ts";
import { hostOf, sourceName } from "./rules.ts";
import type { Vault } from "./vault.ts";

// Streams: the family's own, at a private address for each profile, and one other addon kept beside them as a backup.
// They come as a plugin, as an addon for the apps that take no plugins, or as both: one address and one token serve the
// two. Their server is told of an address just before a profile gets it, and to close it when the profile loses it.

/** One of a profile's addons that gives streams. `id` stands for its address, which stays here. */
export interface StreamAddon {
  id: string;
  name: string;
  host: string;
  enabled: boolean;
}
/** French first and only, both, or English only. */
export type StreamLang = "fr" | "bilingual" | "en";
const isLang = (v: unknown): v is StreamLang => v === "fr" || v === "bilingual" || v === "en";
/** What a profile gets the family's streams as. */
export type StreamGive = "plugin" | "addon" | "both";
export const isStreamGive = (v: unknown): v is StreamGive => v === "plugin" || v === "addon" || v === "both";

export interface StreamsView {
  setUp: boolean;
  lang: StreamLang;
  /** What the profile's own lists have of the family's streams now; null for nothing. */
  has: StreamGive | null;
  /** Uses profile 1's plugins, or addons, instead of its own. */
  sharesPlugins: boolean;
  sharesAddons: boolean;
  /** The others' only: the family's own addon is no backup of itself. */
  addons: StreamAddon[];
  /** Addons that did not say what they give: they are left as they are. */
  silent: string[];
}

const PLUGIN_NAME = "Streams";
const ADDON_NAME = "Secretary Streams";
const LISTS = ["plugins", "addons"] as const;
const WAIT_MS = 5000;
const MAX_BYTES = 1_000_000;
const KEEP_MS = 5 * 60_000;

const idOf = (r: Pick<SourceRow, "url">) => createHash("sha256").update(r.url).digest("base64url").slice(0, 16);

/** An addon's manifest address: https only, as some apps keep `stremio://` and some leave the file name out. */
export function manifestOf(raw: string): string | null {
  try {
    const u = new URL(raw.trim().replace(/^stremio:\/\//i, "https://"));
    if (u.protocol !== "https:") return null;
    if (!/\/manifest\.json$/i.test(u.pathname)) u.pathname = `${u.pathname.replace(/\/+$/, "")}/manifest.json`;
    return u.href;
  } catch {
    return null;
  }
}

async function readCapped(res: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > MAX_BYTES) throw new RangeError("too large");
    parts.push(part);
  }
  return Buffer.concat(parts).toString();
}

export function createStreams({ db, vault, links, server, fetch: f = fetch, now = Date.now }: {
  db: Db;
  vault: Vault;
  links: Links;
  server: { url: string; key: string };
  fetch?: typeof fetch;
  now?: () => number;
}) {
  const remote = createRemote({ ...server, fetch: f, codes: { none: "no-streams", down: "streams", key: "streams-key" } });
  const tokens = createTokens({ db, vault, table: "stream_tokens", context: "streams" });
  const host = server.url ? new URL(server.url).host : "";
  const known = new Map<string, { at: number; gives: boolean }>();

  const onServer = (r: SourceRow) => {
    try {
      return host !== "" && new URL(r.url).host === host;
    } catch {
      return false;
    }
  };
  /** A profile's address, as opposed to the owner's. */
  const isPrivate = (r: SourceRow) => onServer(r) && new URL(r.url).pathname.startsWith("/u/");
  const addressOf = (at: At, list: (typeof LISTS)[number]) => `${server.url}/u/${tokens.for(at)}/${list === "addons" ? "addon/" : ""}manifest.json`;
  const isAt = (r: SourceRow, token: string) => isPrivate(r) && r.url.includes(`/u/${token}/`);
  /** Uses profile 1's list, which is not this one's to change. */
  const shares = (s: ProfileState, at: At, list: (typeof LISTS)[number]) => s.sharing[list] && at.profile !== 1;
  const holds = (s: ProfileState, at: At) => {
    const token = tokens.of(at);
    return token !== undefined && LISTS.some((list) => !shares(s, at, list) && s[list].some((r) => isAt(r, token)));
  };

  /** Whether an addon gives streams; null when it does not say. */
  async function gives(r: Pick<SourceRow, "url">): Promise<boolean | null> {
    const url = manifestOf(r.url);
    if (!url) return null;
    const old = known.get(url);
    if (old && now() - old.at <= KEEP_MS) return old.gives;
    try {
      const res = await f(url, { signal: AbortSignal.timeout(WAIT_MS) });
      if (!res.ok) return null;
      const { resources } = JSON.parse(await readCapped(res)) as { resources?: unknown };
      if (!Array.isArray(resources)) return null;
      const answer = resources.some((x) => x === "stream" || (x as { name?: unknown } | null)?.name === "stream");
      known.set(url, { at: now(), gives: answer });
      return answer;
    } catch {
      return null;
    }
  }

  const askAll = <T extends Pick<SourceRow, "url">>(rows: readonly T[]) => Promise.all(rows.map(async (row) => ({ row, gives: await gives(row) })));

  const langKey = (at: At) => `stream-lang:${at.linkId}:${at.profile}`;
  /** The one chosen here, else the language of the profile's titles. */
  function langAt(at: At, locale: Locale): StreamLang {
    const row = db.get<{ value: Uint8Array }>("SELECT value FROM meta WHERE key = ?", langKey(at));
    const lang = row && Buffer.from(row.value).toString();
    return isLang(lang) ? lang : locale.lang;
  }
  const settingsOf = (at: At, locale: Locale, noAnime: boolean) => ({ lang: langAt(at, locale), scope: noAnime ? "general" : "" });
  const registered = (at: At) => db.get<{ settings: string }>("SELECT settings FROM stream_tokens WHERE link_id = ? AND profile = ?", at.linkId, at.profile)?.settings ?? "";

  async function register(at: At, locale: Locale, noAnime: boolean): Promise<void> {
    const settings = settingsOf(at, locale, noAnime);
    await remote.admin("tenant", { id: `${at.linkId}:${at.profile}`, token: tokens.for(at), ...settings });
    db.run("UPDATE stream_tokens SET settings = ? WHERE link_id = ? AND profile = ?", JSON.stringify(settings), at.linkId, at.profile);
  }
  /** Closes the address. Setting the profile up again makes another. */
  async function close(at: At): Promise<void> {
    if (registered(at)) await remote.admin("tenant/remove", { id: `${at.linkId}:${at.profile}` });
    tokens.drop(at);
  }

  /** A private address in a list becomes the profile's own (after a copy or an undo), once. */
  function own(s: ProfileState, at: At): ProfileState {
    const next = { ...s };
    for (const list of LISTS) {
      const first = s[list].findIndex(isPrivate);
      if (first < 0) continue;
      const url = addressOf(at, list), token = tokens.for(at);
      // Its own already, perhaps as an app wrote it: left so.
      next[list] = s[list].flatMap((r, i) => (!isPrivate(r) ? [r] : i !== first ? [] : [isAt(r, token) ? r : { ...r, url }]));
    }
    return next;
  }
  const less = (s: ProfileState, gone: (r: SourceRow) => boolean): ProfileState => ({ ...s, plugins: s.plugins.filter((r) => !gone(r)), addons: s.addons.filter((r) => !gone(r)) });
  /** A list with this row for whatever it had of the same server, in its place, but never after one that is `behind`. */
  function put(rows: readonly SourceRow[], row: SourceRow, behind: (r: SourceRow) => boolean = () => false): SourceRow[] {
    const others = rows.filter((r) => !onServer(r));
    const place = Math.min(...[rows.findIndex(onServer), others.findIndex(behind), others.length].filter((i) => i >= 0));
    return [...others.slice(0, place), row, ...others.slice(place)];
  }

  return {
    ready: remote.ready,
    own,
    isSetUp: (at: At) => registered(at) !== "",

    async view(at: At, locale: Locale): Promise<StreamsView> {
      const c = links.client(at.linkId);
      if (!c.session.signedIn()) throw new Refused(409, "account-signed-out");
      const [profiles, rows, plugins] = await Promise.all([listProfiles(c), pullAddons(c, at.profile), pullPlugins(c, at.profile)]).catch(() => {
        throw new Refused(502, "nuvio");
      });
      const p = profiles.find((x) => x.index === at.profile);
      if (!p) throw new Refused(404, "not-found");
      const { usesPrimaryPlugins: sharesPlugins, usesPrimaryAddons: sharesAddons } = p;
      const plugin = !sharesPlugins && plugins.rows.some(onServer), addon = !sharesAddons && rows.some(onServer);
      const found = await askAll(sharesAddons ? [] : rows.filter((r) => !onServer(r)));
      return {
        setUp: registered(at) !== "", lang: langAt(at, locale), sharesPlugins, sharesAddons,
        has: plugin && addon ? "both" : plugin ? "plugin" : addon ? "addon" : null,
        addons: found.filter((x) => x.gives).map(({ row }) => ({ id: idOf(row), name: sourceName(row), host: hostOf(row.url), enabled: row.enabled })),
        silent: found.filter((x) => x.gives === null && x.row.enabled).map(({ row }) => sourceName(row)),
      };
    },

    /**
     * The plugin, the addon or both at the profile's own address, in the place of any other address of the same server;
     * what is not given goes. Of the other stream addons only `keep` is left on. One that does not answer, or that fills
     * one of the profile's collections, is left as it is.
     */
    async edit(at: At, before: ProfileState, keep: string, give: StreamGive): Promise<(s: ProfileState) => ProfileState> {
      if (!remote.ready) throw new Refused(409, "no-streams");
      if ((give !== "addon" && shares(before, at, "plugins")) || (give !== "plugin" && shares(before, at, "addons"))) throw new Refused(409, "streams-shares");
      const streaming = new Set((await askAll(before.addons.filter((r) => !onServer(r)))).filter((x) => x.gives).map((x) => x.row.url));
      const plugin: SourceRow = { url: addressOf(at, "plugins"), name: PLUGIN_NAME, enabled: true, repo_type: "NUVIO_JS" };
      const addon: SourceRow = { url: addressOf(at, "addons"), name: ADDON_NAME, enabled: true };
      return (s) => {
        const left = less(s, onServer);
        const plugins = shares(s, at, "plugins") ? s.plugins : give === "addon" ? left.plugins : put(s.plugins, plugin);
        if (shares(s, at, "addons")) return { ...s, plugins };
        if (keep && !left.addons.some((r) => streaming.has(r.url) && idOf(r) === keep)) throw new Refused(409, "changed-meanwhile");
        const used = JSON.stringify(s.collections);
        const fills = (r: SourceRow) => used.includes(JSON.stringify(r.url.replace(/\/(manifest\.json)?$/i, "")).slice(0, -1));
        // An app asks its addons in their order: the family's comes before the others that give streams.
        const addons = (give === "plugin" ? left.addons : put(s.addons, addon, (r) => streaming.has(r.url)))
          .map((r) => (!streaming.has(r.url) ? r : idOf(r) === keep ? { ...r, enabled: true } : fills(r) ? r : { ...r, enabled: false }));
        return { ...s, plugins, addons };
      };
    },
    /** Takes the plugin and the addon away; the other addons stay as they are. */
    without: (s: ProfileState): ProfileState => less(s, isPrivate),
    /** The lists without what `edit` may take out of them. */
    others: (s: ProfileState): ProfileState => less(s, onServer),

    /** Opens or closes the profile's address, just before a change is written. When the server does not answer, a change
     *  that is not about streams goes on: the next one tells it. */
    async follow(at: At, before: ProfileState, after: ProfileState, locale: Locale, noAnime: boolean): Promise<void> {
      if (!remote.ready) return;
      const had = holds(before, at), has = holds(after, at);
      if (has && (!had || registered(at) !== JSON.stringify(settingsOf(at, locale, noAnime)))) await (had ? register(at, locale, noAnime).catch(() => {}) : register(at, locale, noAnime));
      if (had && !has) await close(at);
    },
    /** Keeps the choice, and tells the server at once when the profile is set up. The language of the titles is no choice:
     *  the streams then go on following it. */
    async setLang(at: At, raw: unknown, locale: Locale, noAnime: boolean): Promise<void> {
      if (!isLang(raw)) throw new Refused(400, "bad-request");
      if (raw === langAt(at, locale)) return;
      const old = db.get<{ value: Uint8Array }>("SELECT value FROM meta WHERE key = ?", langKey(at))?.value;
      const keep = (value: Uint8Array | undefined) => {
        db.run("DELETE FROM meta WHERE key = ?", langKey(at));
        if (value) db.run("INSERT INTO meta (key, value) VALUES (?, ?)", langKey(at), value);
      };
      keep(raw === locale.lang ? undefined : Buffer.from(raw));
      if (!registered(at)) return;
      try {
        await register(at, locale, noAnime);
      } catch (e) {
        keep(old);
        throw e;
      }
    },
    /** Tells the server when the language or set is no longer what it was told. */
    async refresh(at: At, locale: Locale, noAnime: boolean): Promise<void> {
      if (remote.ready && registered(at) && registered(at) !== JSON.stringify(settingsOf(at, locale, noAnime))) await register(at, locale, noAnime).catch(() => {});
    },
    /** Before an account is forgotten: nothing here would know its addresses any more. */
    async closeAll(linkId: string): Promise<void> {
      if (remote.ready) for (const profile of [1, 2, 3, 4, 5, 6]) await close({ linkId, profile });
    },
  };
}
export type Streams = ReturnType<typeof createStreams>;
