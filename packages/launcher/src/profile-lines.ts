// The Profile page's words and numbers (profile.tsx), pure so they are unit tested.
import type { FriendView } from "@secretary/party/src/client.ts";
import type { SimklStats } from "@secretary/simkl";

export interface Stat {
  value: string;
  label: string;
}

/** The four numbers: Simkl's when it answered, else this TV's own marks. Pure, so it is unit tested. */
export function profileStats(s: SimklStats | null, local: { titles: number; episodes: number; caughtUp: number }, inProgress: number): Stat[] {
  const n = (v: number) => v.toLocaleString("en");
  if (s) {
    const hours = Math.round(s.minutes / 60);
    return [
      { value: n(hours), label: hours === 1 ? "hour watched" : "hours watched" },
      { value: n(s.movies), label: s.movies === 1 ? "film" : "films" },
      { value: n(s.shows), label: s.shows === 1 ? "show" : "shows" },
      { value: n(s.episodes), label: s.episodes === 1 ? "episode" : "episodes" },
    ];
  }
  return [
    { value: n(local.titles), label: "titles watched" },
    { value: n(local.episodes), label: "episodes" },
    { value: n(local.caughtUp), label: "shows caught up" },
    { value: n(inProgress), label: "in progress" },
  ];
}

/** What a friend's tile says under the name. Pure. */
export function friendLine(f: Pick<FriendView, "online" | "watching" | "room" | "seen">, now = Date.now()): string {
  if (f.online && f.room) return f.watching ? `In a party · ${f.watching.title}` : "In a party";
  if (f.online && f.watching) return `Watching ${f.watching.title}`;
  if (f.online) return "On Secretary now";
  const mins = Math.round((now - f.seen) / 60_000);
  if (mins < 60) return `Seen ${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `Seen ${hours} h ago` : `Seen ${Math.round(hours / 24)} d ago`;
}
