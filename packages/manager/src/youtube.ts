import { pullSettings, type ProfileState, TV_YOUTUBE_SETTINGS, YOUTUBE_SETTINGS } from "@secretary/nuvio";
import { type Channel, channelName, cleanSubscriptions, readTvYoutube, resolveLink, searchChannels, type Subscription } from "@secretary/youtube";
import type { Target } from "./changes.ts";
import type { Links } from "./links.ts";
import { type Lang, Refused } from "./members.ts";
import type { Policy } from "./policy.ts";

// The YouTube channels each profile follows (docs/youtube.md, "Without an account"). The manager keeps its list in one
// entry of Nuvio's settings store, the TVs what their viewer changed in another; nobody needs a Google account.

/** Links looked up in one call. */
export const FIND_MAX = 25;
const TOGETHER = 5;

/** The profile with these channels and no other of the manager's. What was changed on a TV is not here and stays. */
export function withChannels(s: ProfileState, wanted: readonly Subscription[], kids: boolean): ProfileState {
  if (s.youtube === undefined) throw new Refused(409, "no-settings-store");
  // YouTube's player offers videos that nobody checked.
  if (kids && wanted.length) throw new Refused(409, "youtube-kids");
  const channels = [...cleanSubscriptions(wanted)].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  const now = cleanSubscriptions(s.youtube?.channels);
  // The same channels in another order, or renamed since, are no change.
  if (now.length === channels.length && channels.every((c) => now.some((x) => x.id === c.id))) return s;
  return { ...s, youtube: channels.length ? { v: 1, channels } : null };
}

export interface YoutubeView extends Target {
  account: string;
  name: string;
  color: string;
  avatar: string | null;
  /** In the kids group: no YouTube. */
  kids: boolean;
  /** `none`: this Nuvio server cannot keep them. */
  state: "ok" | "unreachable" | "none";
  channels: Subscription[];
  /** What the viewer changed on a TV: that comes before the list above. */
  added: Subscription[];
  removed: Subscription[];
}

export function createYoutube({ links, policy, fetch: f = fetch }: { links: Links; policy: Policy; fetch?: typeof fetch }) {
  return {
    async views(may: (t: Target) => boolean, fresh = false): Promise<YoutubeView[]> {
      const accounts = await Promise.all(links.list().map((l) => links.view(l, fresh)));
      const out: YoutubeView[] = [];
      for (const a of accounts) {
        for (const p of a.profiles) {
          const t = { linkId: a.id, profile: p.index };
          if (!may(t)) continue;
          const base = { ...t, account: a.label, name: p.name, color: p.color, avatar: p.avatar, kids: policy.place(t.linkId, t.profile).tags.has("kids"), channels: [], added: [], removed: [] };
          try {
            const c = links.client(a.id);
            const [mine, tv] = await Promise.all([pullSettings(c, p.index, YOUTUBE_SETTINGS), pullSettings(c, p.index, TV_YOUTUBE_SETTINGS)]);
            if (mine === undefined) {
              out.push({ ...base, state: "none" });
              continue;
            }
            const channels = cleanSubscriptions(mine?.channels);
            const has = new Set(channels.map((x) => x.id));
            const marks = [...readTvYoutube(tv).follows].map(([id, m]) => ({ id, name: m.name, on: m.on }));
            const only = (on: boolean) => marks.filter((m) => m.on === on && has.has(m.id) !== on).map(({ id, name }) => ({ id, name }));
            out.push({ ...base, state: "ok", channels, added: only(true), removed: only(false) });
          } catch {
            out.push({ ...base, state: "unreachable" });
          }
        }
      }
      return out;
    },

    async search(q: string, lang: Lang): Promise<Channel[]> {
      try {
        return (await searchChannels(q, { hl: lang, gl: lang === "fr" ? "FR" : "US", fetch: f })).items;
      } catch {
        throw new Refused(502, "youtube");
      }
    },

    /** The channels behind some links, @names or ids, with their names; `missing`: those that lead to none. */
    async find(asked: readonly string[]): Promise<{ channels: Subscription[]; missing: string[] }> {
      const found = new Map<string, Subscription>();
      const missing: string[] = [];
      const todo = [...new Set(asked)];
      const one = async (link: string) => {
        const to = await resolveLink(link, { fetch: f });
        const name = to && "channelId" in to ? await channelName(to.channelId, { fetch: f }) : null;
        if (name && to && "channelId" in to) found.set(to.channelId, { id: to.channelId, name });
        else missing.push(link);
      };
      try {
        await Promise.all(Array.from({ length: TOGETHER }, async () => {
          for (let next = todo.shift(); next !== undefined; next = todo.shift()) await one(next);
        }));
      } catch {
        // Told as a failure: what is missing would else be taken for channels that are gone.
        throw new Refused(502, "youtube");
      }
      return { channels: [...found.values()], missing };
    },
  };
}
export type Youtube = ReturnType<typeof createYoutube>;
