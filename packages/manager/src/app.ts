import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { type HomeCard, isHomeCard, NUVIO_APPS, type NuvioApp } from "@secretary/nuvio";
import { createMeta, type MetaSource } from "@secretary/meta";
import { parseLocale, presetById, PRESETS, REGIONS } from "@secretary/presets";
import { createAddon } from "./addon.ts";
import { type AppPreset, isAppPreset } from "./apps.ts";
import { AVATAR_MAX_BYTES, type Avatars, createAvatars } from "./avatars.ts";
import { type Backups, createBackups } from "./backups.ts";
import { type Changes, createChanges, type Order, type Target } from "./changes.ts";
import { createDbCache } from "./cache.ts";
import { type Collections, createCollections } from "./collections.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import { createHistory, type History } from "./history.ts";
import { createLimiter } from "./limits.ts";
import { type AccountView, createLinks, type Links } from "./links.ts";
import { cleanName, createMembers, type Member, type Members, Refused, SESSION_MS } from "./members.ts";
import { createPolicy, type Policy } from "./policy.ts";
import { ADDON_PATH, COPY_SECTIONS, type CopySection } from "./rules.ts";
import { createStreams, isStreamGive, type StreamGive, type Streams } from "./streams.ts";
import { createTv, isKit, type Kit, type Tv } from "./tv.ts";
import { createYoutube, FIND_MAX, type Youtube } from "./youtube.ts";
import { cleanSubscriptions, type Subscription } from "@secretary/youtube";
import type { Vault } from "./vault.ts";

/** Set by the server from the connection, never taken from the request (main.ts drops it there). */
export const IP_HEADER = "x-manager-ip";

const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "font-src 'self'", "manifest-src 'self'",
  // Avatars come from the Nuvio server or wherever a profile points.
  "img-src 'self' data: https:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join("; ");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
};

type Env = { Variables: { me: Member; token: string } };

export interface Services {
  members: Members;
  links: Links;
  backups: Backups;
  policy: Policy;
  changes: Changes;
  avatars: Avatars;
  collections: Collections;
  tv: Tv;
  streams: Streams;
  history: History;
  youtube: Youtube;
  meta: MetaSource | null;
  /** Drops film data older than a month. */
  pruneCache(): void;
  /** Adds a line to the activity log. `detail` is a name or a label, never a secret. */
  log(who: string, action: string, detail?: string): void;
}

export function createServices({ db, vault, config, fetch: f, metaFetch = f, edgeFetch = f, streamsFetch = f, youtubeFetch = f, now = Date.now, sleep }: {
  db: Db;
  vault: Vault;
  config: Pick<Config, "nuvio" | "publicUrl" | "tmdbKey" | "tvdbKey" | "tvdbPin"> & Partial<Pick<Config, "edge" | "streams">>;
  fetch?: typeof fetch;
  /** For TMDB and TheTVDB, when it is not the same (the demo). */
  metaFetch?: typeof fetch;
  /** For Secretary Edge and MDBList, likewise. */
  edgeFetch?: typeof fetch;
  /** For the plugin's server and the addons, likewise. */
  streamsFetch?: typeof fetch;
  /** For YouTube, likewise. */
  youtubeFetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Services {
  const links = createLinks({ db, vault, nuvio: config.nuvio, publicUrl: config.publicUrl, fetch: f, now, sleep });
  const policy = createPolicy({ db, vault, links, now });
  const cache = createDbCache(db, now);
  const meta = config.tmdbKey ? createMeta({ tmdbKey: config.tmdbKey, tvdbKey: config.tvdbKey, tvdbPin: config.tvdbPin, cache, fetch: metaFetch, now }) : null;
  const collections = createCollections({ db, vault, links, meta, publicUrl: config.publicUrl });
  const tv = createTv({ db, vault, links, collections, edge: config.edge ?? { url: "", key: "" }, fetch: edgeFetch, now });
  const streams = createStreams({ db, vault, links, server: config.streams ?? { url: "", key: "" }, fetch: streamsFetch, now });
  return {
    tv,
    streams,
    history: createHistory({ db, links, tv, fetch: edgeFetch, now }),
    youtube: createYoutube({ links, policy, fetch: youtubeFetch }),
    members: createMembers(db, now),
    links,
    backups: createBackups({ db, vault, links, now }),
    policy,
    changes: createChanges({ db, vault, links, policy, collections, tv, streams, now }),
    collections,
    meta,
    pruneCache: () => cache.prune(),
    avatars: createAvatars({ db, publicUrl: config.publicUrl, now }),
    log: (who, action, detail = "") => void db.run("INSERT INTO events (at, who, action, detail) VALUES (?, ?, ?, ?)", now(), who, action, detail),
  };
}

export function createApp({ db, config, services, now = Date.now }: {
  db: Db;
  config: Pick<Config, "publicUrl" | "webDir">;
  services: Services;
  now?: () => number;
}) {
  const { members, links, backups, policy, changes, avatars, collections, tv, streams, history, youtube, log } = services;
  const secure = config.publicUrl.startsWith("https:");
  // `__Host-`: a sibling subdomain (the Nuvio server's, say) can neither read nor set it.
  const COOKIE = secure ? "__Host-manager" : "manager";
  const perName = createLimiter({ max: 8, windowMs: 15 * 60_000, now });
  const perIp = createLimiter({ max: 40, windowMs: 15 * 60_000, now });
  /** What one person may have YouTube asked, so that it goes on answering this address. */
  const perViewer = createLimiter({ max: 200, windowMs: 15 * 60_000, now });
  const app = new Hono<Env>();

  const signIn = (c: Context<Env>, token: string) =>
    setCookie(c, COOKIE, token, { httpOnly: true, secure, sameSite: "Lax", path: "/", maxAge: SESSION_MS / 1000 });
  const ip = (c: Context) => c.req.header(IP_HEADER) ?? "";
  const body = async (c: Context): Promise<Record<string, unknown>> => {
    const b: unknown = await c.req.json().catch(() => null);
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new Refused(400, "bad-request");
    return b as Record<string, unknown>;
  };

  /** An order as sent by the web app, checked piece by piece. Who may give it is checked apart. */
  function cleanOrder(raw: unknown): Order {
    const o = raw as Record<string, unknown> | null;
    const target = (t: unknown): Target => {
      const { linkId, profile } = (t ?? {}) as Partial<Target>;
      if (typeof linkId !== "string" || !links.get(linkId) || !Number.isInteger(profile) || profile! < 1 || profile! > 6) throw new Refused(400, "bad-request");
      return { linkId, profile: profile! };
    };
    const targets = (list: unknown) => {
      if (!Array.isArray(list) || !list.length || list.length > 100) throw new Refused(400, "bad-request");
      const seen = new Map(list.map(target).map((t) => [`${t.linkId}/${t.profile}`, t]));
      return [...seen.values()];
    };
    if (o?.do === "rules") return { do: "rules", ...(o.targets !== undefined && { targets: targets(o.targets) }) };
    if (o?.do === "undo" && typeof o.change === "string") return { do: "undo", change: o.change };
    if (o?.do === "copy") {
      const sections = Array.isArray(o.sections) ? COPY_SECTIONS.filter((s) => (o.sections as CopySection[]).includes(s)) : [];
      if (!sections.length || (o.how !== "add" && o.how !== "replace")) throw new Refused(400, "bad-request");
      return { do: "copy", from: target(o.from), targets: targets(o.targets), sections, how: o.how };
    }
    if (o?.do === "collections") {
      if (!Array.isArray(o.presets) || o.presets.some((p) => typeof p !== "string" || !presetById(p))) throw new Refused(400, "bad-request");
      return { do: "collections", targets: targets(o.targets), presets: PRESETS.map((p) => p.id).filter((id) => (o.presets as string[]).includes(id)) };
    }
    if (o?.do === "tv") {
      const given = (o.mdblist ?? {}) as Record<string, unknown>;
      if (typeof given !== "object" || Object.values(given).some((k) => typeof k !== "string" || !/^[\w-]{10,100}$/.test(k))) throw new Refused(400, "bad-key");
      const kit = (o.kit ?? {}) as Record<string, unknown>;
      if (typeof kit !== "object" || !Object.values(kit).every(isKit)) throw new Refused(400, "bad-request");
      return { do: "tv", targets: targets(o.targets), off: o.off === true, mdblist: { ...given } as Record<string, string>, kit: { ...kit } as Record<string, Kit> };
    }
    if (o?.do === "streams") {
      const keep = (o.keep ?? {}) as Record<string, unknown>;
      if (typeof keep !== "object" || Object.values(keep).some((id) => typeof id !== "string" || id.length > 40)) throw new Refused(400, "bad-request");
      const give = (o.give ?? {}) as Record<string, unknown>;
      if (typeof give !== "object" || !Object.values(give).every(isStreamGive)) throw new Refused(400, "bad-request");
      return { do: "streams", targets: targets(o.targets), give: { ...give } as Record<string, StreamGive>, keep: { ...keep } as Record<string, string>, remove: o.remove === true };
    }
    if (o?.do === "home") {
      const given = o.cards;
      const fine = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
      if (!fine(given) || Object.values(given as object).some((c) => !fine(c) || Object.entries(c as object).some(([k, on]) => !isHomeCard(k) || typeof on !== "boolean"))) throw new Refused(400, "bad-request");
      return { do: "home", targets: targets(o.targets), cards: { ...(given as Record<string, Partial<Record<HomeCard, boolean>>>) } };
    }
    if (o?.do === "apps") {
      const list = targets(o.targets);
      const preset = (o.preset ?? {}) as Record<string, unknown>;
      const apps = Array.isArray(o.apps) ? NUVIO_APPS.filter((x) => (o.apps as NuvioApp[]).includes(x)) : [];
      if (typeof preset !== "object" || !apps.length || list.some((t) => !Object.hasOwn(preset, `${t.linkId}/${t.profile}`)) || !Object.values(preset).every(isAppPreset)) throw new Refused(400, "bad-request");
      return { do: "apps", targets: list, preset: { ...preset } as Record<string, AppPreset>, apps };
    }
    if (o?.do === "youtube") {
      const list = targets(o.targets);
      const given = (o.channels ?? {}) as Record<string, unknown>;
      const channels: Record<string, Subscription[]> = {};
      for (const t of list) {
        const key = `${t.linkId}/${t.profile}`;
        const raw = typeof given === "object" && Object.hasOwn(given, key) ? given[key] : null;
        channels[key] = cleanSubscriptions(raw);
        // A list that is not wholly understood is not applied in part.
        if (!Array.isArray(raw) || channels[key].length !== raw.length) throw new Refused(400, "bad-request");
      }
      return { do: "youtube", targets: list, channels };
    }
    if (o?.do === "look") {
      if (o.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(o.color))) throw new Refused(400, "bad-request");
      return {
        do: "look",
        target: target(o.target),
        ...(o.name !== undefined && { name: cleanName(o.name) }),
        ...(o.color !== undefined && { color: String(o.color) }),
        // Only pictures from the gallery: any other address would let the family's TVs be sent anywhere.
        ...(o.avatar !== undefined && { avatarUrl: o.avatar === null ? null : avatars.usable(String(o.avatar)) }),
      };
    }
    throw new Refused(400, "bad-request");
  }

  /** Admins may do anything; members may change the look and the YouTube channels of their profiles, and take the family's
   *  suggestions on them. */
  function allowed(me: Member, order: Order): Order {
    if (me.role === "admin") return order;
    const grants = links.grants(me.id);
    const own = (t: Target) => grants.get(t.linkId)?.has(t.profile) === true;
    if (order.do === "look" && own(order.target)) return order;
    if (order.do === "rules" && order.targets?.every(own)) return order;
    if (order.do === "youtube" && order.targets.every(own)) return order;
    throw new Refused(403, "not-yours");
  }

  app.use(async (c, next) => {
    await next();
    c.header("Content-Security-Policy", CSP);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    if (secure) c.header("Strict-Transport-Security", "max-age=31536000");
  });
  app.onError((e, c) => {
    if (e instanceof Refused) return c.json({ error: e.code }, e.status);
    console.error(`${c.req.method} ${c.req.path}:`, e);
    return c.json({ error: "server" }, 500);
  });

  app.get("/health", (c) => c.json({ ok: true }));

  app.use("/api/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    // Another site can make a browser send the cookie; it cannot make it claim to be this one.
    if (c.req.method !== "GET" && c.req.header("origin") !== config.publicUrl) throw new Refused(403, "bad-origin");
    await next();
  });

  // Open to anyone: signing in and using an invite.

  app.post("/api/sign-in", async (c) => {
    const b = await body(c);
    const key = `${ip(c)}|${String(b.username ?? "").trim().toLowerCase().slice(0, 60)}`;
    if (!perIp.take(ip(c)) || !perName.take(key)) throw new Refused(429, "too-many");
    const { member, session } = await members.signIn(b.username, b.password);
    perName.clear(key);
    signIn(c, session);
    return c.json(member);
  });
  app.post("/api/invite/read", async (c) => {
    if (!perIp.take(ip(c))) throw new Refused(429, "too-many");
    return c.json(members.readInvite(String((await body(c)).token ?? "")));
  });
  app.post("/api/invite/accept", async (c) => {
    if (!perIp.take(ip(c))) throw new Refused(429, "too-many");
    const b = await body(c);
    const { member, session } = await members.accept(String(b.token ?? ""), b);
    log(member.name, "joined");
    signIn(c, session);
    return c.json(member);
  });

  // Members, from here on.

  const signedIn = new Hono<Env>();
  signedIn.use(async (c, next) => {
    const token = getCookie(c, COOKIE) ?? "";
    const me = token ? members.signedIn(token) : undefined;
    if (!me) throw new Refused(401, "signed-out");
    c.set("me", me);
    c.set("token", token);
    await next();
  });

  signedIn.get("/me", (c) => c.json(c.get("me")));
  signedIn.patch("/me", async (c) => c.json(members.update(c.get("me").id, await body(c))));
  signedIn.post("/me/password", async (c) => {
    const b = await body(c);
    if (!perName.take(`password|${c.get("me").id}`)) throw new Refused(429, "too-many");
    signIn(c, await members.changePassword(c.get("me").id, b.current, b.next));
    return c.json({ ok: true });
  });
  signedIn.post("/sign-out", (c) => {
    members.signOut(c.get("token"));
    deleteCookie(c, COOKIE, { path: "/", secure });
    return c.json({ ok: true });
  });

  /** Everything for an admin; for a member, only the profiles given to them. */
  signedIn.get("/accounts", async (c) => {
    const me = c.get("me");
    const fresh = c.req.query("fresh") === "1";
    const grants = me.role === "admin" ? null : links.grants(me.id);
    const seen = links.list().filter((l) => !grants || grants.has(l.id));
    const views = await Promise.all(seen.map((l) => links.view(l, fresh)));
    return c.json(views.map((v): AccountView => (grants ? { ...v, profiles: v.profiles.filter((p) => grants.get(v.id)!.has(p.index)) } : v)));
  });

  signedIn.post("/plan", async (c) => c.json(await changes.plan(allowed(c.get("me"), cleanOrder((await body(c)).order)))));
  signedIn.post("/apply", async (c) => {
    const b = await body(c);
    const order = allowed(c.get("me"), cleanOrder(b.order));
    const tokens = b.tokens as Record<string, string> | null;
    if (!tokens || typeof tokens !== "object") throw new Refused(400, "bad-request");
    return c.json(await changes.apply(order, tokens, c.get("me").name));
  });

  signedIn.get("/avatars", (c) => c.json(avatars.list(c.get("me"))));
  signedIn.post("/avatars", async (c) => {
    const me = c.get("me");
    if (!perName.take(`avatar|${me.id}`)) throw new Refused(429, "too-many");
    const file = new Uint8Array(await c.req.arrayBuffer());
    if (!file.length || file.length > AVATAR_MAX_BYTES) throw new Refused(400, "bad-image");
    const part = (k: string, or: number) => {
      const n = Number(c.req.query(k) ?? or);
      return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : or;
    };
    const child = [...links.grants(me.id)].some(([link, set]) => [...set].some((p) => policy.place(link, p).tags.has("kids")));
    return c.json(await avatars.add(me, file, { x: part("x", 0), y: part("y", 0), size: Math.max(0.05, part("size", 1)) }, c.req.query("name") ?? "", child));
  });
  signedIn.get("/avatars/:id", (c) => {
    const image = avatars.preview(c.get("me"), c.req.param("id"));
    if (!image) throw new Refused(404, "not-found");
    c.header("Content-Type", "image/webp");
    return c.body(new Uint8Array(image));
  });
  signedIn.delete("/avatars/:id", (c) => {
    avatars.remove(c.get("me"), c.req.param("id"));
    return c.json({ ok: true });
  });

  signedIn.get("/youtube", async (c) => {
    const me = c.get("me");
    const grants = me.role === "admin" ? null : links.grants(me.id);
    return c.json(await youtube.views((t) => !grants || grants.get(t.linkId)?.has(t.profile) === true, c.req.query("fresh") === "1"));
  });
  signedIn.get("/youtube/search", async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (q.length < 2 || q.length > 100) throw new Refused(400, "bad-request");
    if (!perViewer.take(c.get("me").id)) throw new Refused(429, "too-many");
    return c.json(await youtube.search(q, c.get("me").lang));
  });
  signedIn.post("/youtube/find", async (c) => {
    const { links: raw } = await body(c);
    if (!Array.isArray(raw) || !raw.length || raw.length > FIND_MAX || raw.some((x) => typeof x !== "string" || x.length > 200)) throw new Refused(400, "bad-request");
    if (!raw.every(() => perViewer.take(c.get("me").id))) throw new Refused(429, "too-many");
    return c.json(await youtube.find(raw as string[]));
  });

  // Admins, from here on.

  const admin = new Hono<Env>();
  admin.use(async (c, next) => {
    if (c.get("me").role !== "admin") throw new Refused(403, "admins-only");
    await next();
  });

  admin.post("/links", async (c) => {
    const b = await body(c);
    const who = c.get("me").name;
    return c.json(await links.start(b.label, typeof b.relink === "string" ? b.relink : undefined, (label) => log(who, "linked", label)));
  });
  admin.get("/links/pending/:id", (c) => c.json(links.pending(c.req.param("id"))));
  admin.delete("/links/pending/:id", (c) => {
    links.cancel(c.req.param("id"));
    return c.json({ ok: true });
  });
  admin.patch("/links/:id", async (c) => {
    links.rename(c.req.param("id"), (await body(c)).label);
    return c.json({ ok: true });
  });
  admin.post("/links/:id/unlink", async (c) => {
    const l = links.must(c.req.param("id"));
    await links.unlink(l.id);
    log(c.get("me").name, "unlinked", l.label);
    return c.json({ ok: true });
  });
  admin.delete("/links/:id", async (c) => {
    const l = links.must(c.req.param("id"));
    if (links.client(l.id).session.signedIn()) throw new Refused(409, "still-linked");
    await streams.closeAll(l.id);
    links.remove(l.id);
    log(c.get("me").name, "removed-account", l.label);
    return c.json({ ok: true });
  });

  admin.get("/links/:id/backups", (c) => c.json(backups.list(links.must(c.req.param("id")).id)));
  admin.post("/links/:id/backups", async (c) => {
    const l = links.must(c.req.param("id"));
    const b = await backups.run(l.id);
    log(c.get("me").name, "backed-up", l.label);
    return c.json(b);
  });
  admin.get("/links/:id/backups/:backup", (c) => {
    const l = links.must(c.req.param("id"));
    const { createdAt, json } = backups.read(l.id, c.req.param("backup"));
    log(c.get("me").name, "downloaded-backup", l.label);
    c.header("Content-Type", "application/json");
    c.header("Content-Disposition", `attachment; filename="nuvio-backup-${new Date(createdAt).toISOString().slice(0, 10)}.json"`);
    return c.body(new Uint8Array(json));
  });
  admin.delete("/links/:id/backups/:backup", (c) => {
    const l = links.must(c.req.param("id"));
    backups.remove(l.id, c.req.param("backup"));
    log(c.get("me").name, "deleted-backup", l.label);
    return c.json({ ok: true });
  });

  admin.get("/family", (c) =>
    c.json({
      members: members.list().map((m) => ({ ...m, grants: [...links.grants(m.id)].flatMap(([linkId, set]) => [...set].map((profile) => ({ linkId, profile }))) })),
      invites: members.invites(),
    }));
  const inviteUrl = (token: string) => `${config.publicUrl}/#/invite/${token}`;
  admin.post("/invites", async (c) => {
    const b = await body(c);
    const { token } = members.invite(b);
    log(c.get("me").name, "invited", String(b.name).trim());
    return c.json({ url: inviteUrl(token) });
  });
  admin.delete("/invites/:id", (c) => {
    if (!members.cancelInvite(c.req.param("id"))) throw new Refused(404, "not-found");
    return c.json({ ok: true });
  });
  admin.post("/members/:id/reset", (c) => {
    const id = c.req.param("id");
    const url = inviteUrl(members.resetLink(id));
    log(c.get("me").name, "reset-password", members.byId(id)!.name);
    return c.json({ url });
  });
  admin.put("/members/:id/grants", async (c) => {
    const m = members.byId(c.req.param("id"));
    if (!m) throw new Refused(404, "not-found");
    links.setGrants(m.id, (await body(c)).grants);
    log(c.get("me").name, "assigned", m.name);
    return c.json({ ok: true });
  });
  admin.delete("/members/:id", (c) => {
    const m = members.remove(c.req.param("id"));
    log(c.get("me").name, "removed-member", m.name);
    return c.json({ ok: true });
  });
  admin.get("/rules", (c) => c.json({ rules: policy.views(), tags: policy.tags() }));
  admin.post("/rules", async (c) => {
    const r = policy.add(await body(c));
    log(c.get("me").name, "added-rule", r.name || r.kind);
    return c.json(r);
  });
  admin.patch("/rules/:id", async (c) => {
    const r = policy.setMode(c.req.param("id"), (await body(c)).mode);
    log(c.get("me").name, `rule-${r.mode}`, r.name || r.kind);
    return c.json(r);
  });
  admin.delete("/rules/:id", (c) => {
    const r = policy.remove(c.req.param("id"));
    log(c.get("me").name, "removed-rule", r.name || r.kind);
    return c.json({ ok: true });
  });
  admin.get("/collections", (c) =>
    c.json({
      ready: collections.ready,
      regions: REGIONS,
      presets: PRESETS.map(({ id, title, about, folders }) => ({ id, title, about, emoji: folders.slice(0, 4).map((f) => f.emoji) })),
      locales: collections.locales(),
    }));
  /** What these languages would leave out: services the country lacks, or numbers TMDB gives another name. */
  admin.get("/collections/check", async (c) => {
    const l = parseLocale(c.req.query("locale") ?? "");
    if (!l) throw new Refused(400, "bad-request");
    const made = await collections.compile(PRESETS.map((p) => p.id), l);
    return c.json([...made].flatMap(([id, m]) => (m.leftOut.length ? [{ id, leftOut: m.leftOut }] : [])));
  });
  admin.put("/locales/:link/:profile", async (c) => {
    const t = { linkId: c.req.param("link"), profile: Number(c.req.param("profile")) };
    collections.setLocale(t.linkId, t.profile, await body(c));
    await changes.localeChanged(t);
    return c.json({ ok: true });
  });
  admin.post("/addon/:link/:profile/rotate", (c) => {
    const l = links.must(c.req.param("link"));
    collections.rotate(l.id, Number(c.req.param("profile")));
    log(c.get("me").name, "rotated-addon", l.label);
    return c.json({ ok: true });
  });
  admin.put("/tags/:link/:profile", async (c) => {
    policy.setTags(c.req.param("link"), Number(c.req.param("profile")), (await body(c)).tags);
    return c.json({ ok: true });
  });
  admin.get("/tv", (c) => c.json({ ready: tv.ready, setUp: links.list().flatMap((l) => [1, 2, 3, 4, 5, 6].filter((profile) => tv.isSetUp({ linkId: l.id, profile })).map((profile) => ({ linkId: l.id, profile, kit: tv.kitAt({ linkId: l.id, profile }) }))), kids: policy.tags().filter((x) => x.tag === "kids").map(({ linkId, profile }) => ({ linkId, profile })) }));
  admin.get("/streams", (c) => c.json({ ready: streams.ready, setUp: links.list().flatMap((l) => [1, 2, 3, 4, 5, 6].map((profile) => ({ linkId: l.id, profile })).filter(streams.isSetUp)) }));
  admin.get("/streams/:link/:profile", async (c) => c.json(await changes.streamsView(oneTarget({ linkId: c.req.param("link"), profile: Number(c.req.param("profile")) }))));
  admin.put("/streams/:link/:profile", async (c) => {
    await changes.setStreamsLang(oneTarget({ linkId: c.req.param("link"), profile: Number(c.req.param("profile")) }), (await body(c)).lang);
    return c.json({ ok: true });
  });
  const oneTarget = (raw: unknown): Target => {
    const t = (raw ?? {}) as Partial<Target>;
    if (typeof t.linkId !== "string" || !links.get(t.linkId) || !Number.isInteger(t.profile) || t.profile! < 1 || t.profile! > 6) throw new Refused(400, "bad-request");
    return { linkId: t.linkId, profile: t.profile! };
  };
  admin.post("/history/plan", async (c) => c.json(await history.plan(oneTarget((await body(c)).target))));
  admin.post("/history/apply", async (c) => {
    const b = await body(c);
    const t = oneTarget(b.target);
    const done = await history.apply(t, String(b.token ?? ""));
    log(c.get("me").name, "history", `${links.must(t.linkId).label} · ${done.name}`);
    return c.json(done);
  });
  admin.get("/changes", (c) => c.json(changes.list()));
  admin.post("/avatars/:id/approve", (c) => {
    log(c.get("me").name, "approved-avatar", avatars.approve(c.req.param("id")));
    return c.json({ ok: true });
  });

  admin.get("/events", (c) => c.json(db.all("SELECT id, at, who, action, detail FROM events ORDER BY id DESC LIMIT 200")));

  signedIn.route("/admin", admin);
  app.route("/api", signedIn);
  app.all("/api/*", () => {
    throw new Refused(404, "not-found");
  });

  app.route(ADDON_PATH, createAddon({ collections, policy, meta: services.meta, limiter: createLimiter({ max: 900, windowMs: 5 * 60_000, now }), now }));

  /** Avatars, for the TVs and phones: no sign-in, only an address nobody can guess. */
  app.get("/avatars/:file", (c) => {
    const id = /^([0-9a-f]{32})\.webp$/.exec(c.req.param("file"))?.[1];
    const image = id && avatars.image(id);
    if (!image) return c.text("Not found", 404);
    c.header("Content-Type", "image/webp");
    c.header("Cache-Control", "public, max-age=604800, immutable");
    // The web versions of the Nuvio apps are other sites.
    c.header("Cross-Origin-Resource-Policy", "cross-origin");
    c.header("Access-Control-Allow-Origin", "*");
    return c.body(new Uint8Array(image));
  });

  /** The web app: built files as they are, and its page for the root. */
  app.get("*", async (c) => {
    const path = c.req.path === "/" ? "/index.html" : c.req.path;
    const file = resolve(config.webDir, `.${path}`);
    const type = TYPES[extname(file)];
    if (!type || !file.startsWith(resolve(config.webDir) + sep)) return c.text("Not found", 404);
    try {
      const data = await readFile(file);
      c.header("Content-Type", type);
      // Built file names change with their content; the page that names them must stay fresh.
      c.header("Cache-Control", path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
      return c.body(new Uint8Array(data));
    } catch {
      return c.text("Not found", 404);
    }
  });

  return app;
}
