// A small Nuvio server in memory, for the tests and the demo (scripts/demo.ts): sign-ins, profiles, lists, backups.
// It checks bearers, so a client using another account's session, or a spent one, fails as it would for real.

export interface FakeProfile {
  index: number;
  name: string;
  color?: string;
  avatar_url?: string | null;
  avatar_id?: string | null;
  pin?: boolean;
  sharesAddons?: boolean;
  sharesPlugins?: boolean;
  addons?: { url: string; name?: string | null; enabled?: boolean }[];
  plugins?: { url: string; name?: string | null; enabled?: boolean; repo_type?: string | null }[];
  collections?: unknown[];
  keys?: Record<string, string>;
  watched?: Record<string, unknown>[];
  progress?: Record<string, unknown>[];
  /** The settings store, by platform name. */
  settings?: Record<string, unknown>;
  /** When each was written, once it was. */
  settingsAt?: Record<string, string>;
  counts?: { library: number; inProgress: number; watched: number };
}
export interface FakeAccount {
  id: string;
  profiles: FakeProfile[];
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const json = (v: unknown, status = 200) => new Response(v === undefined ? null : JSON.stringify(v), { status });

export function fakeNuvio(url: string, accounts: FakeAccount[], now: () => number = Date.now) {
  let n = 0;
  /** Live access tokens and refresh tokens, to the account they speak for. */
  const access = new Map<string, string>();
  const refresh = new Map<string, string>();
  const logins = new Map<string, string | null>();
  const calls: { path: string; bearer: string }[] = [];
  /** `fail`: calls whose path has this in it are refused. `onWrite`: runs after a write, as another device might act. */
  const state: { down: boolean; fail: string; lying: boolean; noSettings: boolean; noGuard: boolean; onWrite: () => void } = { down: false, fail: "", lying: false, noSettings: false, noGuard: false, onWrite: () => {} };
  const writes: { rpc: string; body: Record<string, unknown> }[] = [];

  const session = (user: string) => {
    const a = `${b64({ alg: "none" })}.${b64({ sub: user, n: ++n })}.sig`;
    const r = `refresh-${n}`;
    access.set(a, user);
    refresh.set(r, user);
    return { access_token: a, refresh_token: r, expires_in: 3600, user: { id: user } };
  };

  const f = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(input));
    const path = u.pathname;
    const bearer = (init.headers as Record<string, string>)?.authorization?.replace("Bearer ", "") ?? "";
    const body = init.body ? JSON.parse(String(init.body)) : {};
    calls.push({ path, bearer });
    if (state.down) throw new TypeError("fetch failed");
    if (state.fail && path.includes(state.fail)) return json({ message: "refused" }, 500);
    if (u.origin !== new URL(url).origin) return json({ message: "elsewhere" }, 404);

    if (path === "/auth/v1/signup") return json(session("anon"));
    if (path === "/auth/v1/token") {
      const user = refresh.get(body.refresh_token);
      if (!user) return json({ error_code: "refresh_token_not_found" }, 400);
      refresh.delete(body.refresh_token);
      return json(session(user));
    }
    if (path === "/auth/v1/logout") {
      if (u.searchParams.get("scope") !== "local") for (const [t, who] of access) if (who === access.get(bearer)) access.delete(t);
      access.delete(bearer);
      return json(undefined, 204);
    }
    const user = access.get(bearer);
    const rpc = path.replace("/rest/v1/rpc/", "");
    if (rpc === "get_avatar_catalog") return json([]);
    if (!user) return json({ message: "JWT expired" }, 401);
    if (rpc === "start_tv_login_session") {
      const code = `CODE${++n}`;
      logins.set(code, null);
      return json([{ code, web_url: `${body.p_redirect_base_url}?code=${code}`, poll_interval_seconds: 2, expires_at: new Date(now() + 600_000).toISOString() }]);
    }
    if (rpc === "poll_tv_login_session") return json([{ status: logins.get(body.p_code) ? "approved" : "pending", poll_interval_seconds: 2 }]);
    if (path === "/functions/v1/tv-logins-exchange") return json(session(logins.get(body.code)!));

    const account = accounts.find((a) => a.id === user);
    if (!account) return json({ message: "Unauthorized" }, 403);
    const wanted = body.p_profile_id ?? Number(u.searchParams.get("profile_id")?.replace("eq.", ""));
    const p = account.profiles.find((x) => x.index === wanted);
    const rows = (list: FakeProfile["addons"]) => (list ?? []).map((r, i) => ({ name: "", enabled: true, ...r, sort_order: i }));
    if (rpc === "sync_pull_profiles") {
      return json(account.profiles.map((x) => ({
        profile_index: x.index, name: x.name, avatar_color_hex: x.color ?? "#1E88E5", avatar_url: x.avatar_url ?? null, avatar_id: x.avatar_id ?? null, pin_enabled: x.pin === true,
        uses_primary_addons: x.sharesAddons === true, uses_primary_plugins: x.sharesPlugins === true,
      })));
    }
    // `lying`: a hiccup that answers with an empty list.
    if (path === "/rest/v1/addons") return json(state.lying ? [] : rows(p?.addons));
    if (path === "/rest/v1/plugins") return json(rows(p?.plugins).map((r) => ({ repo_type: "NUVIO_JS", ...r })));
    if (rpc === "sync_pull_watched_items") return json([...(p?.watched ?? [])].sort((a, b) => Number(b.watched_at) - Number(a.watched_at)).slice((body.p_page - 1) * body.p_page_size, body.p_page * body.p_page_size));
    if (rpc === "sync_pull_watch_progress") return json(p?.progress ?? []);
    if (state.noSettings && rpc.includes("profile_settings_blob")) return json({ code: "PGRST202", message: "Could not find the function" }, 404);
    const written = (x: FakeProfile | undefined) => (x?.settings?.[body.p_platform] === undefined ? null : (x.settingsAt?.[body.p_platform] ?? "2026-01-01T00:00:00+00:00"));
    if (rpc === "sync_pull_profile_settings_blob") return json(p?.settings?.[body.p_platform] === undefined ? [] : [{ profile_id: p.index, settings_json: p.settings[body.p_platform], updated_at: written(p) }]);
    if (rpc === "sync_push_profile_settings_blob_guarded") {
      if (state.noGuard) return json({ code: "PGRST202", message: "Could not find the function" }, 404);
      if (p && written(p) !== body.p_expected_updated_at) return json({ code: "PT409", message: "Settings changed on another device. Reload and try again." }, 409);
    }
    if (rpc === "sync_pull_collections") return json(p?.collections ? [{ profile_id: p.index, collections_json: p.collections }] : []);
    if (rpc === "sync_pull_provider_credentials") return json(Object.entries(p?.keys ?? {}).map(([provider, api_key]) => ({ provider, credential_json: { [provider === "animeskip" ? "client_id" : "api_key"]: api_key } })));
    if (rpc.startsWith("sync_push_") || rpc.startsWith("sync_delete_") || rpc === "sync_patch_profile") {
      if (!p) return json({ message: "Profile not found" }, 400);
      writes.push({ rpc, body });
      const list = (sent: NonNullable<FakeProfile["plugins"]>) => {
        // As the real one: the same address twice in a list fails the whole call.
        if (new Set(sent.map((r) => r.url)).size !== sent.length) throw new RangeError();
        return [...sent].map(({ url, name, enabled, repo_type }) => ({ url, name, enabled, ...(repo_type !== undefined && { repo_type }) }));
      };
      try {
        if (rpc === "sync_push_addons") p.addons = list(body.p_addons);
        if (rpc === "sync_push_plugins") p.plugins = list(body.p_plugins);
      } catch {
        return json({ message: "ON CONFLICT DO UPDATE command cannot affect row a second time" }, 500);
      }
      if (rpc === "sync_push_watched_items") {
        const key = (r: Record<string, unknown>) => `${r.content_id}|${r.season ?? ""}|${r.episode ?? ""}`;
        p.watched = [...new Map([...(p.watched ?? []), ...(body.p_items as Record<string, unknown>[])].map((r) => [key(r), r])).values()];
      }
      // jsonb gives keys back in its own order.
      const shuffle = (v: unknown): unknown => (Array.isArray(v) ? v.map(shuffle) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, shuffle(x)])) : v);
      if (rpc.startsWith("sync_push_profile_settings_blob")) {
        p.settings = { ...p.settings, [body.p_platform]: shuffle(body.p_settings_json) };
        p.settingsAt = { ...p.settingsAt, [body.p_platform]: `write-${writes.length}` };
      }
      if (rpc === "sync_push_collections") p.collections = shuffle(body.p_collections_json) as unknown[];
      if (rpc === "sync_push_provider_credentials") for (const k of body.p_credentials) p.keys = { ...p.keys, [k.provider]: String(Object.values(k.credential_json)[0]) };
      if (rpc === "sync_delete_provider_credentials") delete p.keys?.[body.p_provider];
      if (rpc === "sync_patch_profile") {
        if (body.p_name !== undefined) p.name = body.p_name;
        if (body.p_avatar_color_hex !== undefined) p.color = body.p_avatar_color_hex;
        if (body.p_avatar_id_provided) [p.avatar_id, p.avatar_url] = [body.p_avatar_id, null];
        if (body.p_avatar_url_provided) [p.avatar_url, p.avatar_id] = [body.p_avatar_url, null];
        if (body.p_uses_primary_addons !== undefined) p.sharesAddons = body.p_uses_primary_addons;
        if (body.p_uses_primary_plugins !== undefined) p.sharesPlugins = body.p_uses_primary_plugins;
      }
      state.onWrite();
      return json(undefined, 204);
    }
    if (rpc === "get_sync_overview") {
      const by = (k: "library" | "inProgress" | "watched") => Object.fromEntries(account.profiles.map((x) => [x.index, x.counts?.[k] ?? 0]));
      const count = (k: "addons" | "plugins") => Object.fromEntries(account.profiles.flatMap((x) => (x[k]?.length ? [[x.index, x[k].length]] : [])));
      return json({ addons: count("addons"), plugins: count("plugins"), library_items: by("library"), watch_progress: by("inProgress"), watched_items: by("watched") });
    }
    if (rpc === "sync_export_account_backup") {
      return json({ version: 1, data: { profiles: account.profiles.map((x) => ({ profile_index: x.index, name: x.name })), addons: account.profiles.flatMap((x) => rows(x.addons)), collections: [] } });
    }
    return json({ message: `no route ${path}` }, 404);
  }) as typeof fetch;

  return {
    fetch: f,
    calls,
    writes,
    state,
    /** The owner approves a sign-in on their phone. */
    approve: (loginUrl: string, account: string) => void logins.set(new URL(loginUrl).searchParams.get("code")!, account),
    /** Ends every session of an account, as a password change does. */
    revoke(account: string) {
      for (const m of [access, refresh]) for (const [t, who] of m) if (who === account) m.delete(t);
    },
    live: (account: string) => [...access.values()].filter((x) => x === account).length,
  };
}
