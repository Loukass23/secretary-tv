import { createHash, randomUUID } from "node:crypto";
import { canonical, changedSections, type HomeCard, listProfiles, type NuvioApp, type ProfileState, putBack, readState, type Section, writeState } from "@secretary/nuvio";
import { presetOf } from "@secretary/presets";
import type { Collections } from "./collections.ts";
import type { Db } from "./db.ts";
import type { Links } from "./links.ts";
import { Refused } from "./members.ts";
import type { Policy } from "./policy.ts";
import type { StreamGive, Streams } from "./streams.ts";
import { type AppPreset, appsWith } from "./apps.ts";
import { homeByHand, homeForKit } from "./home.ts";
import { type Kit, type Tv, withoutAnime } from "./tv.ts";
import { withChannels } from "./youtube.ts";
import type { Subscription } from "@secretary/youtube";
import { applyCopy, applyRules, type CopySection, empties, type Line, linesOf, presetsWanted, type Rule, rulesFor } from "./rules.ts";
import type { Vault } from "./vault.ts";

export interface Target {
  linkId: string;
  profile: number;
}

/** What someone asks for. The same order is planned first, shown, then applied. */
export type Order =
  | { do: "rules"; targets?: Target[] }
  | { do: "copy"; from: Target; targets: Target[]; sections: CopySection[]; how: "add" | "replace" }
  | { do: "undo"; change: string }
  /** These of the manager's collections, and no other of its own. The family's stay. */
  | { do: "collections"; targets: Target[]; presets: string[] }
  /** The TV set-up. `off`: switch off the addons these lists take the place of. `mdblist`: a key to put on a profile, `kit`:
   *  its set of collections (else the one it has); both by `link/profile`. */
  | { do: "tv"; targets: Target[]; off: boolean; mdblist: Record<string, string>; kit: Record<string, Kit> }
  /** The family's streams at each profile's own address. `give`: as a plugin (when it does not say), an addon or both;
   *  `keep`: the one other stream addon left on beside them; both by `link/profile`. `remove`: takes them away instead. */
  | { do: "streams"; targets: Target[]; give: Record<string, StreamGive>; keep: Record<string, string>; remove: boolean }
  /** The cards of a profile's TV home, by `link/profile`: only those someone changed. */
  | { do: "home"; targets: Target[]; cards: Record<string, Partial<Record<HomeCard, boolean>>> }
  /** What the Nuvio apps are set to, by `link/profile`, and in which of them. */
  | { do: "apps"; targets: Target[]; preset: Record<string, AppPreset>; apps: NuvioApp[] }
  /** The YouTube channels of a profile, whole, by `link/profile`. */
  | { do: "youtube"; targets: Target[]; channels: Record<string, Subscription[]> }
  /** `avatarUrl` null takes the picture away. */
  | { do: "look"; target: Target; name?: string; color?: string; avatarUrl?: string | null };

export interface Plan extends Target {
  account: string;
  name: string;
  lines: Line[];
  /** Names exactly this change from exactly this state: applying with it does this or nothing. */
  token?: string;
  error?: string;
}

export interface Outcome extends Target {
  account: string;
  name: string;
  status: "done" | "nothing" | "error";
  error?: string;
}

export interface Change extends Target {
  id: string;
  at: number;
  who: string;
  reason: "rules" | "enforced" | "copy" | "undo" | "look" | "collections" | "streams" | "home" | "apps" | "youtube";
  account: string;
  name: string;
  /** `failed`: Nuvio refused part-way. `not-kept`: it said yes, but the profile reads differently. */
  status: "started" | "done" | "failed" | "not-kept";
  lines: Line[];
  undoneAt: number | null;
}

const ORIGIN = "secretary-manager";
const KEEP_MS = 90 * 86_400_000;
const DAY = 86_400_000;
/** An enforced rule that has to be put back this often in a day is fighting something: stop, and say so. */
const ENFORCE_MAX = 3;

const at = (t: Target) => `${t.linkId}/${t.profile}`;
const codeOf = (e: unknown) => (e instanceof Refused ? e.code : "nuvio");

type Edit = (now: ProfileState) => ProfileState;
const usual: Edit = (s) => s;

export function createChanges({ db, vault, links, policy, collections, tv, streams, now = Date.now }: { db: Db; vault: Vault; links: Links; policy: Policy; collections: Collections; tv: Tv; streams: Streams; now?: () => number }) {
  /** One change at a time per account, so two never read the same "before". */
  const queues = new Map<string, Promise<unknown>>();
  function alone<T>(linkId: string, f: () => Promise<T>): Promise<T> {
    const run = (queues.get(linkId) ?? Promise.resolve()).then(f, f);
    queues.set(linkId, run.catch(() => {}));
    return run;
  }

  async function read(t: Target): Promise<ProfileState> {
    const c = links.client(t.linkId);
    if (!c.session.signedIn()) throw new Refused(409, "account-signed-out");
    try {
      return await readState(c, t.profile);
    } catch {
      throw c.session.signedIn() ? new Refused(502, "nuvio") : new Refused(409, "account-signed-out");
    }
  }

  const tokenOf = (t: Target, before: ProfileState, after: ProfileState) =>
    createHash("sha256").update(canonical([at(t), before, after])).digest("base64url");

  function sealed(id: string) {
    const row = db.get<{ link_id: string; profile: number; sections: string; before: Uint8Array; after: Uint8Array }>("SELECT link_id, profile, sections, before, after FROM changes WHERE id = ?", id);
    if (!row) throw new Refused(404, "not-found");
    return { target: { linkId: row.link_id, profile: row.profile }, sections: JSON.parse(row.sections) as Section[], before: JSON.parse(vault.open(row.before, `change:${id}:before`).toString()) as ProfileState, after: JSON.parse(vault.open(row.after, `change:${id}:after`).toString()) as ProfileState };
  }

  const localeAt = (t: Target) => collections.localeOf(t.linkId, t.profile, policy.place(t.linkId, t.profile).tags);

  const isKids = (t: Target) => policy.place(t.linkId, t.profile).tags.has("kids");

  /** The TV set-up gave it a set without anime: none in its streams either. */
  const noAnime = (t: Target) => !isKids(t) && tv.isSetUp(t) && withoutAnime(tv.kitAt(t));

  /** Puts these presets on a profile, in its language, with the addon that fills them. A profile with the TV set-up has
   *  collections by the same ids, which these would replace: a rule leaves it alone. */
  async function presetEdit(t: Target, presets: readonly string[]): Promise<Edit> {
    if (!presets.length) return usual;
    const locale = localeAt(t);
    const made = [...(await collections.compile(presets, locale)).values()];
    return (s) => {
      if (tv.on(s)) return s;
      const next = collections.put(s, made);
      return collections.withAddon(next, t, made.some((m) => collections.usesAddon({ ...next, collections: [m.collection] })), locale.details);
    };
  }

  /** The profiles on these accounts that read profile 1's addons. Nothing when an account does not answer. */
  async function followers(linkIds: Iterable<string>): Promise<Set<string>> {
    const out = new Set<string>();
    for (const linkId of new Set(linkIds)) {
      const c = links.client(linkId);
      if (!c.session.signedIn()) continue;
      for (const p of await listProfiles(c).catch(() => [])) if (p.usesPrimaryAddons) out.add(at({ linkId, profile: p.index }));
    }
    return out;
  }

  /** What the rules make of a profile. Profile 1 also gets the addon for the profiles that follow it. */
  async function rulesEdit(rules: readonly Rule[], t: Target, following: ReadonlySet<string>, only?: Rule["mode"]): Promise<{ edit: Edit; active: boolean }> {
    const pick = (x: Target) => rulesFor(rules, policy.place(x.linkId, x.profile)).filter((r) => !only || r.mode === only);
    const mine = pick(t);
    const presets = await presetEdit(t, presetsWanted(mine));
    const served = t.profile === 1 && [2, 3, 4, 5, 6].some((profile) => following.has(at({ ...t, profile })) && presetsWanted(pick({ ...t, profile })).length > 0);
    return { active: mine.length > 0 || served, edit: (s) => collections.withAddon(presets(applyRules(s, mine, t.profile)), t, served, localeAt(t).details) };
  }

  /** The edit an order makes to each profile. What it copies from is read here, once. An order that may not empty a list
   *  can still take out its own rows, which are not in `others`. */
  async function edits(order: Order): Promise<{ targets: Target[]; edit: (t: Target) => Edit; reason: Change["reason"]; mayEmpty: boolean; others?: Edit }> {
    if (order.do === "rules") {
      const rules = policy.list();
      const targets = order.targets ?? (await everyProfile());
      const wantsPresets = rules.some((r) => r.body.kind === "collection" && r.mode !== "off");
      const following = wantsPresets ? await followers(targets.map((t) => t.linkId)) : new Set<string>();
      const made = new Map<string, Edit>();
      for (const t of targets) made.set(at(t), (await rulesEdit(rules, t, following)).edit);
      return { targets, reason: "rules", mayEmpty: true, edit: (t) => made.get(at(t))! };
    }
    if (order.do === "copy") {
      const from = await read(order.from);
      // Not onto itself: it would be a change of nothing, shown as a target.
      return { targets: order.targets.filter((t) => at(t) !== at(order.from)), reason: "copy", mayEmpty: false,
        // The other profile's copy of the manager's addon becomes this one's own.
        edit: (t) => (s) => {
          const next = streams.own(applyCopy(from, s, order.sections, order.how), t);
          return collections.withAddon(next, t, order.sections.includes("collections") && collections.usesAddon(next), localeAt(t).details);
        },
      };
    }
    if (order.do === "undo") {
      const { target, sections, before, after } = sealed(order.change);
      // The apps write their settings too: only what this change made of them goes back. A profile that became a child's
      // meanwhile gets no YouTube channels back.
      const back = (s: ProfileState, k: Section) => (k === "youtube" && isKids(target) ? s.youtube : k === "apps" && s.apps && before.apps && after.apps ? putBack(s.apps, before.apps, after.apps) : before[k]);
      return { targets: [target], reason: "undo", mayEmpty: true, edit: () => (s) => streams.own({ ...s, ...Object.fromEntries(sections.map((k) => [k, back(s, k)])) }, target) };
    }
    if (order.do === "collections") {
      const made = new Map<string, Edit>();
      for (const t of order.targets) made.set(at(t), await presetEdit(t, order.presets));
      const following = order.presets.length ? await followers(order.targets.map((t) => t.linkId)) : new Set<string>();
      // Followers read their rows through profile 1's addons, so it has to have the addon even when not chosen itself.
      const serving = [...new Set(order.targets.filter((t) => following.has(at(t))).map((t) => t.linkId))].map((linkId) => ({ linkId, profile: 1 }));
      const chosen = new Set(order.targets.map(at));
      const targets = [...order.targets, ...serving.filter((t) => !chosen.has(at(t)))];
      const others: Edit = (s) => ({ ...s, collections: s.collections.filter((c) => { const p = presetOf(c); return p === null || order.presets.includes(p); }) });
      return {
        targets, reason: "collections", mayEmpty: true,
        edit: (t) => (s) => {
          if (chosen.has(at(t)) && tv.on(s)) throw new Refused(409, "tv-is-on");
          return collections.withAddon((made.get(at(t)) ?? usual)(chosen.has(at(t)) ? others(s) : s), t, serving.some((x) => at(x) === at(t)), localeAt(t).details);
        },
      };
    }
    if (order.do === "tv") {
      const firsts = new Set(order.targets.filter((t) => t.profile === 1).map((t) => t.linkId));
      const made = new Map<string, Edit>();
      for (const t of order.targets) {
        const kit = order.kit[at(t)] ?? tv.kitAt(t);
        const lists = await tv.edit(t, localeAt(t), { off: order.off, mdblist: order.mdblist[at(t)], first: firsts.has(t.linkId), kids: isKids(t), kit });
        made.set(at(t), (s) => homeForKit(lists(s), kit, isKids(t), localeAt(t).lang));
      }
      // Profile 1 first: others may read their lists through its addon.
      return { targets: [...order.targets].sort((a, b) => a.profile - b.profile), reason: "collections", mayEmpty: false, edit: (t) => made.get(at(t))! };
    }
    if (order.do === "home") return { targets: order.targets, reason: "home", mayEmpty: true, edit: (t) => (s) => homeByHand(s, order.cards[at(t)] ?? {}, isKids(t), localeAt(t).lang) };
    if (order.do === "apps") {
      const lang = (t: Target) => localeAt(t).lang;
      return { targets: order.targets, reason: "apps", mayEmpty: true, edit: (t) => (s) => appsWith(s, order.preset[at(t)], order.apps, { kids: isKids(t), lang: lang(t) }) };
    }
    if (order.do === "youtube") return { targets: order.targets, reason: "youtube", mayEmpty: true, edit: (t) => (s) => withChannels(s, order.channels[at(t)] ?? [], isKids(t)) };
    if (order.do === "streams") {
      const made = new Map<string, Edit>();
      for (const t of order.targets) {
        // What is wrong with one profile is said on its own line.
        made.set(at(t), order.remove ? streams.without : await read(t).then((s) => streams.edit(t, s, order.keep[at(t)] ?? "", order.give[at(t)] ?? "plugin")).catch((e): Edit => () => { throw e; }));
      }
      return { targets: order.targets, reason: "streams", mayEmpty: order.remove, others: streams.others, edit: (t) => made.get(at(t))! };
    }
    const { name, color, avatarUrl } = order;
    return {
      targets: [order.target], reason: "look", mayEmpty: true,
      edit: () => (s) => ({ ...s, look: { ...s.look, ...(name !== undefined && { name }), ...(color !== undefined && { color }), ...(avatarUrl !== undefined && { avatarUrl, avatarId: null }) } }),
    };
  }

  async function everyProfile(): Promise<Target[]> {
    const out: Target[] = [];
    for (const l of links.list()) {
      const c = links.client(l.id);
      if (!c.session.signedIn()) continue;
      try {
        for (const p of await listProfiles(c)) out.push({ linkId: l.id, profile: p.index });
      } catch {
        // Shown as one line for the account: which profiles it has is not known.
        out.push({ linkId: l.id, profile: 1 });
      }
    }
    return out;
  }

  /** Writes one change: keeps what was there, writes, and reads it back. */
  async function commit(t: Target, before: ProfileState, after: ProfileState, who: string, reason: Change["reason"]): Promise<string> {
    await streams.follow(t, before, after, localeAt(t), noAnime(t));
    const id = randomUUID();
    db.run("DELETE FROM changes WHERE at < ?", now() - KEEP_MS);
    db.run(
      "INSERT INTO changes (id, link_id, profile, profile_name, at, who, reason, status, sections, lines, before, after) VALUES (?, ?, ?, ?, ?, ?, ?, 'started', ?, ?, ?, ?)",
      id, t.linkId, t.profile, after.look.name, now(), who, reason, JSON.stringify(changedSections(before, after)), JSON.stringify(linesOf(before, after)),
      vault.seal(JSON.stringify(before), `change:${id}:before`), vault.seal(JSON.stringify(after), `change:${id}:after`),
    );
    const status = (s: Change["status"]) => db.run("UPDATE changes SET status = ? WHERE id = ?", s, id);
    try {
      await writeState(links.client(t.linkId), t.profile, before, after, ORIGIN);
    } catch {
      status("failed");
      throw new Refused(502, "write-failed");
    } finally {
      links.forget(t.linkId);
    }
    const kept = await read(t).catch(() => null);
    if (!kept || changedSections(before, after).some((s) => canonical(kept[s]) !== canonical(after[s]))) {
      status("not-kept");
      throw new Refused(502, "not-kept");
    }
    status("done");
    return id;
  }

  const label = (linkId: string) => links.get(linkId)?.label ?? "";

  return {
    /** The profile's language was changed outside of a change to Nuvio. */
    localeChanged: (t: Target) => streams.refresh(t, localeAt(t), noAnime(t)),

    streamsView: (t: Target) => streams.view(t, localeAt(t)),
    setStreamsLang: (t: Target, lang: unknown) => alone(t.linkId, () => streams.setLang(t, lang, localeAt(t), noAnime(t))),
    /** Every address again, for one the server was not told about in time, or was told in other words. */
    async refreshStreams(): Promise<void> {
      for (const l of links.list()) for (const profile of [1, 2, 3, 4, 5, 6]) await streams.refresh({ linkId: l.id, profile }, localeAt({ linkId: l.id, profile }), noAnime({ linkId: l.id, profile }));
    },

    async plan(order: Order): Promise<Plan[]> {
      const { targets, edit, mayEmpty, others = usual } = await edits(order);
      const out: Plan[] = [];
      for (const t of targets) {
        const base = { ...t, account: label(t.linkId), name: "", lines: [] };
        try {
          const before = await read(t);
          const after = edit(t)(before);
          const plan = { ...base, name: before.look.name, lines: linesOf(before, after) };
          if (!mayEmpty && empties(others(before), after)) out.push({ ...plan, error: "would-empty" });
          else out.push(changedSections(before, after).length ? { ...plan, token: tokenOf(t, before, after) } : plan);
        } catch (e) {
          out.push({ ...base, error: codeOf(e) });
        }
      }
      return out;
    },

    /** Applies the profiles that come with a token, each only if it would change exactly as it was shown. */
    async apply(order: Order, tokens: Readonly<Record<string, string>>, who: string): Promise<Outcome[]> {
      const { targets, edit, reason, mayEmpty, others = usual } = await edits(order);
      const out: Outcome[] = [];
      for (const t of targets) {
        const token = Object.hasOwn(tokens, at(t)) ? tokens[at(t)] : undefined;
        if (!token) continue;
        const base = { ...t, account: label(t.linkId), name: "" };
        try {
          await alone(t.linkId, async () => {
            const before = await read(t);
            base.name = before.look.name;
            const after = edit(t)(before);
            if (tokenOf(t, before, after) !== token) throw new Refused(409, "changed-meanwhile");
            if (!mayEmpty && empties(others(before), after)) throw new Refused(409, "would-empty");
            if (order.do === "tv") await tv.register(t, localeAt(t), after, isKids(t), order.kit[at(t)] ?? tv.kitAt(t));
            await commit(t, before, after, who, reason);
            if (order.do === "undo") db.run("UPDATE changes SET undone_at = ? WHERE id = ?", now(), order.change);
          });
          out.push({ ...base, status: "done" });
        } catch (e) {
          out.push({ ...base, status: "error", error: codeOf(e) });
        }
      }
      return out;
    },

    /** Puts enforced rules back where a profile has drifted from them. Called every hour. */
    async enforce(log: (action: string, detail: string) => void = () => {}): Promise<void> {
      const rules = policy.list();
      if (!rules.some((r) => r.mode === "enforce")) return;
      // Without a TMDB key collections cannot be made; the other rules still hold.
      const usable = rules.filter((r) => r.body.kind !== "collection" || collections.ready);
      const targets = await everyProfile();
      const following = usable.some((r) => r.body.kind === "collection") ? await followers(targets.map((t) => t.linkId)) : new Set<string>();
      for (const t of targets) {
        // TMDB not answering holds back the collections only.
        const { edit, active } = await rulesEdit(usable, t, following, "enforce").catch(() => rulesEdit(usable.filter((r) => r.body.kind !== "collection"), t, new Set(), "enforce"));
        if (!active) continue;
        try {
          await alone(t.linkId, async () => {
            const before = await read(t);
            const after = edit(before);
            if (!changedSections(before, after).length) return;
            const recent = db.get<{ n: number }>("SELECT count(*) n FROM changes WHERE link_id = ? AND profile = ? AND reason = 'enforced' AND at > ?", t.linkId, t.profile, now() - DAY)!.n;
            const name = `${label(t.linkId)} · ${before.look.name}`;
            if (Number(recent) >= ENFORCE_MAX) {
              const told = db.get("SELECT 1 FROM events WHERE action = 'rule-paused' AND detail = ? AND at > ?", name, now() - DAY);
              if (!told) log("rule-paused", name);
              return;
            }
            await commit(t, before, after, "Secretary Manager", "enforced");
          });
        } catch {
          // The change says what went wrong; an account that did not answer is tried again next hour.
        }
      }
    },

    list: (): Change[] =>
      db
        .all<Omit<Change, "lines" | "account"> & { lines: string }>(
          "SELECT id, link_id linkId, profile, profile_name name, at, who, reason, status, lines, undone_at undoneAt FROM changes ORDER BY at DESC, rowid DESC LIMIT 100",
        )
        .map((c) => ({ ...c, account: label(c.linkId), lines: JSON.parse(c.lines) as Line[] })),
  };
}

export type Changes = ReturnType<typeof createChanges>;

