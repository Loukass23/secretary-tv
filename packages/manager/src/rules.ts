import { APP_SETTING_NAMES, type AppPlace, canonical, HOME_CARDS, type ProfileState, readable, type Section, SECTIONS, type SourceRow, toHome } from "@secretary/nuvio";
import { cleanSubscriptions } from "@secretary/youtube";
import { collectionIdOf } from "@secretary/presets";

// What the family agreed on, worked out for one profile. Pure: nothing here reads or writes Nuvio.

export type Tag = "adults" | "kids" | "fr" | "en";
export const TAGS: readonly Tag[] = ["adults", "kids", "fr", "en"];
/** `off` on a profile or group exempts it from a wider rule about the same thing. */
export type Mode = "enforce" | "suggest" | "off";

export type RuleBody =
  | { kind: "addon" | "plugin"; url: string; name: string; want: "required" | "blocked"; top: boolean }
  | { kind: "key"; provider: string; value: string }
  | { kind: "sharing"; addons: boolean; plugins: boolean }
  /** One of the manager's collections, in the profile's own language. */
  | { kind: "collection"; preset: string; want: "required" | "blocked" };

export type Scope = { type: "family" } | { type: "group"; tag: Tag } | { type: "profile"; linkId: string; profile: number };

export interface Rule {
  id: string;
  scope: Scope;
  mode: Mode;
  body: RuleBody;
  createdAt: number;
}

export interface Place {
  linkId: string;
  profile: number;
  tags: ReadonlySet<Tag>;
}

/** Services whose key Nuvio syncs, and the field it keeps it in. */
export const PROVIDERS: Record<string, string> = {
  mdblist: "api_key", tmdb: "api_key", introdb: "api_key", animeskip: "client_id",
  "debrid:torbox": "api_key", "debrid:premiumize": "api_key", "debrid:realdebrid": "api_key",
};

/** Where the manager serves its own addon: a path no other addon has. */
export const ADDON_PATH = "/secretary-addon";

/** One address for the ways it is written: scheme, a trailing `/manifest.json` or slash, the host's case. */
export function sourceKey(raw: string): string {
  const url = raw.trim().replace(/^stremio:\/\//i, "https://");
  try {
    const u = new URL(url.includes("://") ? url : `https://${url}`);
    const path = u.pathname.replace(/\/manifest\.json$/i, "").replace(/\/+$/, "");
    // The manager's own addon has an address per profile, and is still one addon.
    return `${u.host.toLowerCase()}${path.replace(/^\/secretary-addon\/[\w-]{32}$/, `${ADDON_PATH}/*`)}${u.search}`;
  } catch {
    return url;
  }
}

const subject = (b: RuleBody) => (b.kind === "key" ? `key:${b.provider}` : b.kind === "sharing" ? "sharing" : b.kind === "collection" ? `collection:${b.preset}` : `${b.kind}:${sourceKey(b.url)}`);
const width = (s: Scope) => (s.type === "profile" ? 0 : s.type === "group" ? 1 : 2);
/** Between two rules of the same width: one that acts before one that is off, a block before a requirement. */
const weight = (r: Rule) => (r.mode === "off" ? 2 : "want" in r.body && r.body.want === "blocked" ? 0 : 1);

const covers = (s: Scope, at: Place) =>
  s.type === "family" || (s.type === "group" ? at.tags.has(s.tag) : s.linkId === at.linkId && s.profile === at.profile);

/** The rules that count for a profile: for each thing they speak about, the narrowest one. */
export function rulesFor(rules: readonly Rule[], at: Place): Rule[] {
  const won = new Map<string, Rule>();
  const order = rules.filter((r) => covers(r.scope, at)).sort((a, b) => width(a.scope) - width(b.scope) || weight(a) - weight(b) || a.createdAt - b.createdAt);
  for (const r of order) if (!won.has(subject(r.body))) won.set(subject(r.body), r);
  return [...won.values()].filter((r) => r.mode !== "off").sort((a, b) => a.createdAt - b.createdAt);
}

type SourceRule = Extract<RuleBody, { url: string }>;

function applySources(rows: readonly SourceRow[], bodies: readonly SourceRule[], plugin: boolean): SourceRow[] {
  const blocked = new Set(bodies.filter((b) => b.want === "blocked").map((b) => sourceKey(b.url)));
  const out = rows.filter((r) => !blocked.has(sourceKey(r.url)));
  const top: SourceRow[] = [];
  for (const b of bodies) {
    if (b.want !== "required") continue;
    const at = out.findIndex((r) => sourceKey(r.url) === sourceKey(b.url));
    const row: SourceRow = at < 0 ? { url: b.url, name: b.name, enabled: true, ...(plugin ? { repo_type: "NUVIO_JS" } : {}) } : { ...out[at], enabled: true };
    if (b.top) {
      if (at >= 0) out.splice(at, 1);
      top.push(row);
    } else if (at < 0) out.push(row);
    else out[at] = row;
  }
  return [...top, ...out];
}

/** The presets these rules want on the profile. */
export const presetsWanted = (rules: readonly Rule[]) => rules.flatMap(({ body: b }) => (b.kind === "collection" && b.want === "required" ? [b.preset] : []));

/** The profile as these rules want it. Everything they do not speak about stays as it is. Collections to add are made
 *  elsewhere (`collections.ts`), as they depend on the language. */
export function applyRules(state: ProfileState, rules: readonly Rule[], profile: number): ProfileState {
  const next: ProfileState = { ...state, keys: { ...state.keys } };
  for (const { body: b } of rules) {
    // Profile 1 is the one the others share.
    if (b.kind === "sharing" && profile !== 1) next.sharing = { addons: b.addons, plugins: b.plugins };
    if (b.kind === "key") next.keys[b.provider] = { [PROVIDERS[b.provider]]: b.value };
  }
  const unwanted = new Set(rules.flatMap(({ body: b }) => (b.kind === "collection" && b.want === "blocked" ? [collectionIdOf(b.preset)] : [])));
  if (unwanted.size) next.collections = state.collections.filter((c) => !unwanted.has((c as { id?: string } | null)?.id ?? ""));
  const about = (kind: "addon" | "plugin") => rules.map((r) => r.body).filter((b): b is SourceRule => b.kind === kind);
  // A profile that shares follows profile 1's list; its own is unused, so it is left alone.
  if (!next.sharing.addons) next.addons = applySources(state.addons, about("addon"), false);
  if (!next.sharing.plugins) next.plugins = applySources(state.plugins, about("plugin"), true);
  return next;
}

export type CopySection = "addons" | "plugins" | "collections" | "keys";
export const COPY_SECTIONS: readonly CopySection[] = ["addons", "plugins", "collections", "keys"];

const collectionId = (c: unknown) => {
  const id = (c as { id?: unknown } | null)?.id;
  return typeof id === "string" && id ? id : canonical(c);
};

/** `add` brings what the target lacks and changes nothing it has; `replace` makes the chosen parts the same. */
export function applyCopy(from: ProfileState, to: ProfileState, sections: readonly CopySection[], how: "add" | "replace"): ProfileState {
  const next = { ...to };
  const lacking = <T>(theirs: readonly T[], mine: readonly T[], key: (x: T) => string): T[] => {
    const have = new Set(mine.map(key));
    return theirs.filter((x) => !have.has(key(x)));
  };
  const has = (s: CopySection) => sections.includes(s);
  if (has("addons") && !to.sharing.addons) next.addons = how === "replace" ? from.addons : [...to.addons, ...lacking(from.addons, to.addons, (r) => sourceKey(r.url))];
  if (has("plugins") && !to.sharing.plugins) next.plugins = how === "replace" ? from.plugins : [...to.plugins, ...lacking(from.plugins, to.plugins, (r) => sourceKey(r.url))];
  if (has("collections")) next.collections = how === "replace" ? from.collections : [...to.collections, ...lacking(from.collections, to.collections, collectionId)];
  if (has("keys")) next.keys = how === "replace" ? from.keys : { ...from.keys, ...to.keys };
  return next;
}

export interface Line {
  section: Section;
  what: "add" | "remove" | "on" | "off" | "change" | "order";
  name: string;
  /** The server an addon or plugin comes from; never its whole address. */
  host?: string;
  /** The new value, when it is fit to show. */
  to?: string;
  /** Settings of the Nuvio apps: the value before, and which apps it changes in. */
  from?: string;
  on?: AppPlace[];
}

export const hostOf = (url: string) => {
  try {
    return new URL(url.includes("://") ? url : `https://${url}`).hostname;
  } catch {
    return "";
  }
};
/** What to call an addon. Some apps save its address, key included, as its name. */
export const sourceName = (r: { url: string; name: string | null }) => {
  const name = r.name?.trim() ?? "";
  return !name || name.includes("/") ? hostOf(r.url) : name;
};

function listLines<T>(section: Section, a: readonly T[], b: readonly T[], key: (x: T) => string, show: (x: T) => Pick<Line, "name" | "host">, changed: (x: T, y: T) => Line["what"] | null): Line[] {
  const before = new Map(a.map((x) => [key(x), x]));
  const after = new Map(b.map((x) => [key(x), x]));
  const lines: Line[] = [];
  for (const [k, x] of after) {
    const old = before.get(k);
    const what = old === undefined ? "add" : changed(old, x);
    if (what) lines.push({ section, what, ...show(x) });
  }
  for (const [k, x] of before) if (!after.has(k)) lines.push({ section, what: "remove", ...show(x) });
  const kept = (from: ReadonlyMap<string, T>, other: ReadonlyMap<string, T>) => [...from.keys()].filter((k) => other.has(k)).join("\n");
  if (kept(before, after) !== kept(after, before)) lines.push({ section, what: "order", name: "" });
  return lines;
}

/** Channels named one by one in a change. */
const NAMED = 12;

/** What changes between two states, in lines fit for the browser and the log: no address, no key. */
export function linesOf(a: ProfileState, b: ProfileState): Line[] {
  const source = (r: SourceRow) => ({ name: sourceName(r), host: hostOf(r.url) });
  const sourceChange = (x: SourceRow, y: SourceRow) => (x.enabled !== y.enabled ? (y.enabled ? "on" : "off") : canonical(x) !== canonical(y) ? "change" : null);
  const lines: Line[] = [];
  if (a.look.name !== b.look.name) lines.push({ section: "look", what: "change", name: "name", to: b.look.name });
  if (a.look.color !== b.look.color) lines.push({ section: "look", what: "change", name: "color", to: b.look.color });
  if (a.look.avatarUrl !== b.look.avatarUrl || a.look.avatarId !== b.look.avatarId) lines.push({ section: "look", what: b.look.avatarUrl || b.look.avatarId ? "change" : "remove", name: "avatar" });
  for (const k of ["addons", "plugins"] as const) if (a.sharing[k] !== b.sharing[k]) lines.push({ section: "sharing", what: b.sharing[k] ? "on" : "off", name: k });
  lines.push(...listLines("addons", a.addons, b.addons, (r) => sourceKey(r.url), source, sourceChange));
  lines.push(...listLines("plugins", a.plugins, b.plugins, (r) => sourceKey(r.url), source, sourceChange));
  lines.push(...listLines("collections", a.collections, b.collections, collectionId, (c) => ({ name: String((c as { title?: unknown } | null)?.title ?? "") }), (x, y) => (canonical(x) !== canonical(y) ? "change" : null)));
  for (const k of new Set([...Object.keys(a.keys), ...Object.keys(b.keys)])) {
    if (canonical(a.keys[k]) === canonical(b.keys[k])) continue;
    lines.push({ section: "keys", what: !(k in b.keys) ? "remove" : k in a.keys ? "change" : "add", name: k });
  }
  if (a.apps !== undefined && b.apps !== undefined) {
    const [was, is] = [readable(a.apps), readable(b.apps)];
    for (const name of APP_SETTING_NAMES) {
      // One line for the places that go from the same to the same.
      const lined = new Map<string, Line>();
      for (const x of is[name]) {
        const old = was[name].find((y) => y.path === x.path)?.value ?? null;
        if (old === x.value) continue;
        const line = lined.get(`${old}\n${x.value}`) ?? { section: "apps", what: "change", name, from: String(old ?? ""), to: String(x.value ?? ""), on: [] };
        if (!line.on!.includes(x.place)) line.on!.push(x.place);
        lined.set(`${old}\n${x.value}`, line);
      }
      lines.push(...lined.values());
    }
  }
  if (a.home !== undefined && b.home !== undefined) {
    const [was, is] = [toHome(a.home), toHome(b.home)];
    if (was.kids !== is.kids) lines.push({ section: "home", what: is.kids ? "on" : "off", name: "kids" });
    if (was.lang !== is.lang) lines.push({ section: "home", what: is.lang ? "change" : "remove", name: "lang", ...(is.lang && { to: is.lang }) });
    for (const k of HOME_CARDS) if ((was.cards[k] ?? true) !== (is.cards[k] ?? true)) lines.push({ section: "home", what: is.cards[k] ?? true ? "on" : "off", name: k });
  }
  if (a.youtube !== undefined && b.youtube !== undefined) {
    const channels = (s: ProfileState) => cleanSubscriptions(s.youtube?.channels);
    const all = listLines("youtube", channels(a), channels(b), (c) => c.id, (c) => ({ name: c.name }), () => null);
    // An import can bring hundreds: the first ones by name, then how many more.
    for (const what of ["add", "remove"] as const) {
      const some = all.filter((l) => l.what === what);
      lines.push(...some.slice(0, NAMED), ...(some.length > NAMED ? [{ section: "youtube" as const, what, name: "", to: String(some.length - NAMED) }] : []));
    }
  }
  return lines.sort((x, y) => SECTIONS.indexOf(x.section) - SECTIONS.indexOf(y.section));
}

const LISTS = ["addons", "plugins", "collections"] as const;
/** A list that had something and would have nothing. */
export const empties = (a: ProfileState, b: ProfileState) => LISTS.some((s) => a[s].length > 0 && b[s].length === 0);
