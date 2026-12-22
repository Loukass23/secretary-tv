import { randomUUID } from "node:crypto";
import { presetById } from "@secretary/presets";
import type { Db } from "./db.ts";
import type { Links } from "./links.ts";
import { Refused } from "./members.ts";
import { hostOf, type Mode, type Place, PROVIDERS, type Rule, type RuleBody, type Scope, sourceName, type Tag, TAGS } from "./rules.ts";
import type { Vault } from "./vault.ts";

/** A rule as the web app sees it: an addon by name and server, a key by its service only. */
export interface RuleView {
  id: string;
  scope: Scope;
  mode: Mode;
  kind: RuleBody["kind"];
  name: string;
  host?: string;
  want?: "required" | "blocked";
  top?: boolean;
  addons?: boolean;
  plugins?: boolean;
}

const MODES: readonly Mode[] = ["enforce", "suggest", "off"];
const bad = (code = "bad-request"): never => {
  throw new Refused(400, code);
};
const cleanMode = (raw: unknown): Mode => (MODES.includes(raw as Mode) ? (raw as Mode) : bad());

export function cleanUrl(raw: unknown): string {
  const url = typeof raw === "string" ? raw.trim().replace(/^stremio:\/\//i, "https://") : "";
  try {
    const u = new URL(url);
    if (url.length <= 4000 && (u.protocol === "https:" || u.protocol === "http:") && u.hostname) return url;
  } catch {
    // Not an address.
  }
  return bad("bad-url");
}

function cleanBody(raw: Record<string, unknown>): RuleBody {
  if (raw.kind === "addon" || raw.kind === "plugin") {
    const url = cleanUrl(raw.url);
    const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
    const want = raw.want === "blocked" ? "blocked" : "required";
    return { kind: raw.kind, url, name: name || hostOf(url), want, top: want === "required" && raw.top === true };
  }
  if (raw.kind === "key") {
    const value = typeof raw.value === "string" ? raw.value.trim() : "";
    if (typeof raw.provider !== "string" || !Object.hasOwn(PROVIDERS, raw.provider)) bad();
    if (!value || value.length > 8192) bad("bad-key");
    return { kind: "key", provider: raw.provider as string, value };
  }
  if (raw.kind === "collection") {
    if (typeof raw.preset !== "string" || !presetById(raw.preset)) bad();
    return { kind: "collection", preset: raw.preset as string, want: raw.want === "blocked" ? "blocked" : "required" };
  }
  if (raw.kind === "sharing") return { kind: "sharing", addons: raw.addons === true, plugins: raw.plugins === true };
  return bad();
}

export function createPolicy({ db, vault, links, now = Date.now }: { db: Db; vault: Vault; links: Links; now?: () => number }) {
  function cleanScope(raw: unknown): Scope {
    const s = raw as { type?: unknown; tag?: unknown; linkId?: unknown; profile?: unknown } | null;
    if (s?.type === "family") return { type: "family" };
    if (s?.type === "group" && TAGS.includes(s.tag as Tag)) return { type: "group", tag: s.tag as Tag };
    if (s?.type === "profile" && typeof s.linkId === "string" && links.get(s.linkId) && Number.isInteger(s.profile) && Number(s.profile) >= 1 && Number(s.profile) <= 6) {
      return { type: "profile", linkId: s.linkId, profile: Number(s.profile) };
    }
    return bad();
  }

  const list = (): Rule[] =>
    db
      .all<{ id: string; link_id: string | null; profile: number | null; tag: Tag | null; mode: Mode; body: Uint8Array; created_at: number }>("SELECT * FROM rules ORDER BY created_at, id")
      .map((r) => ({
        id: r.id,
        mode: r.mode,
        createdAt: r.created_at,
        scope: r.link_id ? { type: "profile", linkId: r.link_id, profile: r.profile! } : r.tag ? { type: "group", tag: r.tag } : { type: "family" },
        body: JSON.parse(vault.open(r.body, `rule:${r.id}`).toString()) as RuleBody,
      }));

  const view = ({ id, scope, mode, body: b }: Rule): RuleView => ({
    id, scope, mode, kind: b.kind,
    ...(b.kind === "key" ? { name: b.provider } : b.kind === "sharing" ? { name: "", addons: b.addons, plugins: b.plugins } : b.kind === "collection" ? { name: b.preset, want: b.want } : { name: sourceName(b), host: hostOf(b.url), want: b.want, top: b.top }),
  });

  return {
    list,
    views: () => list().map(view),
    add(raw: Record<string, unknown>): RuleView {
      const rule: Rule = { id: randomUUID(), scope: cleanScope(raw.scope), mode: cleanMode(raw.mode ?? "suggest"), body: cleanBody(raw), createdAt: now() };
      const s = rule.scope;
      db.run(
        "INSERT INTO rules (id, link_id, profile, tag, mode, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        rule.id, s.type === "profile" ? s.linkId : null, s.type === "profile" ? s.profile : null, s.type === "group" ? s.tag : null, rule.mode,
        vault.seal(JSON.stringify(rule.body), `rule:${rule.id}`), rule.createdAt,
      );
      return view(rule);
    },
    setMode(id: string, raw: unknown): RuleView {
      const mode = cleanMode(raw);
      if (!db.run("UPDATE rules SET mode = ? WHERE id = ?", mode, id)) throw new Refused(404, "not-found");
      return view(list().find((r) => r.id === id)!);
    },
    remove(id: string): RuleView {
      const rule = list().find((r) => r.id === id);
      if (!rule) throw new Refused(404, "not-found");
      db.run("DELETE FROM rules WHERE id = ?", id);
      return view(rule);
    },

    tags: () => db.all<{ linkId: string; profile: number; tag: Tag }>("SELECT link_id linkId, profile, tag FROM tags"),
    setTags(linkId: string, profile: number, raw: unknown): void {
      const scope = cleanScope({ type: "profile", linkId, profile }) as Extract<Scope, { type: "profile" }>;
      if (!Array.isArray(raw) || raw.some((t) => !TAGS.includes(t as Tag))) bad();
      db.tx(() => {
        db.run("DELETE FROM tags WHERE link_id = ? AND profile = ?", scope.linkId, scope.profile);
        for (const t of new Set(raw as Tag[])) db.run("INSERT INTO tags (link_id, profile, tag) VALUES (?, ?, ?)", scope.linkId, scope.profile, t);
      });
    },
    place: (linkId: string, profile: number): Place => ({
      linkId, profile, tags: new Set(db.all<{ tag: Tag }>("SELECT tag FROM tags WHERE link_id = ? AND profile = ?", linkId, profile).map((t) => t.tag)),
    }),
  };
}

export type Policy = ReturnType<typeof createPolicy>;
