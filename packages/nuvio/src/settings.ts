import { type NuvioClient, NuvioError } from "./http.ts";

// Nuvio's settings store: one JSON object for each profile and platform name, replaced whole at every write. Secretary
// uses two names of its own, with one writer each, so that neither undoes the other (docs/nuvio-cloud.md).

/** What the family manager chose for the profile's home. The manager writes it, the TV reads it. */
export const MANAGER_SETTINGS = "secretary";
/** What the viewer chose on a TV. The TV writes it. */
export const TV_SETTINGS = "secretary-tv";
/** The channels the family manager chose for the profile (packages/youtube subscriptions.ts). The manager writes it. */
export const YOUTUBE_SETTINGS = "secretary-youtube";
/** What the viewer followed, left and kept for later on their TVs. The TVs write it, the manager only reads it. */
export const TV_YOUTUBE_SETTINGS = "secretary-tv-youtube";
/** What the viewer said on their TVs about those channels: their groups, and which are quiet (packages/youtube media.ts). The TVs write it. */
export const TV_MEDIA_SETTINGS = "secretary-tv-media";

type Obj = Record<string, unknown>;

/** An entry and when it was written, null for none; undefined when the server has no such store. Throws when it cannot
 *  be read. */
export async function pullEntry(c: NuvioClient, profile: number, platform: string): Promise<{ value: Obj | null; updatedAt: string | null } | undefined> {
  let raw: unknown;
  try {
    raw = await c.rpc<unknown>("sync_pull_profile_settings_blob", { p_profile_id: profile, p_platform: platform });
  } catch (e) {
    if (e instanceof NuvioError && (e.status === 404 || e.code === "PGRST202")) return undefined;
    throw e;
  }
  const row = (Array.isArray(raw) ? raw[0] : raw) as { settings_json?: unknown; updated_at?: unknown } | null | undefined;
  const v = row?.settings_json;
  if (v !== undefined && v !== null && (typeof v !== "object" || Array.isArray(v))) throw new Error(`the ${platform} settings are not an object`);
  // There is no call to take one away: an empty one says the same.
  return { value: v && Object.keys(v).length ? (v as Obj) : null, updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null };
}

/** The object alone. */
export const pullSettings = async (c: NuvioClient, profile: number, platform: string): Promise<Obj | null | undefined> => {
  const entry = await pullEntry(c, profile, platform);
  return entry && entry.value;
};

export const pushSettings = (c: NuvioClient, profile: number, platform: string, value: Obj | null) =>
  c.rpc<void>("sync_push_profile_settings_blob", { p_profile_id: profile, p_platform: platform, p_settings_json: value ?? {} });

/**
 * Writes an entry only if nobody wrote it since it was read: `updatedAt` is that reading's. False when somebody did, and
 * nothing is changed then. An older server has no such call: it was read a moment ago, so the plain one is nearly as good.
 */
export async function pushSettingsGuarded(c: NuvioClient, profile: number, platform: string, value: Obj | null, updatedAt: string | null): Promise<boolean> {
  try {
    await c.rpc("sync_push_profile_settings_blob_guarded", { p_profile_id: profile, p_platform: platform, p_settings_json: value ?? {}, p_expected_updated_at: updatedAt });
  } catch (e) {
    if (e instanceof NuvioError && (e.status === 409 || e.code === "PT409")) return false;
    if (!(e instanceof NuvioError) || (e.code !== "PGRST202" && e.status !== 404)) throw e;
    await pushSettings(c, profile, platform, value);
  }
  return true;
}

/** The cards of Secretary's home that can come off it, in row order. */
export const HOME_CARDS = ["continue", "weather", "calendar", "recent", "cinema", "shows", "anime", "youtube", "home", "reminders", "apps"] as const;
export type HomeCard = (typeof HOME_CARDS)[number];
export const isHomeCard = (k: unknown): k is HomeCard => (HOME_CARDS as readonly unknown[]).includes(k);

export interface HomeSettings {
  /** A child's profile. */
  kids: boolean;
  /** Shown or not; a card that is not here is shown. */
  cards: Partial<Record<HomeCard, boolean>>;
  /** Those of `cards` that came with the set of collections, not from someone's choice. */
  auto: HomeCard[];
  /** The language the manager has for the profile; Secretary speaks it unless the viewer picked another on the TV. */
  lang?: "fr" | "en";
}

/** Reads the manager's object leniently: what is not understood is left out. */
export function toHome(raw: Obj | null | undefined): HomeSettings {
  const cards = raw?.cards && typeof raw.cards === "object" ? (raw.cards as Obj) : {};
  const kept = Object.fromEntries(HOME_CARDS.flatMap((k) => (typeof cards[k] === "boolean" ? [[k, cards[k]]] : []))) as HomeSettings["cards"];
  const auto = Array.isArray(raw?.auto) ? raw.auto : [];
  const lang = raw?.lang === "fr" || raw?.lang === "en" ? raw.lang : undefined;
  return { kids: raw?.kids === true, cards: kept, auto: HOME_CARDS.filter((k) => k in kept && auto.includes(k)), ...(lang && { lang }) };
}

/** The manager's object, null when it would say nothing. */
export const fromHome = (h: HomeSettings): Obj | null => (h.kids || h.lang || Object.keys(h.cards).length ? { v: 1, ...h } : null);
