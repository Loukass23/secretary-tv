import { randomUUID } from "node:crypto";
import {
  type AppPlace, type AppSetting, type AppValue, avatarCatalog, avatarImage, createClient, credentialNames, type HomeSettings, type KV, listProfiles, type ListRow, MANAGER_SETTINGS, memoryKv, type NuvioClient, type NuvioConfig,
  type Profile, profileCounts, type ProfileCounts, pullAddons, pullApps, pullCollections, pullPlugins, pullSettings, type QrLogin, readable, signOut, startQrLogin, toHome, waitForQrLogin,
} from "@secretary/nuvio";
import { presetOf } from "@secretary/presets";
import type { Db } from "./db.ts";
import { Refused } from "./members.ts";
import { hostOf, sourceName } from "./rules.ts";
import type { Vault } from "./vault.ts";

export interface Link {
  id: string;
  label: string;
}

export interface SourceView {
  name: string;
  /** The server it comes from. Never the whole address: it often holds a personal key. */
  host: string;
  enabled: boolean;
}

export interface ProfileView {
  index: number;
  name: string;
  color: string;
  avatar: string | null;
  locked: boolean;
  /** Uses profile 1's list instead of its own. */
  sharesAddons: boolean;
  sharesPlugins: boolean;
  /** Each of these is null when Nuvio did not answer for it, which is not the same as empty. */
  addons: SourceView[] | null;
  plugins: SourceView[] | null;
  /** `preset`: which of the manager's own it is. */
  collections: { title: string; folders: number; preset?: string }[] | null;
  keys: string[] | null;
  counts: ProfileCounts | null;
  /** The TV home as the manager set it; null also when the server cannot keep one. */
  home: Pick<HomeSettings, "kids" | "cards" | "lang"> | null;
  /** What the Nuvio apps are set to, and where; a value is null where nothing was chosen. */
  apps: Record<AppSetting, { place: AppPlace; value: AppValue | null }[]> | null;
}

export interface AccountView extends Link {
  /** `signed-out`: Nuvio ended the session, so the account has to be linked again. */
  state: "ok" | "signed-out" | "unreachable";
  profiles: ProfileView[];
  readAt: number;
}

export type PendingState = "waiting" | "linked" | "expired" | "refused" | "other-account" | "failed";

interface Pending {
  state: PendingState;
  login: QrLogin;
  stop: AbortController;
  linkId?: string;
}

const VIEW_MS = 60_000;
const PENDING_MAX = 10;
const DEVICE = "Secretary Manager";

const toSource = (r: ListRow | (Partial<ListRow> & { url: string })): SourceView => ({
  name: sourceName({ url: r.url, name: r.name ?? null }), host: hostOf(r.url), enabled: r.enabled !== false,
});

const orNull = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export const cleanLabel = (raw: unknown): string => {
  const label = typeof raw === "string" ? raw.trim() : "";
  if (!label || label.length > 40) throw new Refused(400, "bad-name");
  return label;
};

/** The linked Nuvio accounts. Each has a session of its own, kept encrypted and renewed by one client only. */
export function createLinks({ db, vault, nuvio, publicUrl, fetch: f = fetch, now = Date.now, sleep }: {
  db: Db;
  vault: Vault;
  nuvio: NuvioConfig;
  /** The manager's own address: its avatars are shown even when it is a local one. */
  publicUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}) {
  const clients = new Map<string, NuvioClient>();
  const views = new Map<string, { at: number; view: Promise<AccountView> }>();
  const pending = new Map<string, Pending>();

  /** What the client stores (its session) goes in the link's row, sealed. */
  function rowKv(id: string): KV {
    const context = `link:${id}`;
    const box = db.get<{ session: Uint8Array | null }>("SELECT session FROM links WHERE id = ?", id)?.session;
    const values: Record<string, unknown> = box ? JSON.parse(vault.open(box, context).toString()) : {};
    return {
      get: <T>(k: string) => (values[k] ?? null) as T | null,
      set(k, v) {
        values[k] = v;
        db.run("UPDATE links SET session = ? WHERE id = ?", vault.seal(JSON.stringify(values), context), id);
      },
    };
  }

  const get = (id: string) => db.get<Link>("SELECT id, label FROM links WHERE id = ?", id);
  const must = (id: string): Link => {
    const l = get(id);
    if (!l) throw new Refused(404, "not-found");
    return l;
  };

  function client(id: string): NuvioClient {
    must(id);
    let c = clients.get(id);
    if (!c) clients.set(id, (c = createClient({ config: nuvio, kv: rowKv(id), fetch: f, now })));
    return c;
  }

  async function readProfile(c: NuvioClient, p: Profile, avatars: ReadonlyMap<string, string>, counts: ((i: number) => ProfileCounts) | null): Promise<ProfileView> {
    const [addons, plugins, collections, keys, home, apps] = await Promise.all([
      orNull(pullAddons(c, p.index)),
      orNull(pullPlugins(c, p.index)),
      orNull(pullCollections(c, p.index)),
      orNull(credentialNames(c, p.index)),
      orNull(pullSettings(c, p.index, MANAGER_SETTINGS).then((s) => (s === undefined ? null : toHome(s)))),
      orNull(pullApps(c, p.index)),
    ]);
    const avatar = avatarImage(p, avatars);
    return {
      index: p.index,
      name: p.name,
      color: /^#[0-9a-f]{3,8}$/i.test(p.color) ? p.color : "#1E88E5",
      avatar: avatar && (/^https:\/\//i.test(avatar) || avatar.startsWith(`${publicUrl}/avatars/`)) ? avatar : null,
      locked: p.locked,
      sharesAddons: p.usesPrimaryAddons,
      sharesPlugins: p.usesPrimaryPlugins,
      addons: addons && addons.map(toSource),
      plugins: plugins && [...plugins.rows, ...plugins.foreign].map(toSource),
      collections: collections && collections.collections.map((x) => ({ title: x.title, folders: x.folders.length, ...(presetOf(x) ? { preset: presetOf(x)! } : {}) })),
      keys,
      counts: counts && counts(p.index),
      home: home && { kids: home.kids, cards: home.cards, ...(home.lang && { lang: home.lang }) },
      // Without the paths: one names a TV by its id.
      apps: apps ? (Object.fromEntries(Object.entries(readable(apps)).map(([k, list]) => [k, list.map(({ place, value }) => ({ place, value }))])) as ProfileView["apps"]) : null,
    };
  }

  async function read(link: Link): Promise<AccountView> {
    const c = client(link.id);
    const view: AccountView = { ...link, state: "ok", profiles: [], readAt: now() };
    if (!c.session.signedIn()) return { ...view, state: "signed-out" };
    try {
      const profiles = await listProfiles(c);
      const [avatars, counts] = await Promise.all([avatarCatalog(c), orNull(profileCounts(c))]);
      // One profile at a time, to stay a light visitor on Nuvio's servers.
      for (const p of profiles) view.profiles.push(await readProfile(c, p, avatars, counts));
    } catch {
      return { ...view, profiles: [], state: c.session.signedIn() ? "unreachable" : "signed-out" };
    }
    return view;
  }

  /** Keeps the new session under the account it belongs to: a known account is linked again, not twice. */
  function keep(temp: NuvioClient, label: string, relink?: string): string {
    const session = temp.session.get()!;
    const known = db.get<{ id: string }>("SELECT id FROM links WHERE backend = ? AND user_id = ?", nuvio.url, session.userId)?.id;
    if (relink && known !== relink) throw new Refused(409, "other-account");
    const id = known ?? randomUUID();
    if (!known) db.run("INSERT INTO links (id, label, backend, user_id, created_at) VALUES (?, ?, ?, ?, ?)", id, label, nuvio.url, session.userId, now());
    client(id).session.set(session);
    views.delete(id);
    return id;
  }

  return {
    get,
    must,
    client,
    list: () => db.all<Link>("SELECT id, label FROM links ORDER BY created_at"),

    /** Opens a sign-in that the account's owner approves on their own device; no password comes here. */
    async start(rawLabel: unknown, relink?: string, linked: (label: string) => void = () => {}): Promise<{ id: string; url: string; expiresAt: number }> {
      const label = relink ? must(relink).label : cleanLabel(rawLabel);
      for (const [id, p] of pending) if (p.state !== "waiting" || p.login.expiresAt < now()) pending.delete(id);
      if (pending.size >= PENDING_MAX) throw new Refused(429, "too-many");
      const temp = createClient({ config: nuvio, kv: memoryKv(), fetch: f, now });
      let login: QrLogin;
      try {
        login = await startQrLogin(temp, { deviceName: DEVICE });
      } catch {
        throw new Refused(502, "nuvio");
      }
      if (!/^https?:\/\//i.test(login.url)) throw new Refused(502, "nuvio");
      const id = randomUUID();
      const p: Pending = { state: "waiting", login, stop: new AbortController() };
      pending.set(id, p);
      waitForQrLogin(temp, login, { signal: p.stop.signal, sleep }).then(
        (outcome) => {
          if (outcome !== "signed-in") {
            p.state = outcome === "expired" ? "expired" : "refused";
            return;
          }
          // Cancelled here just as the phone approved: the session must not outlive the wish for it.
          if (p.stop.signal.aborted) return signOut(temp);
          try {
            p.linkId = keep(temp, label, relink);
            p.state = "linked";
            linked(must(p.linkId).label);
          } catch (e) {
            p.state = e instanceof Refused && e.code === "other-account" ? "other-account" : "failed";
            return signOut(temp);
          }
        },
      ).catch(() => {
        p.state = "failed";
      });
      return { id, url: login.url, expiresAt: login.expiresAt };
    },
    pending(id: string): { state: PendingState; linkId?: string } {
      const p = pending.get(id);
      return p ? { state: p.state, linkId: p.linkId } : { state: "expired" };
    },
    cancel(id: string): void {
      pending.get(id)?.stop.abort();
      pending.delete(id);
    },

    /** The account as the dashboard shows it, read again when the last look is over a minute old or `fresh` is asked. */
    view(link: Link, fresh = false): Promise<AccountView> {
      const last = views.get(link.id);
      if (last && !fresh && now() - last.at < VIEW_MS) return last.view.then((v) => ({ ...v, label: link.label }));
      const view = read(link);
      views.set(link.id, { at: now(), view });
      // A look that failed is not kept, so the next one asks again.
      void view.then((v) => v.state !== "ok" && views.get(link.id)?.view === view && views.delete(link.id), () => views.delete(link.id));
      return view;
    },

    /** The profile changed: the next look reads it again. */
    forget: (id: string) => void views.delete(id),

    rename(id: string, raw: unknown): void {
      must(id);
      db.run("UPDATE links SET label = ? WHERE id = ?", cleanLabel(raw), id);
    },
    /** Ends the manager's session. The account keeps its place, its people and its backups until it is removed. */
    async unlink(id: string): Promise<void> {
      await signOut(client(id));
      views.delete(id);
    },
    /** Forgets the account and its backups; only once it is unlinked. Nothing changes on Nuvio. */
    remove(id: string): void {
      if (client(id).session.signedIn()) throw new Refused(409, "still-linked");
      db.run("DELETE FROM links WHERE id = ?", id);
      clients.delete(id);
      views.delete(id);
    },

    /** The profiles a member may see, by link. */
    grants(memberId: string): Map<string, Set<number>> {
      const out = new Map<string, Set<number>>();
      for (const g of db.all<{ link_id: string; profile: number }>("SELECT link_id, profile FROM grants WHERE member_id = ?", memberId)) {
        out.set(g.link_id, (out.get(g.link_id) ?? new Set()).add(g.profile));
      }
      return out;
    },
    /** Replaces what a member may see. */
    setGrants(memberId: string, raw: unknown): void {
      if (!Array.isArray(raw) || raw.length > 200) throw new Refused(400, "bad-request");
      const rows = raw.map((g: { linkId?: unknown; profile?: unknown } | null) => {
        if (typeof g?.linkId !== "string" || !get(g.linkId) || !Number.isInteger(g.profile) || Number(g.profile) < 1 || Number(g.profile) > 6) throw new Refused(400, "bad-request");
        return [g.linkId, Number(g.profile)] as const;
      });
      db.tx(() => {
        db.run("DELETE FROM grants WHERE member_id = ?", memberId);
        for (const [link, profile] of rows) db.run("INSERT OR IGNORE INTO grants (member_id, link_id, profile) VALUES (?, ?, ?)", memberId, link, profile);
      });
    },
    stop(): void {
      for (const p of pending.values()) p.stop.abort();
    },
  };
}

export type Links = ReturnType<typeof createLinks>;
