// Signing in to YouTube on the TV: Google's device flow (a code on the TV, typed on the phone), then tokens that renew
// themselves. Two client profiles: the viewer's own Google Cloud client for the official Data API, and YouTube's own TV
// client for the home feed (its id and secret are read from the youtube.com/tv page at run time, never kept in code).

/** Synchronous key-value storage (localStorage on the TV, a Map in tests). */
export interface KV {
  get<T>(key: string): T | null;
  set(key: string, value: unknown): void;
}

/** Which Google client signs in, and where. */
export interface GoogleProfile {
  /** "official": the viewer's own client and the Data API; "tv": YouTube's TV client and the home feed. */
  kind: "official" | "tv";
  clientId: string;
  clientSecret: string;
  scope: string;
  deviceUrl: string;
  tokenUrl: string;
  /** The grant type the token endpoint wants for a device code. */
  grant: string;
}

const GOOGLE_DEVICE = "https://oauth2.googleapis.com/device/code";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

/** The viewer's own "TVs and limited input devices" client, read-only. */
export const officialProfile = (clientId: string, clientSecret: string): GoogleProfile => ({
  kind: "official",
  clientId,
  clientSecret,
  scope: "https://www.googleapis.com/auth/youtube.readonly",
  deviceUrl: GOOGLE_DEVICE,
  tokenUrl: GOOGLE_TOKEN,
  grant: DEVICE_GRANT,
});

/** YouTube's TV client, as the youtube.com/tv page signs in (code at youtube.com/activate). */
export const tvProfile = (clientId: string, clientSecret: string): GoogleProfile => ({
  kind: "tv",
  clientId,
  clientSecret,
  scope: "http://gdata.youtube.com https://www.googleapis.com/auth/youtube",
  deviceUrl: "https://www.youtube.com/o/oauth2/device/code",
  tokenUrl: "https://www.youtube.com/o/oauth2/token",
  grant: "http://oauth.net/grant_type/device/1.0",
});

const TV_PAGE = "https://www.youtube.com/tv";

/** The address of the TV page's main script, from the page. */
export function baseScriptUrl(html: string): string | null {
  const m = /<script[^>]*\bid="base-js"[^>]*\bsrc="([^"]+)"/.exec(html) ?? /<script[^>]*\bsrc="([^"]+)"[^>]*\bid="base-js"/.exec(html);
  if (!m) return null;
  const src = m[1].replace(/&amp;/g, "&");
  return src.startsWith("//") ? `https:${src}` : src.startsWith("/") ? `https://www.youtube.com${src}` : src;
}

/** The TV client's id and secret, from that script. */
export function tvClientFromScript(js: string): { clientId: string; clientSecret: string } | null {
  const m = /clientId:"([^"]+\.apps\.googleusercontent\.com)",[^"]{0,40}?:"([^"]+)"/.exec(js);
  return m ? { clientId: m[1], clientSecret: m[2] } : null;
}

/** Reads the TV client from youtube.com/tv; null when the page or the script has changed shape. */
export async function discoverTvProfile(f: typeof fetch = fetch): Promise<GoogleProfile | null> {
  try {
    const page = await f(TV_PAGE);
    if (!page.ok) return null;
    const src = baseScriptUrl(await page.text());
    if (!src) return null;
    const js = await f(src);
    if (!js.ok) return null;
    const c = tvClientFromScript(await js.text());
    return c ? tvProfile(c.clientId, c.clientSecret) : null;
  } catch {
    return null;
  }
}

export interface Tokens {
  access: string;
  refresh?: string;
  /** Epoch ms when `access` stops working. */
  exp: number;
  /** The profile kind that signed in, so a switch of mode asks for a new sign-in. */
  kind: GoogleProfile["kind"];
  /** The TV client signs its refreshes with the same id and secret: kept so a refresh needs no new discovery. */
  clientId: string;
  clientSecret: string;
}

interface TokenAnswer {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
}

/** What the TV shows while the viewer signs in on their phone. */
export interface DeviceCode {
  userCode: string;
  /** The page to open: google.com/device or youtube.com/activate. */
  url: string;
  deviceCode: string;
  /** Epoch ms when the code stops working. */
  expires: number;
  /** Seconds between checks. */
  interval: number;
}

async function post<T>(f: typeof fetch, url: string, form: Record<string, string>): Promise<{ status: number; body: T }> {
  const res = await f(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  return { status: res.status, body: (body ?? {}) as T };
}

/** A code for the phone. */
export async function startDevice(p: GoogleProfile, f: typeof fetch = fetch, now = Date.now()): Promise<DeviceCode> {
  const r = await post<{ device_code?: string; user_code?: string; verification_url?: string; verification_uri?: string; expires_in?: number; interval?: number; error?: string }>(
    f,
    p.deviceUrl,
    { client_id: p.clientId, scope: p.scope },
  );
  const a = r.body;
  if (!a.device_code || !a.user_code) throw new Error(`Google gave no code (${r.status}${a.error ? ` ${a.error}` : ""})`);
  return {
    userCode: a.user_code,
    url: a.verification_url || a.verification_uri || (p.kind === "tv" ? "https://www.youtube.com/activate" : "https://www.google.com/device"),
    deviceCode: a.device_code,
    expires: now + (a.expires_in ?? 1800) * 1000,
    interval: Math.max(3, a.interval ?? 5),
  };
}

export type DeviceState = { state: "done"; tokens: Tokens } | { state: "wait" | "slower" | "expired" | "denied" };

const toTokens = (a: TokenAnswer, p: GoogleProfile, now: number, refresh?: string): Tokens | null =>
  a.access_token
    ? { access: a.access_token, refresh: a.refresh_token ?? refresh, exp: now + (a.expires_in ?? 3600) * 1000, kind: p.kind, clientId: p.clientId, clientSecret: p.clientSecret }
    : null;

/** One check of the code. */
export async function checkDevice(p: GoogleProfile, code: DeviceCode, f: typeof fetch = fetch, now = Date.now()): Promise<DeviceState> {
  if (now > code.expires) return { state: "expired" };
  // The older grant names the device code `code`, the standard one `device_code`; Google refuses a request with both.
  const which = p.grant === DEVICE_GRANT ? "device_code" : "code";
  const r = await post<TokenAnswer>(f, p.tokenUrl, { client_id: p.clientId, client_secret: p.clientSecret, [which]: code.deviceCode, grant_type: p.grant });
  const t = toTokens(r.body, p, now);
  if (t) return { state: "done", tokens: t };
  switch (r.body.error) {
    case "authorization_pending":
      return { state: "wait" };
    case "slow_down":
      return { state: "slower" };
    case "expired_token":
      return { state: "expired" };
    default:
      // A refusal or a request Google will never take (invalid_request, invalid_grant): stop rather than wait forever.
      // A 5xx or an empty answer is a hiccup: try again.
      return r.status >= 500 || !r.body.error ? { state: "wait" } : { state: "denied" };
  }
}

/** Checks every `interval` seconds until the viewer signs in, the code runs out, Google refuses or `signal` stops it. */
export async function waitForDevice(
  p: GoogleProfile,
  code: DeviceCode,
  {
    signal,
    fetch: f = fetch,
    sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
    now = Date.now,
  }: { signal?: AbortSignal; fetch?: typeof fetch; sleep?: (ms: number) => Promise<unknown>; now?: () => number } = {},
): Promise<Tokens | null> {
  let every = code.interval;
  while (!signal?.aborted) {
    await sleep(every * 1000);
    if (signal?.aborted) return null;
    try {
      const r = await checkDevice(p, code, f, now());
      if (r.state === "done") return r.tokens;
      if (r.state === "expired" || r.state === "denied") return null;
      if (r.state === "slower") every += 5;
    } catch {
      // Try again on the next tick.
    }
  }
  return null;
}

export const TOKENS_KEY = "sectv.youtube.tokens";
/** Renew this long before the access token runs out. */
const EARLY_MS = 60_000;

const isTokens = (t: unknown): t is Tokens =>
  !!t && typeof (t as Tokens).access === "string" && typeof (t as Tokens).exp === "number" && ((t as Tokens).kind === "official" || (t as Tokens).kind === "tv");

/** The stored sign-in, renewed when it is about to run out; one renewal at a time. */
export interface YoutubeAuth {
  /** Which profile is signed in, if any. */
  signedIn(): Tokens["kind"] | null;
  save(t: Tokens | null): void;
  /** An access token to send, or null when signed out (or the refresh was refused, which signs out). */
  token(): Promise<string | null>;
}

export function createAuth({ kv, fetch: f = fetch, now = Date.now }: { kv: KV; fetch?: typeof fetch; now?: () => number }): YoutubeAuth {
  const read = (): Tokens | null => {
    const t = kv.get<Tokens>(TOKENS_KEY);
    return isTokens(t) ? t : null;
  };
  let refreshing: Promise<Tokens | null> | null = null;
  return {
    signedIn: () => read()?.kind ?? null,
    save: (t) => kv.set(TOKENS_KEY, t),
    async token() {
      const t = read();
      if (!t) return null;
      if (t.exp - EARLY_MS > now()) return t.access;
      if (!t.refresh) return t.exp > now() ? t.access : null;
      refreshing ??= (async () => {
        try {
          const p = t.kind === "tv" ? tvProfile(t.clientId, t.clientSecret) : officialProfile(t.clientId, t.clientSecret);
          const r = await post<TokenAnswer>(f, p.tokenUrl, { client_id: t.clientId, client_secret: t.clientSecret, refresh_token: t.refresh!, grant_type: "refresh_token" });
          if (r.status >= 500) return t;
          const next = toTokens(r.body, p, now(), t.refresh);
          // A refused refresh (revoked, or the password changed) signs out.
          kv.set(TOKENS_KEY, next);
          return next;
        } catch {
          return t; // Offline: try the old one.
        } finally {
          refreshing = null;
        }
      })();
      return (await refreshing)?.access ?? null;
    },
  };
}
