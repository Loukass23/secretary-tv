// Ask Nest's answers: a prompt goes to reminders, something to watch, the weather, the lights, then Gemini, then a canned
// briefing. The effects come from the caller (the TV: local reminders, SmartThings straight from the TV), so every answer
// can be tried without one.
import { currentLang, tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import {
  buildGeminiContents,
  lastResultsTurn,
  parseOrdinalFollowUp,
  parsePronounTitleFollowUp,
  resolveOrdinalFollowUp,
  runOfflineFollowUp,
  type TurnHistoryItem,
} from "./followup.ts";
import { firstPart, GEMINI_FALLBACK_MODELS, inTheirLanguage } from "./gemini.ts";
import { parseWatchIntent, type WatchIntent } from "./intent.ts";
import { type LibraryEffects, parseLibraryIntent, runLibraryIntent } from "./library-intent.ts";
import { dueLabel, parseDueTime, type ParsedReminder, parseReminder } from "./reminder.ts";
import { parseRoutine, runRoutine } from "./routine.ts";
import { INTENT_RESPONSE_SCHEMA, validateStructuredIntent } from "./schema.ts";
import { answerTitleQuestion, type FocusedTitleContext, parseTitleQuestion } from "./title-qa.ts";
import type { SearchResult } from "./types.ts";
import { firstOf, type Heard, vocabulary } from "./vocabulary.ts";
import { glyphLabel, isWetGlyph, type Weather, type WeatherGlyph } from "./weather.ts";

export type AskAction =
  | "reminder_added"
  | "domotics_updated"
  | "briefing"
  | "watch"
  | "weather"
  | "title_info"
  | "resume"
  | "mylist_updated";

export type LightsCommand = { scene: "cinema" | "warm" | "off" | "music" } | { level: number };
/** Secretary's four moods, by key. */
export type MoodKey = "cinema" | "music" | "dining" | "off";

/** A mood when the caller has them, else its lights command: one definition of "cinema" for the moods and for Ask. */
export const moodOrLights = (fx: Pick<Effects, "lights" | "mood">, key: MoodKey, cmd: LightsCommand): Promise<unknown> =>
  fx.mood ? fx.mood(key) : fx.lights(cmd);

export interface Effects extends LibraryEffects {
  addReminder(text: string, due?: string, dueAt?: number): unknown;
  /** Open reminders' text, for the briefing. */
  openReminders(): string[];
  lights(cmd: LightsCommand): Promise<unknown>;
  /**
   * Sets one of the viewer's moods (Secretary's moods.ts: lights, light effects, picture mode, sound system, as set in
   * Settings › SmartThings). Absent, the prompts that name one run the plain lights command instead.
   */
  mood?(key: MoodKey): Promise<unknown>;
  /** Lights on now, for the canned briefing; absent leaves them out. */
  lightsOn?(): number;
  /** Finds titles for a watch prompt (search or browse); without it such prompts fall through to the briefing. */
  find?(intent: WatchIntent): Promise<SearchResult[]>;
  /** The title currently focused on screen (or last focused before opening the assistant), with spoiler state. */
  focusedTitle?(): Promise<FocusedTitleContext | null>;
  /** When the title page on screen was opened, epoch ms; undefined on any other screen. */
  titleOpenedAt?(): number | undefined;
  /** The forecast here; without it weather prompts go to Gemini like any other. */
  weather?(): Promise<Weather | null>;
  /** Recent conversation turns (oldest to newest), passed to Gemini and ordinal follow-ups. */
  history?: readonly TurnHistoryItem[];
  /** Clock for relative due times ("in 20 minutes", "tomorrow at 8"); defaults to `new Date()`. */
  now?(): Date;
  geminiKey?: string;
  fetch?: typeof fetch;
}

export interface Answer {
  reply: string;
  action: AskAction;
  /** For "watch": what was searched or browsed, and the titles Nest shows next to the assistant. */
  query?: string;
  results?: SearchResult[];
}

const KIND_LABEL = { movie: "films", series: "series", anime: "anime" } as const;

/** What a watch prompt searched or browsed, in words for the TV ("comedy films", "“dune”"). */
export function describeIntent(intent: WatchIntent): string {
  if (intent.term) return tr("“{query}”", { query: intent.term });
  const kind = intent.kind ? tr(`${KIND_LABEL[intent.kind]} [picks]`) : tr("films and series");
  return intent.genre ? tr("{genre} {kind}", { genre: tr(`${intent.genre} [picks]`).toLowerCase(), kind }) : tr("top {kind}", { kind });
}

/** What is said over the titles a watch prompt found, or for want of any. */
export function foundReply(intent: WatchIntent, found: boolean): string {
  const query = describeIntent(intent);
  if (intent.term) return found ? tr("Here is what I found for {query}.", { query }) : tr("I couldn't find anything for {query}.", { query });
  return found ? tr("Here are {query} worth a look.", { query }) : tr("I couldn't find anything for {query}. [picks]", { query });
}

/** What the weather and the lights are asked for with. */
export interface AskWords {
  hear(prompt: string): Heard;
  weather: RegExp;
  /** Asks whether it gets wet: the umbrella, rain, snow. */
  wet: RegExp;
  tomorrow: RegExp;
  dayAfter?: RegExp;
  tonight: RegExp;
  music: RegExp;
  lights: RegExp;
  /** Of a prompt about the lights: which scene, else the level, else they come on warm. */
  cinema: RegExp;
  off: RegExp;
  percent: RegExp;
}

export const ASK_EN: AskWords = {
  hear: (prompt) => ({ flat: prompt.toLowerCase(), said: prompt }),
  weather:
    /\b(?:weather|forecast|temperature|rain(?:ing|y)?|umbrella|snow(?:ing)?|sunny|cold|warm) (?:outside|today|tonight|tomorrow|later)\b|\b(?:weather|forecast|umbrella)\b/,
  wet: /\b(?:umbrella|rain(?:ing|y)?|snow(?:ing)?|storm|wet)\b/,
  tomorrow: /\btomorrow\b/,
  tonight: /\b(?:tonight|later|this evening)\b/,
  music: /\bmusic mode\b/,
  lights: /\b(?:lights?|lamps?|cinema|movie mode|dim|bright(?:er|en)?)\b/,
  cinema: /cinema|movie mode/,
  off: /off/,
  percent: /(\d{1,3})\s*%/,
};

/** Whether `prompt` has one of these words, in a language of the page. */
const asks = (prompt: string, what: Exclude<keyof AskWords, "hear">): boolean =>
  vocabulary("ask", ASK_EN, prompt).some((w) => w[what]?.test(w.hear(prompt).flat));

const inPlace = (w: Weather) => (w.place ? tr(" in {place}", { place: w.place }) : "");
const skyNow = (w: Weather) => tr(`${w.label} [sky]`).toLowerCase();
const skyOf = (g: WeatherGlyph) => tr(`${glyphLabel(g)} [sky]`);

/** "It's 18° and partly cloudy in Berlin, 21° at the warmest and 9° at night." */
export function sayWeather(w: Weather): string {
  const today = w.days?.[0];
  const range = today ? tr(", {max}° at the warmest and {min}° at night", { max: today.maxC, min: today.minC }) : "";
  return tr("It's {temp}° and {sky}{where}{range}.", { temp: w.tempC, sky: skyNow(w), where: inPlace(w), range });
}

/** Tomorrow's forecast line from `w.days[1]` (or the day after's), or null when the daily forecast is absent. */
export function sayTomorrowWeather(w: Weather, ahead: 1 | 2 = 1): string | null {
  const day = w.days?.[ahead];
  if (!day) return null;
  const said = { where: inPlace(w), sky: skyOf(day.glyph), max: day.maxC, min: day.minC };
  return ahead === 2
    ? tr("The day after tomorrow{where}: {sky}, {max}° at the warmest and {min}° at night.", said)
    : tr("Tomorrow{where}: {sky}, {max}° at the warmest and {min}° at night.", said);
}

/** Answers a weather prompt by the horizon asked about (umbrella/rain, tomorrow, tonight, or right now). */
export function sayWeatherForPrompt(w: Weather, prompt: string): string {
  const where = inPlace(w);
  if (asks(prompt, "dayAfter")) return sayTomorrowWeather(w, 2) ?? sayWeather(w);

  if (asks(prompt, "wet")) {
    const tom = w.days?.[1];
    if (tom && asks(prompt, "tomorrow")) {
      const said = { where, sky: skyOf(tom.glyph), max: tom.maxC, min: tom.minC };
      return isWetGlyph(tom.glyph)
        ? tr("Take an umbrella tomorrow{where}: {sky}, {max}° at the warmest and {min}° at night.", said)
        : tr("No umbrella needed tomorrow{where}: {sky}, up to {max}°.", said);
    }
    if (isWetGlyph(w.glyph)) {
      return tr("Yes, take an umbrella: it's {temp}° with {sky}{where} right now.", { temp: w.tempC, sky: skyNow(w), where });
    }
    const wet = w.hours?.find((h) => isWetGlyph(h.glyph));
    if (wet) {
      return tr("Take an umbrella: {sky} expected around {hour}:00{where} ({temp}°).", { sky: skyOf(wet.glyph), hour: wet.hour, where, temp: wet.tempC });
    }
    if (w.hours?.length) {
      return tr("No umbrella needed: {sky} now ({temp}°){where} and dry for the next few hours.", { sky: skyNow(w), temp: w.tempC, where });
    }
    return sayWeather(w);
  }

  if (asks(prompt, "tomorrow")) {
    return sayTomorrowWeather(w) ?? sayWeather(w);
  }

  if (w.hours?.length && asks(prompt, "tonight")) {
    const wet = w.hours.find((h) => isWetGlyph(h.glyph));
    return tr("Tonight{where}: {sky}, down to {temp}° over the next few hours.", {
      where,
      sky: skyOf((wet ?? w.hours[w.hours.length - 1]).glyph),
      temp: Math.min(...w.hours.map((h) => h.tempC)),
    });
  }

  return sayWeather(w);
}

/** What is said once the lights did as told. */
function lightsReply(cmd: LightsCommand): string {
  if ("level" in cmd) return tr("Adjusted lights to {level}%.", { level: cmd.level });
  if (cmd.scene === "cinema") return tr("🦅 Cinema mode: the lights go down and the glare is eliminated.");
  if (cmd.scene === "off") return tr("🦅 All territory lights extinguished.");
  if (cmd.scene === "music") return tr("🎵 Music mode: the sound system is on and the room is warm.");
  return tr("Set SmartThings lights to Warm 70%.");
}

/** The lights command in a prompt about them: "cinema mode", "dim lights to 20%", "turn off lights"; warm when it says no more. */
const lightsAsked = (prompt: string): LightsCommand | null =>
  firstOf(vocabulary("ask", ASK_EN, prompt), (w): LightsCommand | null => {
    const p = w.hear(prompt).flat;
    if (!w.lights.test(p)) return null;
    if (w.cinema.test(p)) return { scene: "cinema" };
    if (w.off.test(p)) return { scene: "off" };
    const level = p.match(w.percent)?.[1];
    return level === undefined ? { scene: "warm" } : { level: Math.max(0, Math.min(100, Number(level))) };
  });

function reminderReply({ text, due, dueAt }: ParsedReminder, now: Date): string {
  const when = due ? ` (${dueLabel({ due, dueAt }, now)})` : "";
  return tr("Added to your Secretary Nest reminders: “{what}”{when}.", { what: text, when });
}

export async function route(prompt: string, fx: Effects): Promise<Answer> {
  const clean = prompt.trim();
  const now = fx.now ? fx.now() : new Date();

  // 1. Check for reminder intent: "remind me to <task> [in 20 minutes | tomorrow at 8 | at 18:00]" or "add reminder <task>"
  const rem = parseReminder(clean, now);
  if (rem) {
    await fx.addReminder(rem.text, rem.due, rem.dueAt);
    return {
      reply: reminderReply(rem, now),
      action: "reminder_added",
    };
  }

  // 1b. Multi-effect routines: "goodnight", "movie night", "good morning".
  const routine = parseRoutine(clean, now);
  if (routine) return runRoutine(routine, fx);

  // 1b2. Ordinal follow-ups ("the second one", "play the first one") resolve locally from the latest watch turn.
  const ord = parseOrdinalFollowUp(clean);
  if (ord) {
    const picked = resolveOrdinalFollowUp(ord, fx.history);
    if (picked) return picked;
  }

  // 1c. Questions about the focused title: "what's this about?", "is it any good?", "catch me up".
  // When a recent turn showed titles and the viewer asks about "it"/"that" rather than "this", defer to turn history.
  // French has one word for both ("ça"): there it is the title whose page was opened since.
  const shown = lastResultsTurn(fx.history);
  const openedSince = currentLang() === "fr" && (fx.titleOpenedAt?.() ?? 0) > (shown?.at ?? Infinity);
  const deferPronounToHistory = Boolean(shown && !openedSince && parsePronounTitleFollowUp(clean));
  const titleQ = fx.focusedTitle && !deferPronounToHistory ? parseTitleQuestion(clean) : null;
  if (titleQ && fx.focusedTitle) {
    const ctx = await fx.focusedTitle().catch(() => null);
    if (!ctx) {
      return {
        reply: tr("Highlight a film or show on the home row first, then ask me about it."),
        action: "title_info",
      };
    }
    return answerTitleQuestion(titleQ, ctx, { geminiKey: fx.geminiKey, fetch: fx.fetch });
  }

  // 1d. Continue Watching and My List ("what was I watching?", "resume Severance", "show my list", "add this to My List").
  const lib = parseLibraryIntent(clean);
  if (lib) {
    const answered = await runLibraryIntent(lib, fx);
    if (answered) return answered;
    // "resume <title>" for a title not in progress falls back to a catalog search when `find` is wired.
    if (lib.kind === "resume_named" && fx.find) {
      const query = describeIntent({ term: lib.term });
      const results = await fx.find({ term: lib.term }).catch(() => [] as SearchResult[]);
      return {
        reply: foundReply({ term: lib.term }, results.length > 0),
        action: "watch",
        query,
        results,
      };
    }
  }

  // 2. Something to watch: "show me a comedy", "play dune", "something for tonight".
  const watch = fx.find ? parseWatchIntent(clean) : null;
  if (watch && fx.find) {
    const query = describeIntent(watch);
    let results: SearchResult[] = [];
    try {
      results = await fx.find(watch);
    } catch {
      // The catalogs are down; say so below.
    }
    return { reply: foundReply(watch, results.length > 0), action: "watch", query, results };
  }

  // 3. The weather, from the forecast the caller already has: no Gemini call.
  if (fx.weather && asks(clean, "weather")) {
    const w = await fx.weather().catch(() => null);
    if (w) return { reply: sayWeatherForPrompt(w, clean), action: "weather" };
  }

  // Music mode: the sound system and a warm room. Cinema never starts the sound system.
  if (asks(clean, "music")) {
    await moodOrLights(fx, "music", { scene: "music" });
    return { reply: lightsReply({ scene: "music" }), action: "domotics_updated" };
  }

  // 4. The lights: "cinema mode", "dim lights to 20%", "turn off lights", "turn on lights".
  const cmd = lightsAsked(clean);
  if (cmd) {
    if ("scene" in cmd && cmd.scene === "cinema") await moodOrLights(fx, "cinema", cmd);
    else await fx.lights(cmd);
    return { reply: lightsReply(cmd), action: "domotics_updated" };
  }

  // 5. Structured Gemini intent routing (JSON + responseSchema) when no local rule matched, before any free-text call.
  const open = fx.openReminders();
  if (fx.geminiKey) {
    const f = fx.fetch ?? fetch;
    const w = fx.weather ? await fx.weather().catch(() => null) : null;
    const persona = `You are the Secretary Bird (Sagittarius serpentarius), an aristocratic, razor-sharp, slightly bad-tempered avian butler presiding over the user's Secretary TV. Active reminders: ${open.join("; ") || "none"}.${w ? ` Weather: ${sayWeather(w)}` : ""}`;
    const structuredPart = await firstPart(
      GEMINI_FALLBACK_MODELS,
      fx.geminiKey,
      {
        contents: buildGeminiContents(
          fx.history,
          `${persona}\nClassify this viewer request as JSON (intent: watch, reminder, lights, weather, or chat), using any earlier conversation turns for follow-ups like "something lighter" or "who's in it?". Include a 1-sentence plain-text reply (under 140 chars, no Markdown) in \`reply\`.${inTheirLanguage("Keep `term`, `reminderText` and `due` in the viewer's own words and `genre` in English. Write `reply`")} Request: ${clean}`,
        ),
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: INTENT_RESPONSE_SCHEMA,
        },
      },
      f,
    );

    const parsed = validateStructuredIntent(structuredPart?.text);
    if (parsed) {
      if (parsed.intent === "watch" && fx.find) {
        const watch: WatchIntent = { term: parsed.term, kind: parsed.kind, genre: parsed.genre };
        const query = describeIntent(watch);
        const results = await fx.find(watch).catch(() => [] as SearchResult[]);
        const reply = results.length
          ? parsed.reply || foundReply(watch, true)
          : foundReply(watch, false);
        return { reply, action: "watch", query, results };
      }
      if (parsed.intent === "reminder") {
        const dueAt = parsed.due ? parseDueTime(parsed.due, now) : undefined;
        await fx.addReminder(parsed.reminderText, parsed.due, dueAt);
        return {
          reply: parsed.reply || reminderReply({ text: parsed.reminderText, due: parsed.due, dueAt }, now),
          action: "reminder_added",
        };
      }
      if (parsed.intent === "lights") {
        await fx.lights(parsed.command);
        return { reply: parsed.reply || lightsReply(parsed.command), action: "domotics_updated" };
      }
      if (parsed.intent === "weather" && w) {
        return { reply: sayWeatherForPrompt(w, clean), action: "weather" };
      }
      if (parsed.intent === "chat") {
        if (parsed.reply) return { reply: parsed.reply, action: "briefing" };
        const freePart = await firstPart(
          GEMINI_FALLBACK_MODELS,
          fx.geminiKey,
          {
            contents: buildGeminiContents(
              fx.history,
              `${persona} Reply in 1 witty, imperious sentence (under 140 chars, no Markdown) for a TV screen${currentLang() === "fr" ? ", in French, saying \"vous\"" : ""}: ${clean}`,
            ),
          },
          f,
        );
        const freeText = freePart?.text?.trim();
        if (freeText) return { reply: freeText, action: "briefing" };
      }
    }
  }

  const offline = await runOfflineFollowUp(clean, fx);
  if (offline) return offline;

  const lightsOn = fx.lightsOn?.();
  const lamps = lightsOn === undefined ? "" : trn(lightsOn, ", {n} lamp lit", ", {n} lamps lit");
  const reply = trn(
    open.length,
    "🪶 Secretary Briefing: {n} pending task on my quill{lamps}. Dictate “Remind me to ... at 20:00” or “Cinema mode” before I lose my temper.",
    "🪶 Secretary Briefing: {n} pending tasks on my quill{lamps}. Dictate “Remind me to ... at 20:00” or “Cinema mode” before I lose my temper.",
    { lamps },
  );
  return { reply, action: "briefing" };
}
