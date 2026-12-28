// The Profile page's words and numbers (profile.tsx), pure so they are unit tested.
import type { FriendView } from "@secretary/party/src/client.ts";
import type { SimklStats } from "@secretary/simkl";
import { localeTag, tr, trn } from "@secretary/tv-kit";

export interface Stat {
  value: string;
  label: string;
}

/** The four numbers: Simkl's when it answered, else this TV's own marks. Pure, so it is unit tested. */
export function profileStats(s: SimklStats | null, local: { titles: number; episodes: number; caughtUp: number }, inProgress: number): Stat[] {
  const n = (v: number) => v.toLocaleString(localeTag());
  if (s) {
    const hours = Math.round(s.minutes / 60);
    return [
      { value: n(hours), label: trn(hours, "hour watched", "hours watched") },
      { value: n(s.movies), label: trn(s.movies, "film", "films") },
      { value: n(s.shows), label: trn(s.shows, "show", "shows") },
      { value: n(s.episodes), label: trn(s.episodes, "episode", "episodes") },
    ];
  }
  return [
    { value: n(local.titles), label: tr("titles watched") },
    { value: n(local.episodes), label: tr("episodes") },
    { value: n(local.caughtUp), label: tr("shows caught up") },
    { value: n(inProgress), label: tr("in progress") },
  ];
}

/** What a friend's tile says under the name. Pure. */
export function friendLine(f: Pick<FriendView, "online" | "watching" | "room" | "seen">, now = Date.now()): string {
  if (f.online && f.room) return f.watching ? `${tr("In a party")} · ${f.watching.title}` : tr("In a party");
  if (f.online && f.watching) return tr("Watching {title}", { title: f.watching.title });
  if (f.online) return tr("On Secretary now");
  const mins = Math.round((now - f.seen) / 60_000);
  if (mins < 60) return tr("Seen {n} min ago", { n: mins });
  const hours = Math.round(mins / 60);
  return hours < 24 ? tr("Seen {n} h ago", { n: hours }) : tr("Seen {n} d ago", { n: Math.round(hours / 24) });
}
