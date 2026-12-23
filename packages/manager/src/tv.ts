import { randomBytes } from "node:crypto";
import type { ProfileState, SourceRow } from "@secretary/nuvio";
import { type Locale, presetOf, usesAddon } from "@secretary/presets";
import type { Collections } from "./collections.ts";
import type { Db } from "./db.ts";
import type { Links } from "./links.ts";
import { Refused } from "./members.ts";
import { ADDON_PATH } from "./rules.ts";
import type { Vault } from "./vault.ts";

// The TV set-up: one set of collections for everyone, with its lists and pictures on Secretary Edge (docs/edge.md).
// The lists give IMDb ids, which is what the TV finds a title's watched tick by.

interface At {
  linkId: string;
  profile: number;
}
/** The sets to choose from: the anime one, films without anime, or some of everything. */
export type Kit = "anime" | "films" | "balanced";
export const isKit = (v: unknown): v is Kit => v === "anime" || v === "films" || v === "balanced";
type Obj = Record<string, unknown>;
interface Folder extends Obj {
  title: string;
  sources: Obj[];
}
interface Collection extends Obj {
  id: string;
  title: string;
  folders: Folder[];
}

/** The kit is in English; these are the names a French profile sees. Folder names are mostly studios and genres. */
const FRENCH: Record<string, string> = {
  "Discover - Anime": "Découvrir - Anime", "Anime Studios": "Studios d'anime", "Anime by Genre": "Anime par genre", "Anime by Decade": "Anime par décennie",
  Discover: "Découvrir", "Streaming services": "Plateformes", Trending: "Tendances", New: "Nouveautés", "Best of all time": "Les meilleurs de tous les temps",
  Watchlist: "À voir", Upcoming: "À venir", Popular: "Populaires", Series: "Séries", "Best films": "Meilleurs films", "Best series": "Meilleures séries", Best: "Meilleurs", Watching: "En cours",
};
/** The services of the kit are numbered for this country. */
const SERVICES_IN = "FR";
const OWN = /\.(watchlist|watching)$/;
const KIT_MS = 5 * 60_000;

export interface EdgeMemory {
  base: { nuvio: string[]; mdblist: string[] } | null;
  ticks: Record<string, number>;
}

export function createTv({ db, vault, links, collections, edge, fetch: f = fetch, now = Date.now }: {
  db: Db;
  vault: Vault;
  links: Links;
  collections: Collections;
  edge: { url: string; key: string };
  fetch?: typeof fetch;
  now?: () => number;
}) {
  const ready = Boolean(edge.url && edge.key);
  const kits = new Map<string, { at: number; got: unknown }>();

  async function ask<T>(path: string, init?: RequestInit): Promise<T> {
    if (!ready) throw new Refused(409, "no-edge");
    let res: Response;
    try {
      res = await f(`${edge.url}${path}`, init);
    } catch {
      throw new Refused(502, "edge");
    }
    if (!res.ok) throw new Refused(502, res.status === 401 ? "edge-key" : "edge");
    return (await res.json()) as T;
  }
  const admin = <T>(path: string, body?: unknown) => ask<T>(`/admin/${path}`, { headers: { authorization: `Bearer ${edge.key}` }, ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });

  async function kept(path: string): Promise<unknown> {
    const old = kits.get(path);
    if (old && now() - old.at <= KIT_MS) return old.got;
    const got = await ask<unknown>(path);
    kits.set(path, { at: now(), got });
    return got;
  }
  const checked = (all: unknown): Collection[] => {
    if (!Array.isArray(all) || !all.length) throw new Refused(502, "edge");
    return all as Collection[];
  };
  const kitNow = async () => checked(await kept("/kit.json"));
  /** The sets there are in both languages. */
  const setKit = async (set: Kit, lang: Locale["lang"]) => checked(((await kept(`/kit-${set}.json`)) as Partial<Record<string, unknown>> | null)?.[lang]);

  const kitKey = (at: At) => `tv-kit:${at.linkId}:${at.profile}`;
  /** Which set a profile was last given. */
  function kitAt(at: At): Kit {
    const row = db.get<{ value: Uint8Array }>("SELECT value FROM meta WHERE key = ?", kitKey(at));
    const kit = row && Buffer.from(row.value).toString();
    return isKit(kit) ? kit : "anime";
  }

  const context = (at: At) => `edge:${at.linkId}:${at.profile}`;
  function tokenOf(at: At): string | undefined {
    const row = db.get<{ token: Uint8Array }>("SELECT token FROM edge_tokens WHERE link_id = ? AND profile = ?", at.linkId, at.profile);
    return row && vault.open(row.token, context(at)).toString();
  }
  function tokenFor(at: At): string {
    const kept = tokenOf(at);
    if (kept) return kept;
    const token = randomBytes(24).toString("base64url");
    db.run("INSERT INTO edge_tokens (link_id, profile, token) VALUES (?, ?, ?)", at.linkId, at.profile, vault.seal(token, context(at)));
    return token;
  }
  const baseOf = (at: At) => `${edge.url}/a/${tokenFor(at)}`;
  const mdblistOf = (s: ProfileState) => Object.values(s.keys.mdblist ?? {}).find((v): v is string => typeof v === "string" && v.length > 0) ?? "";
  const mine = (r: SourceRow) => r.url.startsWith(`${edge.url}/a/`);

  const filled = (made: readonly Collection[], base: string) => JSON.parse(JSON.stringify(made).replaceAll("$BASE", base).replaceAll("$ORIGIN", edge.url)) as Collection[];

  /** The profile with these collections, its Edge address among its addons, and the addons they replace switched off. */
  function withLists(s: ProfileState, collectionsAfter: unknown[], base: string, off: boolean): ProfileState {
    // The manager's own addon goes when nothing on the profile needs it any more.
    const manager = (r: SourceRow) => r.url.includes(`${ADDON_PATH}/`) && !collectionsAfter.some(usesAddon);
    const row: SourceRow = { url: `${base}/manifest.json`, name: "Secretary", enabled: true };
    const at0 = s.addons.findIndex((r) => mine(r) || manager(r));
    const replaced = off ? replacedBases(s.collections as Collection[], collectionsAfter as Collection[]) : [];
    const rest = s.addons.filter((r) => !mine(r) && !manager(r)).map((r) => (replaced.some((b) => r.url === b || r.url.startsWith(`${b}/`)) ? { ...r, enabled: false } : r));
    const place = at0 < 0 ? rest.length : Math.min(at0, rest.length);
    return { ...s, collections: collectionsAfter, addons: [...rest.slice(0, place), row, ...rest.slice(place)] };
  }

  /** Is it one that a set-up or the Collections page wrote? The family's own have other ids. */
  async function ours(): Promise<(c: unknown) => boolean> {
    const ids = new Set((await kitNow()).map((c) => c.id));
    return (c) => presetOf(c) !== null || ids.has((c as Collection | null)?.id ?? "");
  }

  /** A set in place of whatever a set-up gave before. A child's profile loses every other collection too, and its address
   *  opens no other list. */
  async function setEdit(at: At, locale: Locale, set: Kit | "kids", off: boolean, mdblist?: string): Promise<(s: ProfileState) => ProfileState> {
    const [all, isOurs] = await Promise.all([setKit(set as Kit, locale.lang), ours()]);
    return (s) => {
      // Through profile 1's address every list would be open to a child, and another set's lists missing to anyone.
      if (s.sharing.addons && at.profile !== 1) throw new Refused(409, set === "kids" ? "tv-kids-shares" : "tv-set-shares");
      const base = baseOf(at);
      const keys = mdblist ? { ...s.keys, mdblist: { api_key: mdblist } } : s.keys;
      const hasOwn = Boolean(mdblistOf({ ...s, keys }));
      const made = all.filter((c) => c.id !== "sectv:streaming" || locale.region === SERVICES_IN).map((c) => ({ ...c, folders: c.folders.filter((x) => hasOwn || !x.sources.every((y) => OWN.test(String(y.catalogId)))) }));
      const rest = set === "kids" ? [] : s.collections.filter((c) => !isOurs(c));
      return withLists({ ...s, keys }, [...filled(made, base), ...rest], base, off);
    };
  }

  /** Puts the kit on a profile. `kids`: the children's instead. `first` says that profile 1 of the account is set up in the same go. */
  async function edit(at: At, locale: Locale, { off, mdblist, first, kids, kit }: { off: boolean; mdblist?: string; first: boolean; kids: boolean; kit: Kit }): Promise<(s: ProfileState) => ProfileState> {
    if (kids || kit !== "anime") return setEdit(at, locale, kids ? "kids" : kit, off, mdblist);
    const all = await kitNow();
    // Coming from another set, what that one gave goes.
    const isOurs = kitAt(at) === "anime" ? () => false : await ours();
    return (before) => {
      const s = { ...before, collections: before.collections.filter((c) => !isOurs(c) || all.some((x) => x.id === (c as Collection).id)) };
      // A profile that uses profile 1's addons finds only the lists those have.
      const shares = s.sharing.addons && at.profile !== 1;
      const owner = shares ? { ...at, profile: 1 } : at;
      if (shares && !first && !tokenOf(owner)) throw new Refused(409, "tv-first");
      const base = baseOf(owner);
      const keys = mdblist ? { ...s.keys, mdblist: { api_key: mdblist } } : s.keys;
      const hasOwn = !shares && Boolean(mdblistOf({ ...s, keys }));
      const name = (t: string) => (locale.lang === "fr" ? (FRENCH[t] ?? t) : t);
      const made = all.filter((c) => locale.region === SERVICES_IN || !/^service\./.test(String(c.folders[0]?.sources[0]?.catalogId))).map((c): Collection => ({
        ...c, title: name(c.title),
        // Without a key, or with someone else's, these would be empty or theirs.
        folders: c.folders.filter((x) => hasOwn || !x.sources.every((y) => OWN.test(String(y.catalogId)))).map((x) => ({ ...x, title: name(x.title), sources: x.sources.map((y) => ({ ...y, title: name(String(y.title)) })) })),
      }));
      const placed = collections.put(s, filled(made, base).map((collection) => ({ collection, leftOut: [] })));
      return shares ? { ...placed, keys } : withLists({ ...s, keys }, placed.collections, base, off);
    };
  }

  return {
    ready,
    edit,
    /** Tells Secretary Edge about the profile, just before its collections are written. Nothing is sent for a preview. */
    async register(at: At, locale: Locale, after: ProfileState, kids: boolean, kit: Kit): Promise<void> {
      if (after.sharing.addons && at.profile !== 1) return;
      const kept = await admin<{ kids?: boolean; kit?: string }>("tenant", { id: `${at.linkId}:${at.profile}`, token: tokenFor(at), mdblist: mdblistOf(after), language: locale.lang === "fr" ? "fr-FR" : "en-US", region: locale.region, kids, kit: kids || kit === "anime" ? "" : kit });
      // An older Worker would leave a child's address open to every list.
      if ((kids && kept.kids !== true) || (!kids && kit !== "anime" && kept.kit !== kit)) throw new Refused(502, "edge-old");
      db.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", kitKey(at), Buffer.from(kit));
    },
    /** Its collections come from Secretary Edge now. */
    on: (s: ProfileState) => ready && JSON.stringify(s.collections).includes(`${edge.url}/a/`),
    kitAt,
    isSetUp: (at: At) => tokenOf(at) !== undefined,
    mdblistOf,
    idmap: () => ask<never[]>("/idmap.json"),
    memory(at: At): Promise<EdgeMemory> {
      const user = links.client(at.linkId).session.get()?.userId ?? "";
      return admin<EdgeMemory>(`memory?profile=${at.profile}&user=${encodeURIComponent(user)}`);
    },
  };
}
export type Tv = ReturnType<typeof createTv>;

/** Addresses of addons that a collection used before, and none does after. */
export function replacedBases(before: readonly Collection[], after: readonly Collection[]): string[] {
  const bases = (list: readonly Collection[]) => new Set(list.flatMap((c) => (c.folders ?? []).flatMap((x) => (x.sources ?? []).flatMap((y) => (typeof y.addonBaseUrl === "string" && y.addonBaseUrl ? [y.addonBaseUrl.replace(/\/(manifest\.json)?$/, "")] : [])))));
  const still = bases(after);
  return [...bases(before)].filter((b) => !still.has(b));
}
