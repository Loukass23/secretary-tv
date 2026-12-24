import { type NuvioClient, NuvioError } from "./http.ts";
import { pullEntry, pushSettings } from "./settings.ts";

// The settings of the Nuvio apps themselves: their TV and phone apps keep one entry each in the settings store
// (docs/nuvio-cloud.md, "The Nuvio apps' settings"). Only the settings below are ever read out of an entry or changed in
// it. The rest goes back as it came: a phone resets whatever is missing from what it receives, and an entry can hold
// private things of another client.

type Obj = Record<string, unknown>;
export type NuvioApp = "tv" | "mobile";
export const NUVIO_APPS: readonly NuvioApp[] = ["tv", "mobile"];

/** Where an app keeps a setting: its section and its key. */
type Place = readonly [section: string, key: string];
interface Setting {
  type: "string" | "boolean";
  tv?: Place;
  mobile?: Place;
  /** The switch of nuvio-native-legacy that says the same, and the value it is on for. */
  native?: readonly [key: string, on: string | boolean];
}
const both = (type: Setting["type"], section: string, key: string, native?: Setting["native"]): Setting => ({ type, tv: [section, key], mobile: [section, key], native });

export const APP_SETTINGS = {
  audio: both("string", "player_settings", "preferred_audio_language"),
  audio2: both("string", "player_settings", "secondary_preferred_audio_language"),
  subtitles: { type: "string", tv: ["player_settings", "subtitle_preferred_language"], mobile: ["player_settings", "preferred_subtitle_language"] },
  subtitles2: { type: "string", tv: ["player_settings", "subtitle_secondary_language"], mobile: ["player_settings", "secondary_preferred_subtitle_language"] },
  forced: both("boolean", "player_settings", "subtitle_use_forced_subtitles", ["c_legendaForcadaLocal", true]),
  source: both("string", "player_settings", "stream_auto_play_mode", ["c_escolherFonteManual", "MANUAL"]),
  fallback: both("boolean", "player_settings", "stream_auto_play_fallback_on_failure"),
  next: both("boolean", "player_settings", "stream_auto_play_next_episode_enabled", ["c_proximoAutoLocal", true]),
  skip: both("boolean", "player_settings", "skip_intro_enabled"),
  suggestions: { type: "boolean", tv: ["player_settings", "post_play_recommendations_enabled"] },
  tmdb: both("boolean", "tmdb_settings", "tmdb_enabled"),
  titles: both("string", "tmdb_settings", "tmdb_language"),
  texts: both("boolean", "tmdb_settings", "tmdb_use_basic_info"),
  artwork: both("boolean", "tmdb_settings", "tmdb_use_artwork"),
  similar: both("boolean", "tmdb_settings", "tmdb_use_more_like_this"),
  cast: both("boolean", "tmdb_settings", "tmdb_use_credits"),
  studios: both("boolean", "tmdb_settings", "tmdb_use_productions"),
  networks: both("boolean", "tmdb_settings", "tmdb_use_networks"),
  sagas: both("boolean", "tmdb_settings", "tmdb_use_collections"),
  comments: { type: "boolean", tv: ["trakt_settings", "show_meta_comments"], mobile: ["trakt_comments_settings", "comments_enabled"], native: ["c_pausaComentariosLocal", true] },
  social: { type: "boolean", native: ["c_socialLocal", true] },
  polls: { type: "boolean", native: ["c_enquetesLocal", true] },
  p2p: { type: "boolean", native: ["c_p2pLocal", true] },
} as const satisfies Record<string, Setting>;
export type AppSetting = keyof typeof APP_SETTINGS;
export const APP_SETTING_NAMES = Object.keys(APP_SETTINGS) as AppSetting[];
export type AppValue = string | boolean;
export type AppChoices = Partial<Record<AppSetting, AppValue>>;

/** What an entry holds of these settings, by path in it and exactly as stored. A setting it lacks is not there. */
export type AppValues = Record<string, unknown>;
export type AppsState = Record<NuvioApp, AppValues>;

const settingOf = (name: AppSetting): Setting => APP_SETTINGS[name];
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);
/** A path as one string. A TV's id is not ours, so it may hold anything. */
const join = (path: readonly string[]) => path.map(encodeURIComponent).join("/");
const split = (path: string) => path.split("/").map(decodeURIComponent);

function at(root: unknown, path: readonly string[]): unknown {
  let v = root;
  for (const k of path) {
    if (!isObj(v) || !Object.hasOwn(v, k)) return undefined;
    v = v[k];
  }
  return v;
}

/** Where nuvio-native-legacy keeps its switches: shared ones, and a copy for each TV, which that TV takes back. */
function nativePlaces(entry: Obj): string[][] {
  const tvs = isObj(entry.c_devices_v1) ? Object.keys(entry.c_devices_v1) : [];
  return [["c_settings_v1", "values"], ...tvs.map((id) => ["c_devices_v1", id, "values"])];
}

/** These settings, out of an entry. */
export function valuesOf(app: NuvioApp, entry: Obj | null): AppValues {
  const out: AppValues = {};
  const take = (path: readonly string[]) => {
    const v = at(entry, path);
    if (v !== undefined) out[join(path)] = v;
  };
  for (const name of APP_SETTING_NAMES) {
    const s = settingOf(name);
    const place = s[app];
    if (place) take(["features", ...place]);
    if (app === "tv" && entry && s.native) for (const p of nativePlaces(entry)) take([...p, s.native[0]]);
  }
  return out;
}

const nativeKey = (path: string) => /^c_(?:settings|devices)_v1\/(?:.*\/)?values\/([^/]+)$/.exec(path)?.[1];

/** The values with these choices made. A switch of nuvio-native-legacy is changed where it is, never added: what it
 *  means to a TV that has not written it yet is for that TV to say. */
export function withChoices(app: NuvioApp, now: AppValues, choices: AppChoices): AppValues {
  const next = { ...now };
  for (const [name, value] of Object.entries(choices) as [AppSetting, AppValue][]) {
    const s = settingOf(name);
    const place = s[app];
    if (place) next[join(["features", ...place])] = { type: s.type, value };
    // 0 is the first choice of its lists, "on".
    if (s.native) for (const path of Object.keys(now)) if (nativeKey(path) === s.native[0]) next[path] = value === s.native[1] ? 0 : 1;
  }
  return next;
}

/** One place a setting is kept in: the app's own, or nuvio-native-legacy's. */
export type AppPlace = NuvioApp | "native";
/** What the settings are, to show: null where nothing was ever chosen, so the app does as it does by itself. */
export function readable(apps: AppsState): Record<AppSetting, { place: AppPlace; path: string; value: AppValue | null }[]> {
  const plain = (v: unknown): AppValue | null => {
    const x = isObj(v) ? v.value : v;
    return typeof x === "string" || typeof x === "boolean" ? x : null;
  };
  return Object.fromEntries(APP_SETTING_NAMES.map((name) => {
    const s = settingOf(name);
    const own = NUVIO_APPS.flatMap((app) => {
      const place = s[app];
      const path = place && join(["features", ...place]);
      return path ? [{ place: app as AppPlace, path: `${app}:${path}`, value: plain(apps[app][path]) }] : [];
    });
    const native = s.native
      ? Object.entries(apps.tv).filter(([path]) => nativeKey(path) === s.native![0]).map(([path, v]) => ({ place: "native" as const, path: `tv:${path}`, value: s.type === "boolean" ? v === 0 : v === 0 ? "MANUAL" : "FIRST_STREAM" }))
      : [];
    return [name, [...own, ...native]];
  })) as Record<AppSetting, { place: AppPlace; path: string; value: AppValue | null }[]>;
}

/** The database gives an object's keys back in its own order. */
const same = (a: unknown, b: unknown) =>
  isObj(a) && isObj(b) ? a.type === b.type && JSON.stringify(a.value) === JSON.stringify(b.value) : JSON.stringify(a) === JSON.stringify(b);
const changedPaths = (a: AppValues, b: AppValues) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]));

/** `now` with what went from `before` to `after` put back, and nothing else: a later choice on a device stays. */
export function putBack(now: AppsState, before: AppsState, after: AppsState): AppsState {
  const one = (app: NuvioApp): AppValues => {
    const next = { ...now[app] };
    for (const path of changedPaths(before[app], after[app])) {
      if (path in before[app]) next[path] = before[app][path];
      else delete next[path];
    }
    return next;
  };
  return { tv: one("tv"), mobile: one("mobile") };
}

/** Undefined when the server has no settings store. */
export async function pullApps(c: NuvioClient, profile: number): Promise<AppsState | undefined> {
  const [tv, mobile] = await Promise.all(NUVIO_APPS.map((app) => pullEntry(c, profile, app)));
  return tv === undefined || mobile === undefined ? undefined : { tv: valuesOf("tv", tv.value), mobile: valuesOf("mobile", mobile.value) };
}

/** What each app writes as the version of its entry. */
const VERSION: Record<NuvioApp, number> = { tv: 1, mobile: 4 };

/** Writes what differs between the two into the entries as they are now. Throws when a device got there first. */
export async function pushApps(c: NuvioClient, profile: number, from: AppsState, to: AppsState): Promise<void> {
  for (const app of NUVIO_APPS) {
    const paths = changedPaths(from[app], to[app]);
    if (!paths.length) continue;
    const entry = await pullEntry(c, profile, app);
    if (!entry) throw new Error("no settings store");
    const now = valuesOf(app, entry.value);
    if (paths.some((k) => !same(now[k], from[app][k]))) throw new Error("the settings changed meanwhile");
    const next = structuredClone(entry.value ?? { version: VERSION[app], features: {} }) as Obj;
    for (const path of paths) {
      const keys = split(path);
      const last = keys.pop()!;
      let o = next;
      for (const k of keys) {
        if (!isObj(o[k])) o[k] = {};
        o = o[k] as Obj;
      }
      if (path in to[app]) o[last] = to[app][path];
      else delete o[last];
    }
    try {
      await c.rpc("sync_push_profile_settings_blob_guarded", { p_profile_id: profile, p_platform: app, p_settings_json: next, p_expected_updated_at: entry.updatedAt });
    } catch (e) {
      // An older server has no such call: it was read a moment ago, so the plain one is nearly as good.
      if (!(e instanceof NuvioError) || (e.code !== "PGRST202" && e.status !== 404)) throw e;
      await pushSettings(c, profile, app, next);
    }
  }
}
