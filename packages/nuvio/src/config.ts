export interface NuvioConfig {
  /** The Supabase-compatible API, without a trailing slash. */
  url: string;
  /** The publishable key every auth/v1 and rest/v1 request carries. */
  key: string;
  /** The page a phone opens from the TV's QR code; nuvio.tv's when absent. */
  loginUrl?: string;
}

/** Nuvio publishes this key at nuvio.tv/docs for public clients; it is not a secret. */
export const NUVIO_CLOUD: NuvioConfig = {
  url: "https://api.nuvio.tv",
  key: "sb_publishable_1Clq8rlTVACkdcZuqr6_AD__xUUC_EN",
};

/** Nuvio Cloud's own sign-in page for TVs. */
export const TV_LOGIN_BASE = "https://nuvio.tv/tv-login";

/** Current Nuvio clients understand six profile slots. */
export const MAX_PROFILES = 6;

/**
 * A build's own values (from its env) over the public defaults. A self-hosted server approves TV logins on its own
 * `/tv-login` page, as the official apps expect: nuvio.tv only knows Nuvio Cloud's codes.
 */
export function nuvioConfig(url?: string, key?: string, loginUrl?: string): NuvioConfig {
  const base = (url || NUVIO_CLOUD.url).replace(/\/+$/, "");
  return { url: base, key: key || NUVIO_CLOUD.key, loginUrl: loginUrl || (base === NUVIO_CLOUD.url ? TV_LOGIN_BASE : `${base}/tv-login`) };
}
