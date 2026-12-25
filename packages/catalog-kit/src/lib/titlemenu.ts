// A title's menu (a long OK): on its page, on an action or an episode, and on its tile in Continue watching and Secretary's
// cards. What it offers for what has focus. Pure, so it is unit tested; ui/Detail.tsx, app.tsx and the launcher run the line.
import { tr } from "@secretary/tv-kit/src/i18n.ts";

export type TitleAction = "details" | "play" | "restart" | "sources" | "timeline" | "episode" | "season" | "watched" | "mylist" | "leave";

export interface MenuLine {
  id: TitleAction;
  label: string;
}

export interface TitleMenuState {
  /** A series: the lines speak of the focused episode. */
  series: boolean;
  /** The focused episode's label ("S1 · E3"), when an episode has focus. */
  episode?: string;
  /** That episode is watched. */
  episodeWatched?: boolean;
  /** The season in view (0: the specials), and whether every aired episode of it is watched. */
  season?: { n: number; watched: boolean };
  /** There is saved progress for what Play would start. */
  hasProgress: boolean;
  watched: boolean;
  saved: boolean;
  /** The title is in a saga (a timeline to open). */
  saga: boolean;
  /** On a tile, not on the title's page: that page is a line of its own, and what needs it is left out. */
  tile?: boolean;
  /** On Continue watching, which it can leave. */
  going?: boolean;
}

export function titleMenu(s: TitleMenuState): MenuLine[] {
  const what = s.episode ? ` ${s.episode}` : "";
  const lines: MenuLine[] = s.tile ? [{ id: "details", label: `ⓘ ${tr("Open details")}` }] : [];
  lines.push({ id: "play", label: `▶ ${s.hasProgress ? tr("Resume") : tr("Play")}${what}` });
  if (!s.tile) {
    if (s.hasProgress) lines.push({ id: "restart", label: `↺ ${tr("Start over")}${what}` });
    lines.push({ id: "sources", label: `☰ ${tr("Choose a source")}${what}` });
    if (s.saga) lines.push({ id: "timeline", label: `❖ ${tr("Open the timeline")}` });
  }
  if (s.going) lines.push({ id: "leave", label: `⊘ ${tr("Remove from Continue watching")}` });
  const mark = (done: boolean, yes: string, no: string) => (done ? `☐ ${no}` : `✓ ${yes}`);
  if (s.episode) lines.push({ id: "episode", label: mark(!!s.episodeWatched, tr("Mark {episode} watched", { episode: s.episode }), tr("Mark {episode} not watched", { episode: s.episode })) });
  if (s.season) {
    const { n, watched } = s.season;
    lines.push({ id: "season", label: n ? mark(watched, tr("Mark season {n} watched", { n }), tr("Mark season {n} not watched", { n })) : mark(watched, tr("Mark the specials watched"), tr("Mark the specials not watched")) });
  }
  const whole = s.series && (s.episode || s.season);
  lines.push({ id: "watched", label: whole ? mark(s.watched, tr("Mark the show watched"), tr("Mark the show not watched")) : mark(s.watched, tr("Mark watched"), tr("Mark not watched")) });
  lines.push({ id: "mylist", label: s.saved ? `− ${tr("Remove from My List")}` : `＋ ${tr("Add to My List")}` });
  return lines;
}

/** One key in the menu: the new line, "run" on OK, "close" on Back. */
export function stepTitleMenu(at: number, count: number, key: string): number | "run" | "close" {
  if (key === "Enter") return "run";
  if (key === "Back") return "close";
  if (key === "Up") return Math.max(0, at - 1);
  if (key === "Down") return Math.min(count - 1, at + 1);
  return at;
}
