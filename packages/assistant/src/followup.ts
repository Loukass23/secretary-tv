// Conversational follow-ups ("the second one", "something lighter", "who's in it?"):
// 1. Ordinal picks resolve locally against the latest watch turn's results with zero model latency.
// 2. Multi-turn `contents` carries the last few turns (including shown titles) to Gemini's structured router.
// 3. Offline comparative/pronoun fallbacks keep follow-ups working even without a Gemini key.
import { tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import { describeIntent, foundReply, type Answer, type AskAction, type Effects } from "./route.ts";
import { localTitleReply, type TitleQuestionKind } from "./title-qa.ts";
import type { CatalogKind, SearchResult } from "./types.ts";
import { firstOf, type Heard, hearEnglish, vocabulary } from "./vocabulary.ts";

export const MAX_HISTORY_TURNS = 4;

export interface TurnHistoryItem {
  prompt: string;
  reply: string;
  action: AskAction | string;
  query?: string;
  results?: readonly SearchResult[];
  /** When it was answered, epoch ms. */
  at?: number;
}

export interface FollowUpWords {
  hear(prompt: string): Heard;
  /** "Play the second one": the verb that opens it, the place in words, or its number. */
  pick: RegExp;
  places: Readonly<Record<string, number | "last">>;
  /** Questions about "it", a title shown before. */
  people: RegExp;
  about: RegExp;
  worth: RegExp;
  /** "What about … instead", with one of `kinds`. */
  instead: RegExp;
  kinds: readonly (readonly [RegExp, CatalogKind])[];
  /** "Lighter", "darker": the genre they lean to. */
  moods: readonly (readonly [RegExp, string])[];
}

export const FOLLOW_UP_EN: FollowUpWords = {
  hear: hearEnglish,
  pick: /^(?:(play|open|watch|put on)\s+|(?:pick|choose|show(?:\s+me)?)\s+)?(?:the\s+)?(?:(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|last)|(?:number|no\.?)\s*([1-8]))(?:\s+(?:one|title|movie|film|show|series|anime|pick|option))?$/,
  places: { first: 0, "1st": 0, second: 1, "2nd": 1, third: 2, "3rd": 2, fourth: 3, "4th": 3, fifth: 4, "5th": 4, last: "last" },
  people: /^(?:who(?:'s| is| stars| acts)\s+in\s+(?:it|that|that one)|who\s+(?:directed|made)\s+(?:it|that|that one))$/,
  about: /^(?:what(?:'s| is)\s+(?:it|that|that one)\s+about|tell\s+me\s+(?:more\s+)?about\s+(?:it|that|that one))$/,
  worth: /^(?:is\s+it\s+(?:any\s+)?good|is\s+it\s+worth\s+(?:watching|it|a\s+watch)|how\s+is\s+it\s+rated)$/,
  instead: /\b(?:what about|how about|instead|make it|switch to)\b/,
  kinds: [
    [/\banime\b/, "anime"],
    [/\b(?:series|shows?|tv)\b/, "series"],
    [/\b(?:movies?|films?)\b/, "movie"],
  ],
  moods: [
    [/\b(?:lighter|funnier|more cheerful|more upbeat|less serious|less heavy)\b/, "Comedy"],
    [/\b(?:darker|grittier|tenser|more suspenseful|more serious)\b/, "Thriller"],
    [/\b(?:scarier|spookier|creepier)\b/, "Horror"],
    [/\b(?:calmer|cozier|gentler|for kids|family)\b/, "Family"],
  ],
};

export interface OrdinalPick {
  /** Zero-based index, or "last". */
  at: number | "last";
  /** True when the viewer asked to open/play it rather than merely select it. */
  open: boolean;
}

export const parseOrdinalFollowUp = (prompt: string): OrdinalPick | null =>
  firstOf(vocabulary("followUp", FOLLOW_UP_EN, prompt), (w) => {
    const m = w.hear(prompt).flat.match(w.pick);
    const at = m?.[2] !== undefined ? w.places[m[2]] : m?.[3] ? Number(m[3]) - 1 : undefined;
    return at === undefined ? null : { at, open: Boolean(m?.[1]) };
  });

/** Most recent turn in `history` that carried `results`. */
export function lastResultsTurn(history: readonly TurnHistoryItem[] | undefined): TurnHistoryItem | undefined {
  if (!history?.length) return undefined;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].results?.length) return history[i];
  }
  return undefined;
}

export function resolveOrdinalFollowUp(
  pick: OrdinalPick,
  history: readonly TurnHistoryItem[] | undefined,
): Answer | null {
  const prev = lastResultsTurn(history);
  if (!prev?.results?.length) return null;
  const idx = pick.at === "last" ? prev.results.length - 1 : pick.at;
  const chosen = prev.results[idx];
  if (!chosen) {
    return {
      reply: trn(prev.results.length, "I only showed {n} title just now.", "I only showed {n} titles just now."),
      action: "briefing",
    };
  }
  const query = tr("“{query}”", { query: chosen.title.name });
  const title = `${query}${chosen.title.year ? ` (${chosen.title.year})` : ""}`;
  return {
    reply: pick.open
      ? tr("Opening {title}.", { title })
      : tr("Here is {title}.", { title }),
    action: pick.open ? "resume" : "watch",
    query,
    results: [chosen],
  };
}

/** Pronoun questions ("who's in it?", "what's it about?", "is it any good?") referring to a title in `history`. */
export const parsePronounTitleFollowUp = (prompt: string): TitleQuestionKind | null =>
  firstOf(vocabulary("followUp", FOLLOW_UP_EN, prompt), (w) => (["people", "about", "worth"] as const).find((q) => w[q].test(w.hear(prompt).flat)));

/** Offline comparative watch shift ("something lighter", "what about an anime instead?") when no Gemini key is set. */
export function parseComparativeWatch(
  prompt: string,
  prev: TurnHistoryItem | undefined,
): { kind?: CatalogKind; genre?: string } | null {
  const prevKind = prev?.results?.[0]?.type;
  return firstOf(vocabulary("followUp", FOLLOW_UP_EN, prompt), (w) => {
    const p = w.hear(prompt).flat;
    const kind = (w.instead.test(p) && w.kinds.find(([re]) => re.test(p))?.[1]) || prevKind;
    const genre = w.moods.find(([re]) => re.test(p))?.[1];
    if (genre) return { kind, genre };
    return kind !== prevKind && kind ? { kind } : null;
  });
}

/** Offline fallback for follow-ups when `geminiKey` is absent or Gemini fails. */
export async function runOfflineFollowUp(prompt: string, fx: Effects): Promise<Answer | null> {
  const prev = lastResultsTurn(fx.history);
  const pronounQ = prev ? parsePronounTitleFollowUp(prompt) : null;
  if (pronounQ && prev?.results?.[0]) {
    const hit = prev.results[0];
    return {
      reply: localTitleReply(pronounQ, {
        id: hit.title.id,
        kind: hit.type,
        name: hit.title.name,
        year: hit.title.year || undefined,
        rating: hit.title.rating || undefined,
        description: hit.title.description,
        spoilerMode: "off",
      }),
      action: "title_info",
      query: hit.title.name,
      results: [hit],
    };
  }

  const shift = fx.find ? parseComparativeWatch(prompt, prev) : null;
  if (shift && fx.find) {
    const query = describeIntent(shift);
    const results = await fx.find(shift).catch(() => [] as SearchResult[]);
    return {
      reply: foundReply(shift, results.length > 0),
      action: "watch",
      query,
      results,
    };
  }
  return null;
}

export interface GeminiMessage {
  role?: "user" | "model";
  parts: { text: string }[];
}

function formatModelTurn(t: TurnHistoryItem): string {
  if (!t.results?.length) return t.reply;
  const shown = t.results
    .slice(0, 4)
    .map((r, i) => {
      const meta = [r.type, r.title.year, r.title.rating && `${r.title.rating}/10`].filter(Boolean).join(", ");
      const desc = r.title.description ? ` — ${r.title.description.slice(0, 100)}` : "";
      return `${i + 1}. ${r.title.name}${meta ? ` (${meta})` : ""}${desc}`;
    })
    .join("; ");
  return `${t.reply} [Shown: ${shown}]`;
}

/** Builds Gemini `contents` with up to the last `MAX_HISTORY_TURNS` turns so follow-ups resolve in context. */
export function buildGeminiContents(
  history: readonly TurnHistoryItem[] | undefined,
  instruction: string,
): GeminiMessage[] {
  const recent = history?.slice(-MAX_HISTORY_TURNS) ?? [];
  if (!recent.length) {
    return [{ parts: [{ text: instruction }] }];
  }
  const out: GeminiMessage[] = [];
  for (const t of recent) {
    out.push({ role: "user", parts: [{ text: t.prompt }] });
    out.push({ role: "model", parts: [{ text: formatModelTurn(t) }] });
  }
  out.push({ role: "user", parts: [{ text: instruction }] });
  return out;
}
