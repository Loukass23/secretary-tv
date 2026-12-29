// Voice intents for Continue Watching and My List ("what was I watching?", "resume Severance", "show my list",
// "add this to My List"), answered locally before any catalog search or model call.
import { tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import type { Answer } from "./route.ts";
import type { SearchResult } from "./types.ts";
import { ending, firstOf, type Heard, hearEnglish, tidy, vocabulary, without } from "./vocabulary.ts";

export type LibraryIntent =
  | { kind: "continue_list" }
  | { kind: "resume_named"; term: string }
  | { kind: "show_mylist" }
  | { kind: "set_mylist"; wantSaved: boolean };

export interface LibraryWords {
  hear(prompt: string): Heard;
  watching: RegExp;
  showList: RegExp;
  add: RegExp;
  remove: RegExp;
  /** "Resume", with the title as its last group. */
  resume: RegExp;
  /** "The movie", "the series": no part of a title. */
  named: RegExp;
}

export const LIBRARY_EN: LibraryWords = {
  hear: (prompt) => hearEnglish(prompt, /^(?:hey\s+nest,?\s+|nest,?\s+|please\s+|(?:can|could)\s+you\s+)/),
  watching: /^(?:continue\s+watching|what\s+(?:was\s+i|am\s+i)\s+watching|pick\s+up\s+where\s+i\s+left\s+off|resume(?:\s+watching)?)$/,
  showList: /^(?:(?:show|open|view)(?:\s+me)?\s+my\s+list|what(?:'s| is)\s+(?:on|in)\s+my\s+list|my\s+list)$/,
  add: /^(?:(?:add|save|put)\s+(?:this|it)\s+(?:to|in|on)\s+my\s+list|bookmark\s+(?:this|it))$/,
  remove: /^(?:(?:remove|delete|take)\s+(?:this|it)\s+(?:from|off)\s+my\s+list)$/,
  resume: /^(?:resume|continue(?:\s+watching)?)\s+(.+)$/,
  named: /\b(?:the )?(?:movie|film|series|show|anime)\b|[“”"]/g,
};

function readLibrary(prompt: string, w: LibraryWords): LibraryIntent | null {
  const heard = w.hear(prompt);
  const p = heard.flat;
  if (w.watching.test(p)) return { kind: "continue_list" };
  if (w.showList.test(p)) return { kind: "show_mylist" };
  if (w.add.test(p)) return { kind: "set_mylist", wantSaved: true };
  if (w.remove.test(p)) return { kind: "set_mylist", wantSaved: false };
  const m = p.match(w.resume);
  const term = m ? tidy(without(ending(heard, m[1]), w.named).said) : "";
  return term ? { kind: "resume_named", term } : null;
}

export const parseLibraryIntent = (prompt: string): LibraryIntent | null => firstOf(vocabulary("library", LIBRARY_EN, prompt), (w) => readLibrary(prompt, w));

/** Accents aside, as a remote seldom types them. */
const bare = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u2019/g, "'");

function matchByName(items: readonly SearchResult[], query: string): SearchResult | undefined {
  const q = bare(query);
  return (
    items.find((r) => bare(r.title.name) === q) ??
    items.find((r) => bare(r.title.name).startsWith(q)) ??
    items.find((r) => bare(r.title.name).includes(q))
  );
}

export interface LibraryEffects {
  continueWatching?(): Promise<SearchResult[]> | SearchResult[];
  myList?(): Promise<SearchResult[]> | SearchResult[];
  setMyList?(wantSaved: boolean): Promise<{ name: string; saved: boolean; item?: SearchResult } | null> | { name: string; saved: boolean; item?: SearchResult } | null;
}

export async function runLibraryIntent(intent: LibraryIntent, fx: LibraryEffects): Promise<Answer | null> {
  if (intent.kind === "continue_list") {
    if (!fx.continueWatching) return null;
    const results = await Promise.resolve(fx.continueWatching()).catch(() => []);
    return {
      reply: results.length
        ? trn(results.length, "Here is what you have in progress ({n} title).", "Here is what you have in progress ({n} titles).")
        : tr("Nothing is in Continue watching right now."),
      action: "watch",
      query: tr("Continue watching"),
      results,
    };
  }

  if (intent.kind === "show_mylist") {
    if (!fx.myList) return null;
    const results = await Promise.resolve(fx.myList()).catch(() => []);
    return {
      reply: results.length
        ? trn(results.length, "Here is your My List ({n} saved). [one]", "Here is your My List ({n} saved).")
        : tr("Your My List is empty right now."),
      action: "watch",
      query: tr("My List"),
      results,
    };
  }

  if (intent.kind === "set_mylist") {
    if (!fx.setMyList) return null;
    const out = await Promise.resolve(fx.setMyList(intent.wantSaved)).catch(() => null);
    if (!out) {
      return {
        reply: tr("Highlight a film or show first, then ask me to add it to My List."),
        action: "mylist_updated",
      };
    }
    const reply = intent.wantSaved
      ? tr("Saved “{name}” to My List.", { name: out.name })
      : tr("Removed “{name}” from My List.", { name: out.name });
    return {
      reply,
      action: "mylist_updated",
      query: out.name,
      ...(out.item ? { results: [out.item] } : {}),
    };
  }

  // "resume_named"
  if (fx.continueWatching) {
    const inProgress = await Promise.resolve(fx.continueWatching()).catch(() => []);
    const hit = matchByName(inProgress, intent.term);
    if (hit) {
      return {
        reply: tr("Resuming “{name}”.", { name: hit.title.name }),
        action: "resume",
        query: tr("“{query}”", { query: hit.title.name }),
        results: [hit],
      };
    }
  }
  return null;
}
