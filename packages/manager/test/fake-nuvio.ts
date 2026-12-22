// A small Nuvio server in memory, for the tests and the demo (scripts/demo.ts): sign-ins, profiles, lists, backups.
// It checks bearers, so a client using another account's session, or a spent one, fails as it would for real.

export interface FakeProfile {
  index: number;
  name: string;
  color?: string;
  avatar_url?: string;
  pin?: boolean;
  sharesAddons?: boolean;
  addons?: { url: string; name?: string; enabled?: boolean }[];
  plugins?: { url: string; name?: string; enabled?: boolean }[];
  collections?: unknown[];
  keys?: Record<string, string>;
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
  const state = { down: false };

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
        profile_index: x.index, name: x.name, avatar_color_hex: x.color ?? "#1E88E5", avatar_url: x.avatar_url ?? null, pin_enabled: x.pin === true, uses_primary_addons: x.sharesAddons === true,
      })));
    }
    if (path === "/rest/v1/addons") return json(rows(p?.addons));
    if (path === "/rest/v1/plugins") return json(rows(p?.plugins).map((r) => ({ ...r, repo_type: "NUVIO_JS" })));
    if (rpc === "sync_pull_collections") return json(p?.collections ? [{ profile_id: p.index, collections_json: p.collections }] : []);
    if (rpc === "sync_pull_provider_credentials") return json(Object.entries(p?.keys ?? {}).map(([provider, api_key]) => ({ provider, credential_json: { api_key } })));
    if (rpc === "get_sync_overview") {
      const by = (k: "library" | "inProgress" | "watched") => Object.fromEntries(account.profiles.map((x) => [x.index, x.counts?.[k] ?? 0]));
      return json({ library_items: by("library"), watch_progress: by("inProgress"), watched_items: by("watched") });
    }
    if (rpc === "sync_export_account_backup") {
      return json({ version: 1, data: { profiles: account.profiles.map((x) => ({ profile_index: x.index, name: x.name })), addons: account.profiles.flatMap((x) => rows(x.addons)), collections: [] } });
    }
    return json({ message: `no route ${path}` }, 404);
  }) as typeof fetch;

  return {
    fetch: f,
    calls,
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
