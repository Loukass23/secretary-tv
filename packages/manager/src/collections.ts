import { createHash, randomBytes } from "node:crypto";
import type { MetaSource } from "@secretary/meta";
import type { ProfileState, SourceRow } from "@secretary/nuvio";
import { ADDON_NAME, checksOf, compile, type Compiled, type Facts, type Locale, localeId, parseLocale, presetById, PRESETS, putCollections, usesAddon } from "@secretary/presets";
import type { Db } from "./db.ts";
import type { Links } from "./links.ts";
import { Refused } from "./members.ts";
import { ADDON_PATH, type Place, type Tag } from "./rules.ts";
import type { Vault } from "./vault.ts";

export interface ProfileLocale extends Locale {
  linkId: string;
  profile: number;
  /** The addon also gives titles, descriptions and episode names in this language, ahead of the other addons. */
  details: boolean;
}

/** Whose addon a request is for. */
export interface AddonOwner {
  linkId: string;
  profile: number;
}

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export function createCollections({ db, vault, links, meta, publicUrl }: {
  db: Db;
  vault: Vault;
  links: Links;
  /** Null without a TMDB key: collections then cannot be made. */
  meta: MetaSource | null;
  publicUrl: string;
}) {
  const base = `${publicUrl}${ADDON_PATH}/`;
  const isOurs = (r: SourceRow) => r.url.startsWith(base);

  /** What was chosen for the profile, else its group's language. */
  function localeOf(linkId: string, profile: number, tags: ReadonlySet<Tag>): Omit<ProfileLocale, "linkId" | "profile"> {
    const row = db.get<{ locale: string; details: number }>("SELECT locale, details FROM locales WHERE link_id = ? AND profile = ?", linkId, profile);
    const saved = row && parseLocale(row.locale);
    if (saved) return { ...saved, details: row.details === 1 };
    return tags.has("en") && !tags.has("fr") ? { lang: "en", region: "US", details: false } : { lang: "fr", region: "FR", details: false };
  }

  /** The profile's own addon address, made the first time it is needed. Kept sealed: whoever has it can use the addon. */
  function addonUrl(linkId: string, profile: number): string {
    const context = `addon:${linkId}:${profile}`;
    const row = db.get<{ token: Uint8Array }>("SELECT token FROM addon_tokens WHERE link_id = ? AND profile = ?", linkId, profile);
    let token = row && vault.open(row.token, context).toString();
    if (!token) {
      token = randomBytes(24).toString("base64url");
      db.run("INSERT INTO addon_tokens (token_hash, link_id, profile, token) VALUES (?, ?, ?, ?)", hash(token), linkId, profile, vault.seal(token, context));
    }
    return `${base}${token}/manifest.json`;
  }

  async function factsFor(l: Locale, presets: readonly string[]): Promise<Facts> {
    if (!meta) throw new Refused(409, "no-tmdb");
    const chosen = PRESETS.filter((p) => presets.includes(p.id));
    try {
      const checks = checksOf(chosen);
      const [services, names] = await Promise.all([
        chosen.some((p) => p.folders.some((f) => f.service)) ? meta.services(l.region) : new Map<number, string>(),
        Promise.all(checks.map(async (c) => [`${c.kind}:${c.id}`, await meta.nameOf(c.kind, c.id)] as const)),
      ]);
      return { services, names: new Map(names) };
    } catch {
      throw new Refused(502, "tmdb");
    }
  }

  return {
    ready: meta !== null,
    localeOf,
    locales: () =>
      db.all<{ link_id: string; profile: number; locale: string; details: number }>("SELECT * FROM locales").flatMap((r): ProfileLocale[] => {
        const l = parseLocale(r.locale);
        return l ? [{ ...l, linkId: r.link_id, profile: r.profile, details: r.details === 1 }] : [];
      }),
    setLocale(linkId: string, profile: number, raw: { lang?: unknown; region?: unknown; details?: unknown }): void {
      links.must(linkId);
      const l = parseLocale(`${raw.lang}-${raw.region}`);
      if (!l || !Number.isInteger(profile) || profile < 1 || profile > 6) throw new Refused(400, "bad-request");
      db.run(
        "INSERT INTO locales (link_id, profile, locale, details) VALUES (?, ?, ?, ?) ON CONFLICT (link_id, profile) DO UPDATE SET locale = excluded.locale, details = excluded.details",
        linkId, profile, localeId(l), raw.details === true ? 1 : 0,
      );
    },

    /** The chosen presets in a language. Refused as a whole when TMDB does not answer: half a list must not pass for one. */
    async compile(presets: readonly string[], l: Locale): Promise<Map<string, Compiled>> {
      const facts = await factsFor(l, presets);
      return new Map(presets.flatMap((id) => {
        const p = presetById(id);
        const made = p && compile(p, l, facts);
        // A collection with no folder left would only be an empty row.
        return made && (made.collection.folders as unknown[]).length ? [[id, made]] : [];
      }));
    },

    put: (s: ProfileState, made: readonly Compiled[]): ProfileState => ({ ...s, collections: putCollections(s.collections, made.map((m) => m.collection)) }),

    /**
     * Gives the profile its own addon when `needed`, or when it holds another profile's copy (after a copy between
     * profiles). A profile that follows profile 1's addons gets nothing: profile 1 has to have it.
     */
    withAddon(s: ProfileState, at: AddonOwner, needed: boolean, details: boolean): ProfileState {
      if (s.sharing.addons || !(needed || s.addons.some(isOurs))) return s;
      const url = addonUrl(at.linkId, at.profile);
      const old = s.addons.find((r) => r.url === url) ?? s.addons.find(isOurs);
      const row: SourceRow = { url, name: old?.name ?? ADDON_NAME, enabled: needed || old?.enabled !== false };
      const at0 = s.addons.findIndex(isOurs);
      const rest = s.addons.filter((r) => !isOurs(r));
      const place = details ? 0 : at0 < 0 ? rest.length : Math.min(at0, rest.length);
      return { ...s, addons: [...rest.slice(0, place), row, ...rest.slice(place)] };
    },
    usesAddon: (s: ProfileState) => s.collections.some(usesAddon),

    owner(token: string): AddonOwner | null {
      const row = db.get<{ link_id: string; profile: number }>("SELECT link_id, profile FROM addon_tokens WHERE token_hash = ?", hash(token));
      return row ? { linkId: row.link_id, profile: row.profile } : null;
    },
    /** The old address stops working at once; the profile needs its collections applied again to get the new one. */
    rotate: (linkId: string, profile: number): void => void (Number.isInteger(profile) && db.run("DELETE FROM addon_tokens WHERE link_id = ? AND profile = ?", linkId, profile)),

    /** Every language used on the account, the owner's first: other profiles may read theirs through this copy. */
    localesOn(at: AddonOwner, placeOf: (linkId: string, profile: number) => Place): Locale[] {
      const all = [at.profile, 1, 2, 3, 4, 5, 6].map((p) => localeOf(at.linkId, p, placeOf(at.linkId, p).tags));
      const saved = this.locales().filter((l) => l.linkId === at.linkId).map((l) => l.profile);
      const used = all.filter((_, i) => i === 0 || saved.includes(i) || placeOf(at.linkId, i).tags.size > 0);
      return [...new Map(used.map((l) => [localeId(l), { lang: l.lang, region: l.region }])).values()];
    },
  };
}

export type Collections = ReturnType<typeof createCollections>;
