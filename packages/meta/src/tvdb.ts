import { type createCached, MetaError, TTL } from "./http.ts";

export const TVDB_API = "https://api4.thetvdb.com/v4";
const TOKEN_MS = 20 * 86_400_000;
const PAGES_MAX = 10;

export interface TvdbEpisode {
  seasonNumber: number;
  number: number;
  name?: string | null;
  overview?: string | null;
  image?: string | null;
  aired?: string | null;
}

/** TheTVDB, for how a series is numbered: the streams and the other addons count episodes its way. */
export function createTvdb({ key, pin = "", cached, fetch: f, now }: { key: string; pin?: string; cached: ReturnType<typeof createCached>; fetch: typeof fetch; now: () => number }) {
  let token: { value: Promise<string>; at: number } | null = null;

  async function send(path: string, init: RequestInit): Promise<Response> {
    try {
      return await f(`${TVDB_API}${path}`, init);
    } catch {
      throw new MetaError("TheTVDB", 0);
    }
  }
  function login(): Promise<string> {
    if (token && now() - token.at < TOKEN_MS) return token.value;
    const value = (async () => {
      const res = await send("/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ apikey: key, ...(pin ? { pin } : {}) }) });
      const t = res.ok ? ((await res.json()) as { data?: { token?: string } }).data?.token : undefined;
      if (!t) throw new MetaError("TheTVDB", res.status);
      return t;
    })();
    token = { value, at: now() };
    value.catch(() => (token = null));
    return value;
  }
  async function ask<T>(path: string): Promise<T> {
    for (let again = true; ; again = false) {
      const res = await send(path, { headers: { authorization: `Bearer ${await login()}`, accept: "application/json" } });
      if (res.ok) return (await res.json()) as T;
      if (res.status !== 401 || !again) throw new MetaError("TheTVDB", res.status);
      token = null;
    }
  }
  return {
    /** Every episode in the order it aired, with names in the language where there are some. */
    episodes: (id: number, lang: "eng" | "fra"): Promise<TvdbEpisode[]> =>
      cached(`tvdb:episodes:${id}:${lang}`, TTL.title / 7, async () => {
        const out: TvdbEpisode[] = [];
        for (let page = 0; page < PAGES_MAX; page++) {
          const r = await ask<{ data?: { episodes?: TvdbEpisode[] }; links?: { next?: string | null } }>(`/series/${id}/episodes/default/${lang}?page=${page}`);
          out.push(...(r.data?.episodes ?? []).map(({ seasonNumber, number, name, overview, image, aired }) => ({ seasonNumber, number, name, overview, image, aired })));
          if (!r.links?.next) break;
        }
        return out;
      }),
  };
}
export type Tvdb = ReturnType<typeof createTvdb>;
