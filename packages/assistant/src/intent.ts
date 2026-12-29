// "Show me a comedy", "play dune", "something for tonight": prompts that ask for something to watch.
// Pure so it can be tested; route() turns the intent into a search or a browse of the top catalogs.
import type { CatalogKind } from "./types.ts";
import { ending, firstOf, type Heard, tidy, vocabulary, without } from "./vocabulary.ts";

export interface WatchIntent {
  /** A title or words to search for; absent when the prompt only names a kind or genre. */
  term?: string;
  kind?: CatalogKind;
  /** A Cinemeta / Kitsu genre name. */
  genre?: string;
}

/** The words a language asks for something to watch with. What a match goes on with is always its last group. */
export interface WatchWords {
  hear(prompt: string): Heard;
  /** "Show me", "play", "something", and what follows. */
  lead: RegExp;
  /** "What should I watch", and what follows. */
  browse: RegExp;
  /** An article alone ("une série drôle"): a request when only a kind or a genre follows, and no title. */
  bare?: RegExp;
  genres: readonly (readonly [RegExp, string])[];
  kinds: readonly (readonly [RegExp, CatalogKind])[];
  /** Words that say "anything", not what to search for. */
  filler: RegExp;
  /** What another handler answers. */
  others: RegExp;
  /** In a prompt that names nothing, what still asks to browse: "play" alone does not. */
  open: RegExp;
  /** "Something", which before one of `unlike` ("lighter") is about the titles shown before. */
  choosing: RegExp;
  unlike: RegExp;
  /** "The movie", "the series": no part of a title. */
  named: RegExp;
}

export const WATCH_EN: WatchWords = {
  hear(prompt) {
    const text = prompt.trim().toLowerCase().replace(/[?!.]+$/, "").replace(/[“”"]/g, "");
    return { flat: text, said: text };
  },
  lead: /^(?:(?:can|could|would) you\s+|please\s+|hey\s+nest,?\s+|nest,?\s+)*(?:show(?: me)?|find(?: me)?|search(?: for)?|look(?:ing)? for|play|watch|put on|i(?:\s+(?:want|wanna|would like)|'d like) to (?:watch|see)|recommend(?: me)?|suggest(?: me)?|give me|any|anything|something)\b\s*(.*)$/,
  browse: /^(?:what should i watch|what(?:'s| is) (?:good|popular|trending)|what(?:'s| is) on(?=\s+(?:tv|tonight|today|now)\b|$)|something to watch|anything to watch)\b(.*)$/,
  genres: [
    [/\b(?:comed(?:y|ies)|funny)\b/, "Comedy"],
    [/\baction\b/, "Action"],
    [/\b(?:horror|scary)\b/, "Horror"],
    [/\bthrillers?\b/, "Thriller"],
    [/\bdramas?\b/, "Drama"],
    [/\b(?:romance|romantic|rom-?com)\b/, "Romance"],
    [/\b(?:sci-?fi|science fiction)\b/, "Sci-Fi"],
    [/\bfantasy\b/, "Fantasy"],
    [/\b(?:animation|animated|cartoons?)\b/, "Animation"],
    [/\bdocumentar(?:y|ies)\b/, "Documentary"],
    [/\bcrime\b/, "Crime"],
    [/\bmyster(?:y|ies)\b/, "Mystery"],
    [/\b(?:family|kids)\b/, "Family"],
    [/\badventures?\b/, "Adventure"],
    [/\bwar\b/, "War"],
    [/\bwesterns?\b/, "Western"],
  ],
  kinds: [
    [/\banime\b/, "anime"],
    [/\b(?:series|shows?|tv|episodes?|serials?)\b/, "series"],
    [/\b(?:movies?|films?|cinema)\b/, "movie"],
  ],
  filler: /\b(?:me|us|a|an|the|some|something|anything|good|great|nice|new|popular|trending|top|best|tonight|today|now|right|to|watch|for|my|home|please|i|can|could|like|one|ones|kind|of|in|on|with|that|is|are|this|week|highest|rated|rating|play|show|find)\b/g,
  others: /\b(?:lights?|lamps?|reminders?|tasks?|mode|scene|briefing|summary|news|update|weather|forecast)\b/,
  open: /something|anything|what should|what(?:'s| is)|watch|tonight/,
  choosing: /^(?:any|anything|something)\b/,
  unlike:
    /^(?:lighter|darker|funnier|scarier|spookier|tenser|grittier|shorter|longer|older|newer|calmer|cozier|faster|slower|better|different|else|similar|like\s+(?:that|it|this)|(?:more|less)\s+.+)$/,
  named: /\b(?:the )?(?:movie|film|series|show|anime)\b/g,
};

function readWatch(prompt: string, w: WatchWords): WatchIntent | null {
  const heard = w.hear(prompt);
  const led = heard.flat.match(w.browse) ?? heard.flat.match(w.lead);
  const m = led ?? (w.bare && heard.flat.match(w.bare));
  if (!m) return null;
  let rest = m[1].trim();
  // Lights and reminders have their own handlers ("show me the lights", "find my reminders"), and the briefing and
  // the weather are not titles ("give me a briefing", "show me the forecast").
  if (w.others.test(rest)) return null;

  const take = <T>(from: readonly (readonly [RegExp, T])[]): T | undefined => {
    const hit = from.find(([re]) => re.test(rest));
    if (hit) rest = rest.replace(hit[0], " ");
    return hit?.[1];
  };
  // The genre first: French has a kind inside one ("dessin animé").
  const genre = take(w.genres);
  const kind = take(w.kinds);
  const term = tidy(rest.replace(w.filler, " "));
  if (!led && (term || !(kind || genre))) return null;
  // A bare verb ("play", "show me") with nothing else is not a request to browse.
  if (!term && !kind && !genre && !w.open.test(m[0])) return null;
  if (!term) return { kind, genre };
  // Comparative follow-ups ("something lighter", "something less violent", "something like that") need turn history, not a literal title search.
  if (!kind && !genre && w.choosing.test(m[0]) && w.unlike.test(term)) return null;
  // Searches keep the words as typed, minus "the movie" / "the series".
  return { term: tidy(without(ending(heard, m[1]), w.named).said) || term, kind };
}

export const parseWatchIntent = (prompt: string): WatchIntent | null => firstOf(vocabulary("watch", WATCH_EN, prompt), (w) => readWatch(prompt, w));

/** The catalogs' own name of a genre a French page may hear in French ("comédie"); undefined for one no table knows. */
export function genreNamed(word: string): string | undefined {
  const [first] = vocabulary("watch", WATCH_EN);
  return first === WATCH_EN ? undefined : first.genres.find(([re]) => re.test(first.hear(word).flat))?.[1];
}
