// Friends on the party Worker (docs/watch-party.md, "Friends"). The Profile page turns them on: from then on this TV
// sends its card (what plays, the party it is in) every two minutes and whenever that changes, and brings back the
// friends list and party invites. A new invite shows as a toast on the home screen.
import { episodeLabel } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { onPresence, presence, setWatching } from "@secretary/catalog-kit/src/lib/presence.ts";
import type { ResumeTracker } from "@secretary/catalog-kit/src/lib/resume.ts";
import { type FriendsAnswer, friendErrorText, PartyHttpError } from "@secretary/party/src/client.ts";
import { onOwner, readMine as readJson, sameOwner, writeMine as writeJson } from "@secretary/catalog-kit/src/lib/owner.ts";
import { tr } from "@secretary/tv-kit";
import { cloud, partyApi } from "./cloud.ts";

const ON = "nest.friends.on";
const SEEN_INVITES = "nest.friends.seenInvites";
const EVERY_MS = 2 * 60_000;

export type FriendsState = { phase: "off" } | { phase: "loading" } | { phase: "ready"; data: FriendsAnswer } | { phase: "failed"; /** In English: the page translates it. */ why: string; data?: FriendsAnswer };

const NOT_THERE = "not set up on the party service yet";

let state: FriendsState = { phase: readJson<boolean>(ON) ? "loading" : "off" };
const listeners = new Set<() => void>();
let inviteToast: ((text: string) => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let shown = 0;

export const friendsState = () => state;
export const friendsAvailable = () => partyApi.configured && cloud.session.signedIn();

export function onFriends(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

function set(next: FriendsState) {
  state = next;
  for (const l of listeners) l();
}

// Friends know a person by their profile: another one has its own, or has not turned them on.
onOwner(() => {
  if (timer) clearTimeout(timer);
  timer = null;
  shown = 0;
  set({ phase: readJson<boolean>(ON) ? "loading" : "off" });
  void syncFriends();
});

/** The player tells friends what plays: the title (and episode) while playing, nothing once it stops. */
export const presenceTracker: ResumeTracker = {
  progress(_type, title, episode, _pos, _dur, s) {
    if (s === "stopped") return setWatching(null);
    const contentId = episode ? `${title.id}:${episode.season}:${episode.episode}` : title.id;
    setWatching({ title: episode ? `${title.name} · ${episodeLabel(episode)}` : title.name, contentId });
  },
  finished: async () => {},
  watched: async () => {},
  pullWatched: async () => null,
};

/** Sends this TV's card and reads the friends back. `seen` marks invites up to that time as dealt with. */
export async function syncFriends(seen?: number): Promise<void> {
  if (!readJson<boolean>(ON) || !friendsAvailable()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncFriends(), EVERY_MS);
  if (seen) writeJson(SEEN_INVITES, seen);
  const p = presence();
  const still = sameOwner();
  try {
    const data = await partyApi.friends(cloud.session.profile(), { ...p, seenInvites: readJson<number>(SEEN_INVITES) ?? 0 });
    if (!still()) return;
    set({ phase: "ready", data });
    const fresh = data.invites.filter((i) => i.at > shown);
    if (fresh.length) {
      shown = Math.max(...fresh.map((i) => i.at));
      const [{ name, title }] = fresh;
      inviteToast?.(title ? tr("{name} invites you to watch {title} · Profile to join", { name, title }) : tr("{name} invites you to watch together · Profile to join", { name }));
    }
  } catch (e) {
    if (!still()) return;
    const why = e instanceof PartyHttpError && e.status === 404 ? NOT_THERE : friendErrorText(e);
    set({ phase: "failed", why, data: state.phase === "ready" ? state.data : state.phase === "failed" ? state.data : undefined });
  }
}

/** The Profile page opened: friends are on from now on. */
export function turnFriendsOn(): void {
  if (!readJson<boolean>(ON)) writeJson(ON, true);
  if (state.phase === "off") set({ phase: "loading" });
  void syncFriends();
}

/** Called once when Secretary starts: keeps the card fresh and toasts new invites. */
export function startFriends(toast: (text: string) => void): void {
  inviteToast = toast;
  let soon: ReturnType<typeof setTimeout> | null = null;
  onPresence(() => {
    if (soon) clearTimeout(soon);
    soon = setTimeout(() => void syncFriends(), 3000);
  });
  void syncFriends();
}

export async function addFriend(code: string): Promise<string> {
  try {
    const f = await partyApi.addFriend(cloud.session.profile(), code);
    void syncFriends();
    return tr("{name} is now your friend", { name: f.name });
  } catch (e) {
    return tr(friendErrorText(e));
  }
}

export async function removeFriend(code: string, name: string): Promise<string> {
  try {
    await partyApi.removeFriend(cloud.session.profile(), code);
    void syncFriends();
    return tr("{name} is no longer a friend", { name });
  } catch (e) {
    return tr(friendErrorText(e));
  }
}

export async function inviteFriend(code: string, name: string): Promise<string> {
  const p = presence();
  if (!p.room) return tr("Start a party first: Watch together on a title's page");
  try {
    await partyApi.invite(cloud.session.profile(), code, p.room, p.watching?.title ?? "");
    return tr("Invited {name}", { name });
  } catch (e) {
    return tr(friendErrorText(e));
  }
}
