// Questions about the focused title or next episode ("what's this about?", "is it any good?", "catch me up"),
// answered from catalog metadata while enforcing Settings › Watching › Spoiler protection (Off / Blur / Hide)
// before any text reaches Gemini or spoken replies.
import { currentLang, tr } from "@secretary/tv-kit/src/i18n.ts";
import { firstPart, GEMINI_FALLBACK_MODELS, inTheirLanguage } from "./gemini.ts";
import type { Answer } from "./route.ts";
import type { CatalogKind, SearchResult } from "./types.ts";
import { firstOf, type Heard, hearEnglish, vocabulary } from "./vocabulary.ts";

export type TitleQuestionKind = "about" | "worth" | "people" | "catchup" | "next_episode";
export type SpoilerSetting = "off" | "blur" | "hide";

export interface EpisodeBrief {
  /** "S1 · E3" */
  label: string;
  name?: string;
  overview?: string;
  /** True when the episode is unwatched under catalog-kit's `isSpoiler` rules. */
  unwatched?: boolean;
}

export interface FocusedTitleContext {
  id: string;
  kind: CatalogKind;
  name: string;
  year?: string;
  rating?: string;
  runtime?: string;
  genres?: readonly string[];
  director?: readonly string[];
  cast?: readonly string[];
  poster?: string;
  background?: string;
  /** Spoiler-free premise of the film or series from the catalog. */
  description?: string;
  spoilerMode: SpoilerSetting;
  /** Latest watched or in-progress episode (always safe to recap). */
  lastWatched?: EpisodeBrief;
  /** Up-next or focused episode (protected when `unwatched` and `spoilerMode !== "off"`). */
  nextEpisode?: EpisodeBrief;
}

export interface TitleWords extends Record<TitleQuestionKind, RegExp> {
  hear(prompt: string): Heard;
}

export const TITLE_EN: TitleWords = {
  hear: hearEnglish,
  catchup: /^(?:catch\s+me\s+up(?:\s+on\s+(?:this|it|the\s+(?:show|series|story|anime)))?|recap(?:\s+(?:this|me))?|where\s+(?:was\s+i|am\s+i|did\s+i\s+leave\s+off)|what\s+happened\s+last(?:\s+time)?)$/,
  next_episode: /^(?:what(?:'s| is)\s+(?:the\s+)?next\s+episode(?:\s+about)?|what\s+happens\s+next|next\s+episode(?:\s+plot)?)$/,
  worth: /^(?:is\s+(?:this|it)\s+(?:any\s+)?good|is\s+(?:this|it)\s+worth\s+(?:watching|it|a\s+watch)|what(?:'s| is)\s+(?:its|the|this\s+(?:movie|film|show|series|anime)'?s)\s+rating|how\s+is\s+(?:this|it)\s+rated)$/,
  people: /^(?:who(?:'s| is| stars| acts)\s+in\s+this|who\s+(?:directed|made)\s+this|cast\s+of\s+this)$/,
  about: /^(?:what(?:'s| is)\s+this(?:\s+(?:movie|film|show|series|anime|one))?(?:\s+about)?|tell\s+me\s+about\s+this(?:\s+(?:movie|film|show|series|anime|one))?|synopsis|what(?:'s| is)\s+the\s+plot)$/,
};

const TITLE_QUESTIONS: readonly TitleQuestionKind[] = ["catchup", "next_episode", "worth", "people", "about"];

export const parseTitleQuestion = (prompt: string): TitleQuestionKind | null =>
  firstOf(vocabulary("title", TITLE_EN, prompt), (w) => TITLE_QUESTIONS.find((q) => w[q].test(w.hear(prompt).flat)));

/** Strips unwatched episode synopses whenever Spoiler protection is Blur or Hide, before any model call. */
export function sanitizeTitleContext(ctx: FocusedTitleContext): FocusedTitleContext {
  if (ctx.spoilerMode === "off" || !ctx.nextEpisode?.unwatched) return ctx;
  return {
    ...ctx,
    nextEpisode: {
      label: ctx.nextEpisode.label,
      name: ctx.nextEpisode.name,
      unwatched: true,
    },
  };
}

function epHeading(ep: EpisodeBrief): string {
  return ep.name && !/^episode\s+\d+$/i.test(ep.name) ? `${ep.label} (${ep.name})` : ep.label;
}

function clampSentence(text: string, max = 136): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const first = clean.match(/^[^.!?]+[.!?]/)?.[0]?.trim();
  if (first && first.length <= max) return first;
  return `${clean.slice(0, max - 1).replace(/\s\S*$/, "")}…`;
}

function toResult(ctx: FocusedTitleContext): SearchResult {
  return {
    type: ctx.kind,
    title: {
      id: ctx.id,
      name: ctx.name,
      year: ctx.year ?? "",
      rating: ctx.rating ?? "",
      poster: ctx.poster,
      background: ctx.background,
      description: ctx.description,
    },
  };
}

/** "8.7" as the page writes it. */
const score = (rating: string) => (currentLang() === "fr" ? rating.replace(".", ",") : rating);
/** "Dune: a noble family…", no longer than the screen has room for. */
const told = (name: string, text: string, max?: number) => clampSentence(tr("{name}: {text}", { name, text }), max);

export function localTitleReply(q: TitleQuestionKind, safe: FocusedTitleContext): string {
  if (q === "worth") {
    const bits = [
      safe.rating ? tr("rated {rating}/10", { rating: score(safe.rating) }) : "",
      safe.genres?.length ? safe.genres.slice(0, 2).join(" / ") : "",
      safe.year ?? "",
    ].filter(Boolean);
    if (bits.length) {
      const verdict = Number(safe.rating) >= 7.5 ? tr("well worth your evening") : Number(safe.rating) >= 6.5 ? tr("a respectable pick") : tr("judge for yourself");
      return tr("{name} ({facts}): {verdict}.", { name: safe.name, facts: bits.join(", "), verdict });
    }
    return safe.description ? told(safe.name, safe.description) : tr("No rating on file yet for {name}.", { name: safe.name });
  }

  if (q === "people") {
    const directors = safe.director?.slice(0, 2).join(", ");
    const cast = safe.cast?.slice(0, 3).join(", ");
    if (directors || cast) {
      const people = directors && cast ? tr("Directed by {directors}, starring {cast}", { directors, cast }) : directors ? tr("Directed by {directors}", { directors }) : tr("Starring {cast}", { cast: cast ?? "" });
      return tr("{name}: {people}.", { name: safe.name, people });
    }
    return tr("The catalog lists no cast or director credits for {name} yet.", { name: safe.name });
  }

  if (q === "next_episode") {
    if (!safe.nextEpisode) {
      return safe.kind === "movie"
        ? tr("{name} is a standalone film, not an episodic series.", { name: safe.name })
        : tr("No upcoming episode is listed for {name}.", { name: safe.name });
    }
    const head = epHeading(safe.nextEpisode);
    if (safe.nextEpisode.overview) return clampSentence(tr("Up next on {name} is {episode}: {text}", { name: safe.name, episode: head, text: safe.nextEpisode.overview }));
    return tr("Up next on {name} is {episode}.", { name: safe.name, episode: head });
  }

  if (q === "catchup") {
    if (safe.lastWatched) {
      const head = epHeading(safe.lastWatched);
      const next = safe.nextEpisode ? ` ${tr("Up next: {episode}.", { episode: safe.nextEpisode.label })}` : "";
      if (safe.lastWatched.overview) {
        return `${told(`${safe.name} (${head})`, safe.lastWatched.overview, next ? 112 : 136)}${next}`;
      }
      return `${tr("You reached {episode} of {name}.", { episode: head, name: safe.name })}${next}`;
    }
    if (safe.spoilerMode === "hide" && safe.nextEpisode?.unwatched) {
      return tr("You haven't started {name} yet (up next: {episode}); plot details stay hidden.", { name: safe.name, episode: epHeading(safe.nextEpisode) });
    }
    if (safe.description) return told(safe.name, safe.description);
    return tr("No recap is on file yet for {name}.", { name: safe.name });
  }

  // "about"
  if (safe.description) return told(safe.name, safe.description);
  const meta = [safe.year, safe.genres?.slice(0, 2).join(", "), safe.rating && `${score(safe.rating)}/10`].filter(Boolean).join(" · ");
  return meta ? tr("{name} ({facts}) — no synopsis in the catalog yet.", { name: safe.name, facts: meta }) : tr("No synopsis in the catalog yet for {name}.", { name: safe.name });
}

export async function answerTitleQuestion(
  q: TitleQuestionKind,
  raw: FocusedTitleContext,
  opts: { geminiKey?: string; fetch?: typeof fetch },
): Promise<Answer> {
  const result = toResult(raw);

  // Hard gate before any model call: asking directly about an unwatched next episode while Spoilers is Blur or Hide.
  if (q === "next_episode" && raw.nextEpisode?.unwatched && raw.spoilerMode !== "off") {
    const head = epHeading(raw.nextEpisode);
    const reply =
      raw.spoilerMode === "hide"
        ? tr("Up next on {name} is {episode} — plot hidden while Spoiler protection is on Hide.", { name: raw.name, episode: head })
        : tr("Up next on {name} is {episode}. Spoiler protection is on Blur, so I'll keep its plot under wraps.", { name: raw.name, episode: head });
    return { reply, action: "title_info", query: raw.name, results: [result] };
  }

  // Catch-up with no watched episodes under Hide never leaks premise/episode spoilers through a model.
  if (q === "catchup" && !raw.lastWatched && raw.nextEpisode?.unwatched && raw.spoilerMode === "hide") {
    return {
      reply: localTitleReply(q, sanitizeTitleContext(raw)),
      action: "title_info",
      query: raw.name,
      results: [result],
    };
  }

  const safe = sanitizeTitleContext(raw);

  if (opts.geminiKey) {
    const facts = [
      `Title: ${safe.name}${safe.year ? ` (${safe.year})` : ""} [${safe.kind}]`,
      safe.rating ? `Rating: ${safe.rating}/10` : "",
      safe.runtime ? `Runtime: ${safe.runtime}` : "",
      safe.genres?.length ? `Genres: ${safe.genres.join(", ")}` : "",
      safe.director?.length ? `Director: ${safe.director.slice(0, 2).join(", ")}` : "",
      safe.cast?.length ? `Cast: ${safe.cast.slice(0, 5).join(", ")}` : "",
      safe.description ? `Premise: ${safe.description}` : "",
      safe.lastWatched
        ? `Last watched: ${epHeading(safe.lastWatched)}${safe.lastWatched.overview ? ` — ${safe.lastWatched.overview}` : ""}`
        : "",
      safe.nextEpisode
        ? `Up next: ${epHeading(safe.nextEpisode)}${safe.nextEpisode.overview ? ` — ${safe.nextEpisode.overview}` : ""}`
        : "",
      safe.spoilerMode !== "off" ? "Spoiler rule: NEVER reveal unwatched plot twists or endings." : "",
    ]
      .filter(Boolean)
      .join("\n");

    const askLabel: Record<TitleQuestionKind, string> = {
      about: "Explain what this title is about without spoiling endings.",
      worth: "Give a sharp verdict on whether it is worth watching using its rating and genres.",
      people: "Say who directed and stars in it.",
      catchup: "Catch the viewer up on where they are so far without spoiling unwatched episodes.",
      next_episode: "Briefly preview what the next episode is about.",
    };

    const part = await firstPart(
      GEMINI_FALLBACK_MODELS,
      opts.geminiKey,
      {
        contents: [
          {
            parts: [
              {
                text: `You are the Secretary Bird, a witty, aristocratic TV butler. Use ONLY the catalog facts below.\n${facts}\nTask: ${askLabel[q]} Reply in 1 plain-text sentence (no Markdown, under 135 chars).${inTheirLanguage()}`,
              },
            ],
          },
        ],
      },
      opts.fetch ?? fetch,
    );
    const text = part?.text?.trim();
    if (text) return { reply: text, action: "title_info", query: safe.name, results: [result] };
  }

  return {
    reply: localTitleReply(q, safe),
    action: "title_info",
    query: safe.name,
    results: [result],
  };
}
