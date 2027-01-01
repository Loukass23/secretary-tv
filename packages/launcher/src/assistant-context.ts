// Tailors Secretary's bottom assistant bar and full-screen conversation to the screen, card or title currently open.
import { tr } from "@secretary/tv-kit";
import type { CatalogKind, SlimTitle } from "./apps.ts";
import type { AssistantTurn } from "./assistant.ts";

export type ActiveScreen = "home" | "catalog-home" | "detail" | "folder" | "timeline" | "lights";

export interface FocusedTitleBrief {
  kind: CatalogKind;
  title: SlimTitle;
  resume?: boolean;
  episodeLabel?: string;
}

export interface AssistantPageContext {
  screen: ActiveScreen;
  card?: string;
  kind?: CatalogKind;
  focused?: FocusedTitleBrief | null;
  folderTitle?: string;
  sagaTitle?: string;
  hasContinue?: boolean;
  lightsOn?: number;
  lightsTotal?: number;
  openReminders?: number;
  userName?: string;
}

export interface TailoredAssistant {
  badge: string;
  hint: string;
  welcome: string;
  dockChips: readonly string[];
  chatChips: readonly string[];
}

const KIND_NAME: Record<CatalogKind, string> = { movie: "Cinema", series: "Shows", anime: "Anime" };
/**
 * The suggestions, in English here and through `tr` once they are drawn. A chip is sent as it reads, so the French of each
 * is a prompt the assistant understands (chips.test.ts tries them all).
 */
const ABOUT = "What's this about?";
const WORTH = "Is this worth watching?";
const STARS = "Who stars in this?";
const DIRECTED = "Who directed this?";
const CATCH_UP = "Catch me up";
const NEXT_EP = "What's the next episode about?";
const ADD_LIST = "Add this to My List";
const MY_LIST = "Show my list";
const TONIGHT = "Something for tonight";
const COMEDY = "Show me a comedy";
const THRILLER = "Show me a thriller";
const CINEMA = "Cinema mode";
const WARM = "Warm lights";
const LIGHTS_OFF = "Turn off the lights";
const DIM = "Dim lights to 20%";
const MUSIC = "Music mode";
const LIGHTER = "Something lighter";
const WATCHING = "What was I watching?";
const PLAY_FIRST = "Play the first one";
const PLAY_SECOND = "Play the second one";
const WEATHER_NOW = "What's the weather?";
const UMBRELLA = "Do I need an umbrella?";
const WEATHER_TMW = "Weather tomorrow";
const COLD = "Is it cold tonight?";
const MOVIE_NIGHT = "Movie night";
const MORNING = "Good morning [routine]";
const GOODNIGHT = "Goodnight";
const IN_20_MIN = "Remind me in 20 minutes…";
/** After an answer: about the titles it showed, not the one on screen. */
const ABOUT_IT = "What's it about?";
const GOOD = "Is it any good?";
const WORTH_IT = "Is it worth watching?";
const IN_IT = "Who's in it?";
/** What a media card starts with, with a title highlighted and without. */
const STARTERS: Record<CatalogKind, { title: string[]; none: string[] }> = {
  movie: { title: [ABOUT, WORTH, "Show me a thriller film", CINEMA], none: [TONIGHT, "Show me a comedy film", "Show me a sci-fi film", CINEMA] },
  series: { title: [ABOUT, WORTH, "Show me a thriller series", MY_LIST], none: ["Show me a drama series", "Show me a comedy series", "Show me a mystery series", MY_LIST] },
  anime: { title: [ABOUT, WORTH, "Find me action anime", "Find me fantasy anime"], none: ["Find me action anime", "Find me fantasy anime", "Find me comedy anime", MY_LIST] },
};
const REMINDER_CHIPS = ["Remind me at 20:00 to check the oven", "What's the weather tomorrow?", MORNING, GOODNIGHT];
const REMINDER_DOCK = ["Remind me tonight at 8 to call", MORNING, GOODNIGHT];
const OTHER_KIND: Record<CatalogKind, string> = { movie: "What about a series instead?", series: "What about a film instead?", anime: PLAY_SECOND };
const ELSE = "Something else for tonight";

const norm = (s: string) => s.trim().toLowerCase().replace(/[?!.]+$/, "");
const clamp = (s: string, max = 28) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

function dedup(list: readonly string[], asked?: string): string[] {
  const skip = asked ? norm(asked) : "";
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of list) {
    const k = norm(c);
    if (k && k !== skip && !seen.has(k)) {
      seen.add(k);
      out.push(c);
    }
  }
  return out;
}

/** The badge, hint and welcome are in the page's language already; the chips get it here. */
const pack = (badge: string, hint: string, welcome: string, starterChips: readonly string[], dockChips = starterChips.slice(0, 3)) => ({
  badge,
  hint,
  welcome,
  dockChips: dockChips.map(one),
  starterChips: starterChips.map(one),
});

const one = (c: string) => tr(c);
/** "Ask Secretary · Cinema — “…” or “…”" */
const askHint = (what: string, a: string, b: string) => tr("Ask Secretary · {what} — “{one}” or “{two}”", { what, one: tr(a), two: tr(b) });

function pageDefaults(ctx: AssistantPageContext) {
  const who = ctx.userName?.trim() ? `, ${ctx.userName.trim()}` : "";
  const t = ctx.focused;

  if (ctx.screen === "detail" && t) {
    const what = clamp(t.title.name);
    const chips = t.kind !== "movie" ? [t.resume ? CATCH_UP : WORTH, t.resume ? NEXT_EP : ABOUT, STARS, ADD_LIST] : [ABOUT, WORTH, DIRECTED, CINEMA];
    return pack(
      what,
      tr("Ask Secretary about {what} · “{one}” or “{two}”", { what, one: tr(chips[0]), two: tr(chips[1]) }),
      tr("{title} is open. Ask about its story, cast, rating, or similar titles.", { title: t.title.name }),
      chips,
    );
  }

  if (ctx.screen === "timeline" && ctx.sagaTitle) {
    const what = clamp(ctx.sagaTitle);
    const chips = t ? [ABOUT, WORTH, CINEMA, ADD_LIST] : [TONIGHT, CINEMA, MY_LIST, WATCHING];
    return pack(what, tr("Ask Secretary about {what} · “{one}”", { what, one: tr(chips[0]) }), tr("Exploring {what}. Ask about any entry.", { what: ctx.sagaTitle }), chips);
  }

  if (ctx.screen === "folder") {
    const what = ctx.folderTitle ? clamp(ctx.folderTitle) : tr(KIND_NAME[ctx.kind ?? "movie"]);
    const chips = t ? [ABOUT, WORTH, ADD_LIST, LIGHTER] : [TONIGHT, COMEDY, MY_LIST, CINEMA];
    return pack(what, tr("Ask Secretary in {what} · “{one}”", { what, one: tr(chips[0]) }), tr("Browsing {what}. Ask about the highlighted title or name a mood.", { what }), chips);
  }

  if (ctx.screen === "lights" || (ctx.screen === "home" && ctx.card === "home")) {
    const room = tr("Room & Lights");
    const status = typeof ctx.lightsOn === "number" && ctx.lightsTotal ? tr("{on} of {total} lights on", { on: ctx.lightsOn, total: ctx.lightsTotal }) : room;
    return pack(room, askHint(status, CINEMA, DIM), tr("Room controls ({status}). Ask for Cinema mode, warm light, or a level.", { status: status.toLowerCase() }), [CINEMA, WARM, LIGHTS_OFF, MUSIC]);
  }

  const kind: CatalogKind | undefined =
    ctx.screen === "catalog-home"
      ? ctx.kind
      : ctx.card === "cinema"
        ? "movie"
        : ctx.card === "shows"
          ? "series"
          : ctx.card === "anime"
            ? "anime"
            : undefined;

  if (kind) {
    const section = tr(KIND_NAME[kind]);
    const short = t ? clamp(t.title.name, 22) : "";
    const chips = [...STARTERS[kind][t ? "title" : "none"]];
    // Shows and anime go on where the viewer is; a film has no "so far".
    if (kind !== "movie" && t?.resume) chips[0] = CATCH_UP;
    if (kind === "series" && !t && ctx.hasContinue) chips[0] = WATCHING;
    return pack(
      short ? `${section} · ${short}` : section,
      askHint(section, chips[0], chips[2]),
      tr("Browsing {what}{who}. Ask about a highlighted title or name a genre.", { what: section, who }),
      chips,
    );
  }

  if (ctx.card === "weather") {
    return pack(tr("Weather"), askHint(tr("Weather"), UMBRELLA, WEATHER_TMW), tr("Checking the forecast{who}.", { who }), [WEATHER_NOW, UMBRELLA, WEATHER_TMW, COLD]);
  }

  if (ctx.card === "reminders" || ctx.card === "calendar") {
    return pack(tr("Reminders"), askHint(tr("Reminders"), IN_20_MIN, GOODNIGHT), tr("Reminders{who}. Dictate a reminder or run a routine.", { who }), REMINDER_CHIPS, REMINDER_DOCK);
  }

  const chips = [ctx.hasContinue ? WATCHING : TONIGHT, MOVIE_NIGHT, WEATHER_NOW, CINEMA];
  return pack(
    "Secretary",
    tr("Ask Secretary — “{one}”, “{two}” or “{three}”", { one: tr(chips[0]), two: tr(MOVIE_NIGHT), three: tr(WEATHER_NOW) }),
    tr("At your service{who}. Ask or pick a suggestion below for recommendations, title answers, lights, or reminders.", { who }),
    chips,
  );
}

export function followUpChips(turn: AssistantTurn, ctx: AssistantPageContext): string[] {
  const res = turn.results ?? [];
  const base = pageDefaults(ctx).starterChips;
  const c =
    turn.action === "watch"
      ? res.length > 1
        ? [PLAY_FIRST, ABOUT_IT, LIGHTER, OTHER_KIND[res[0].type], PLAY_SECOND]
        : res.length === 1
          ? [PLAY_FIRST, GOOD, IN_IT, LIGHTER, CINEMA]
          : [TONIGHT, COMEDY, THRILLER, MY_LIST]
      : turn.action === "title_info"
        ? [ctx.screen === "detail" && ctx.focused?.resume ? CATCH_UP : WORTH_IT, IN_IT, ABOUT, ADD_LIST, res.length ? PLAY_FIRST : TONIGHT]
        : turn.action === "resume"
          ? [CATCH_UP, CINEMA, ELSE, MY_LIST]
          : turn.action === "mylist_updated"
            ? [MY_LIST, ABOUT, TONIGHT, CINEMA]
            : turn.action === "weather"
              ? [UMBRELLA, WEATHER_TMW, COLD, TONIGHT]
              : turn.action === "domotics_updated"
                ? [TONIGHT, CINEMA, WARM, LIGHTS_OFF, MUSIC]
                : turn.action === "reminder_added"
                  ? [TONIGHT, WEATHER_NOW, GOODNIGHT, CINEMA]
                  : [];
  return dedup([...c.map(one), ...base], turn.prompt).slice(0, 4);
}

export function tailorAssistant(ctx: AssistantPageContext, activeTurn?: AssistantTurn | null): TailoredAssistant {
  const base = pageDefaults(ctx);
  return {
    badge: base.badge,
    hint: base.hint,
    welcome: base.welcome,
    dockChips: base.dockChips,
    chatChips: activeTurn ? followUpChips(activeTurn, ctx) : base.starterChips.slice(0, 4),
  };
}

/** `opening`: the microphone is not open yet, and what is said now would be lost. */
export function statusForInteraction(o: { listening: boolean; opening?: boolean; hearing: boolean; transcribing: boolean; asking: boolean; speaking: boolean }): string {
  return o.listening ? (o.opening ? tr("One moment…") : o.hearing ? tr("Hearing you…") : tr("Listening · speak now")) : o.transcribing ? tr("Transcribing…") : o.asking ? tr("Thinking…") : o.speaking ? tr("Speaking…") : "";
}
