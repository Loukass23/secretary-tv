// What the assistant understands in French: one table for each parser, in the shape of the English one beside it
// (vocabulary.ts). They are together here because they load together, and only where French is spoken. The patterns are
// matched on `flat`: lower case, no accents, a space for a hyphen, "'" for every apostrophe. "l'épisode" is "l'episode".
import type { HomeWords } from "@secretary/smartthings/src/home.ts";
import type { FollowUpWords } from "./followup.ts";
import type { WatchWords } from "./intent.ts";
import type { LibraryWords } from "./library-intent.ts";
import { atLocal, type ReminderWords } from "./reminder.ts";
import type { AskWords } from "./route.ts";
import type { RoutineWords } from "./routine.ts";
import type { TitleWords } from "./title-qa.ts";
import { hear, type Heard, type ThemeWords, type Vocabulary } from "./vocabulary.ts";

/** Says that a prompt has English in it, so that the English words are tried too. No word here is a French one. */
export const ENGLISH_IN_IT =
  /\b(?:the|what|what's|who|who's|how|show|play|watch|find|search|look(?:ing)?|put|turn|switch|set|remind|reminder|is|it|i'm|i'd|to|some|something|anything|any|good|goodnight|bedtime|movies?|lights?|lamps?|dim|bright|warm|weather|forecast|umbrella|rain(?:ing)?|snow|cold|resume|recommend|suggest|pick|choose|open|first|third|last|next|tell|add|save|remove|delete|my|catch|give|could|can|would|please|hey|make|theme|ripple|temperature|briefing)\b|^(?:cinema|music|dark|light|night|auto|eco|dynamic|natural|standard) mode$|^continue watching$/i;

/** "Dis Secretary, est-ce que tu peux", and "s'il te plaît" at the end. */
const BEFORE =
  /^(?:(?:dis|ok|hey|he|eh|salut)(?: moi)? (?:secretary|nest),? |(?:secretary|nest),? |(?:s'il (?:te|vous) plait|stp|svp),? |(?:est ce que )?(?:tu (?:peux|pourrais)|vous (?:pouvez|pourriez)) (?:me |nous )?|(?:peux|pourrais) tu (?:me |nous )?|(?:pouvez|pourriez) vous (?:me |nous )?|(?:j'aimerais|je voudrais|je veux) que tu (?:me |nous )?)+/;
const AFTER = /[, ]+(?:s'il (?:te|vous) plait|stp|svp|merci)$/;

function hearFrench(prompt: string): Heard {
  const h = hear(prompt);
  const from = h.flat.match(BEFORE)?.[0].length ?? 0;
  const to = h.flat.length - (h.flat.slice(from).match(AFTER)?.[0].length ?? 0);
  return { flat: h.flat.slice(from, to), said: h.said.slice(from, to) };
}

/** What is on screen, called by its kind. */
const THIS = "(?:ce (?:titre|film|dessin anime|documentaire|manga)|cette (?:serie|histoire)|cet (?:anime|episode))";
const re = (source: string, flags = "") => new RegExp(source, flags);
/** The whole prompt is one of these. */
const only = (...ways: string[]) => re(`^(?:${ways.join("|")})$`);

const KIND = "(?:films?|series?|feuilletons?|dessins? animes?|animes?|mangas?|emissions?|episodes?)";

const watch: WatchWords = {
  hear: hearFrench,
  lead: re(
    `^(?:${[
      "(?:montre[rz]?|affiche[rz]?|trouve[rz]?|cherche[rz]?|recherche[rz]?|lance[rz]?|joue[rz]?|lis|lire|mets|met|mettre|mettez|regarde[rz]?|voir|fais (?:moi )?voir|recommande[rz]?|conseille[rz]?|propose[rz]?|suggere[rz]?|donne[rz]?)(?: (?:moi|nous)(?!,))?",
      "je (?:veux|voudrais|souhaite|souhaiterais|cherche|vais)(?: (?:re)?(?:voir|garder|regarder))",
      "je cherche",
      "j'aimerais (?:bien )?(?:re)?(?:voir|regarder)",
      "j'ai envie (?:de |d')(?:(?:re)?(?:voir|regarder))?",
      "on (?:se )?(?:regarde|mate)",
      "quelque chose",
      "un truc",
      "n'importe quoi",
    ].join("|")})(?:(?<=[' ])|(?![a-z]))[ ,]*(.*)$`,
  ),
  browse: re(
    `^(?:${[
      "(?:que|quoi)(?: puis je| peut on| pouvons nous)? (?:regarder|voir|mater)",
      "qu'est ce (?:que je|que l'on|qu'on) (?:peut |peux |pourrait |pourrais )?(?:regarde(?:r|rait)?|voir|mate(?:r)?)",
      "(?:on|je) regarde quoi",
      "(?:qu'est ce qu'il y a|qu'y a t il|(?:il )?y a quoi)(?: de (?:bien|bon|beau)| a (?:voir|regarder))?(?= (?:a la tele|a la tv|ce soir|en ce moment|aujourd'hui)|$)",
      "quoi de (?:bien|bon|beau)",
      "qu'est ce qui (?:est (?:bien|populaire|en vogue)|marche|cartonne)",
      `quel(?:le)?s sont(?= (?:les|des) (?:[a-z]+ ){0,2}${KIND}\\b)`,
      `quel(?:le)?s?(?= ${KIND}\\b)`,
    ].join("|")})(?![a-z])(.*)$`,
  ),
  bare: /^(?:une?|des) (.*)$/,
  genres: [
    [/\bcomedies? romantiques?\b/, "Romance"],
    [/\b(?:dessins? animes?|animations?|animees?)\b/, "Animation"],
    [/\b(?:comedies?|comiques?|droles?|marrants?|marrantes?|rigolos?|rigolotes?|humour|pour rire)\b/, "Comedy"],
    [/\b(?:horreurs?|epouvante|effrayante?s?|(?:qui (?:fait|font)|faire) (?:tres )?peur)\b/, "Horror"],
    [/\b(?:thrillers?|suspense)\b/, "Thriller"],
    [/\b(?:drames?|dramatiques?)\b/, "Drama"],
    [/\b(?:romances?|romantiques?|histoires? d'amour)\b/, "Romance"],
    [/\b(?:science fiction|sci fi|sf)\b/, "Sci-Fi"],
    [/\b(?:fantastiques?|fantasy)\b/, "Fantasy"],
    [/\b(?:documentaires?|docus?)\b/, "Documentary"],
    [/\b(?:policiere?s?|polars?|crimes?|gangsters?)\b/, "Crime"],
    [/\b(?:mysteres?|mysterieux|enigmes?|enquetes?)\b/, "Mystery"],
    [/\b(?:familiale?s?|familiaux|(?:en|pour (?:toute )?la) famille|pour (?:les )?enfants)\b/, "Family"],
    [/\baventures?\b/, "Adventure"],
    [/\bguerre\b/, "War"],
    [/\b(?:westerns?|cow ?boys?)\b/, "Western"],
    [/\baction\b/, "Action"],
  ],
  kinds: [
    [/\b(?:animes?|mangas?)\b/, "anime"],
    [/\b(?:series?|feuilletons?|emissions?|episodes?|tele|tv)\b/, "series"],
    [/\b(?:films?|cinema)\b/, "movie"],
  ],
  filler:
    /\b(?:du moment|(?:les? |la )?plus (?:populaires?|recente?s?|connue?s?|vue?s?|regardee?s?|beaux?|belles?)|mieux note(?:e?s?)?|quelque chose|moi|nous|une?|les?|la|des?|du|d'|l'|trucs?|bonn?e?s?|bien|belles?|beaux?|super|sympas?|cool|genial(?:e|es)?|chouettes?|populaires?|tendances?|en vogue|a la mode|connue?s?|recente?s?|meilleure?s?|top|nouveaux?|nouvel|nouvelles?|nouveautes?|ce soir|ce week end|cet apres midi|cette semaine|aujourd'hui|maintenant|tout de suite|en ce moment|a|au|aux|pour|(?:re)?(?:regarder|voir)|en|dans|avec|sur|qui|que|qu'|est|sont|je|on|il|y|peut|peux|pourrait|ma|mon|mes|ca|cela|ce|cet|cette|et|ou)(?![a-z])/g,
  others:
    /\b(?:lumieres?|lampes?|eclairages?|rappels?|taches?|mode|ambiance|scene|briefing|point du jour|resume|actus?|actualites?|infos?|informations|meteo|previsions?|temps qu'il|heure|blague|theme)\b/,
  open: /quelque chose|truc|n'importe quoi|regarde|voir|quoi|qu'|quel|marche|cartonne|ce soir|envie/,
  choosing: /quelque chose|un truc|envie/,
  unlike: /^(?:(?:fait |fasse |soit )?plus|moins|autre|different|similaire|pareil|comme|mieux|du meme genre|ressemblant)(?![a-z])/,
  named: re(`(?:\\b(?:le|la|les|une?|des|du|ce|cet|cette) |\\bl')?\\b${KIND}(?![a-z])(?: (?:qui s'appellent?|appelee?|intitulee?|avec|sur|des?|du)(?![a-z])| d')?`, "g"),
};

const library: LibraryWords = {
  hear: hearFrench,
  watching: only(
    "(?:reprendre|reprends|continuer)(?: (?:la lecture|a regarder|(?:la )?ou (?:j'en etais|j'en suis|je me suis arretee?)))?",
    "qu'est ce (?:que je|qu'on) (?:regardais|regardait|etais en train de regarder|etait en train de regarder)",
    "(?:je regardais|on regardait) quoi",
    "que (?:regardais je|regardait on)",
    `mes (?:titres|films|series) en cours`,
    "(?:montre moi |affiche |voir )?ce que (?:je regardais|j'ai commence)",
  ),
  showList: only("(?:(?:montre|montrer|affiche|afficher|ouvre|ouvrir|voir)(?: moi)? )?ma liste", "(?:qu'est ce qu'il y a|qu'y a t il|(?:il )?y a quoi|qu'est ce que j'ai) (?:dans|sur) ma liste"),
  add: only(
    `(?:ajoute[rz]?|mets|met|mettre|enregistre[rz]?|sauvegarde[rz]?|garde[rz]?)(?: (?:le|la|les|ca|cela|${THIS}))? (?:a|dans|sur) ma liste`,
    `(?:ajoute[rz]?|mets|mettre) (?:a|dans|sur) ma liste ${THIS}`,
  ),
  remove: only(`(?:enleve[rz]?|retire[rz]?|supprime[rz]?|ote[rz]?|sors)(?: (?:le|la|les|ca|cela|${THIS}))? de ma liste`),
  resume: /^(?:reprendre|reprends|continue|continuer)(?: (?:a regarder|la lecture (?:de|du)))? (.+)$/,
  named: watch.named,
};

// ---- Reminders ----

const COUNT: Readonly<Record<string, number>> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20, trente: 30, quarante: 40 };
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const N = `(?:\\d{1,3}|${Object.keys(COUNT).join("|")})`;
const HOUR = `(?:midi|minuit|(?:\\d{1,2}|${Object.keys(COUNT).slice(0, 13).join("|")}) ?(?:heures?|h)|\\d{1,2}(?=:))`;
/** "8 h", "20h30", "18:00", "huit heures et demie", "midi et quart", "9 heures du matin". */
const CLOCK = `(?:${HOUR}(?: ?:? ?\\d{2}(?!\\d)| et demie?| et quart| moins le quart)?(?: (?:du matin|du soir|de l'apres midi))?)`;
const PART = "(?:matin|midi|apres midi|soir)";
const DAY = `(?:aujourd'hui|(?:apres )?demain(?: ${PART})?|ce (?:matin|midi|soir)|cet apres midi|cette nuit|(?:${DAYS.join("|")})(?: prochain)?(?: ${PART})?)`;
/** Before a clock or a day: "à", "vers", "pour", "avant". */
const AT = "(?:a|vers|pour|avant|des|d'ici)";
const IN = `dans (?:une demi heure|(?:un |trois )?quarts? d'heure|${N} ?(?:heures?|h|minutes?|min|mn|jours?|semaines?)(?: ?\\d{2}(?!\\d)| et demie?| et quart)?)`;
const TIME = `(?:${IN}|${DAY}(?:,? (?:${AT} )?${CLOCK})?|${CLOCK}(?: ${DAY})?)`;

const WHOLE = re(`^(?:${AT} )?${TIME}$`);
const count = (word: string) => COUNT[word] ?? Number(word);

function due(raw: string, now: Date): number | undefined {
  const s = hear(raw).flat;
  if (!WHOLE.test(s)) return undefined;
  const from = now.getTime();

  if (s.startsWith("dans ")) {
    if (s === "dans une demi heure") return from + 30 * 60_000;
    if (s.endsWith("quart d'heure") || s.endsWith("quarts d'heure")) return from + (s.includes("trois") ? 45 : 15) * 60_000;
    const m = s.match(re(`^dans (${N}) ?(h|min|mn|jour|semaine)[a-z]*(?: ?(\\d{2})| et (demie?|quart))?$`));
    const n = m ? count(m[1]) : 0;
    if (!m || n <= 0) return undefined;
    if (m[2] === "jour" || m[2] === "semaine") return atLocal(now, n * (m[2] === "jour" ? 1 : 7), now.getHours(), now.getMinutes());
    const rest = m[3] ? Number(m[3]) : m[4] ? (m[4] === "quart" ? 15 : 30) : 0;
    return from + (m[2] === "h" ? n * 60 + rest : n) * 60_000;
  }

  const clock = s.match(re(`(?:^| )((?<!apres )midi|minuit|(\\d{1,2}|[a-z]+) ?(?:heures?|h)|(\\d{1,2})(?=:))(?: ?:? ?(\\d{2})| et (demie?|quart)| (moins le quart))?(?: (du matin|du soir|de l'apres midi))?(?= |$)`));
  // "Demain midi" is a part of the day, and "demain à midi" a clock; both are twelve.
  const evening = /\bsoir\b/.test(s);
  const afternoon = /\bapres midi\b/.test(s);
  const weekday = DAYS.findIndex((d) => re(`\\b${d}\\b`).test(s));
  const ahead = weekday >= 0 ? (weekday - now.getDay() + 7) % 7 || (s.includes("prochain") ? 7 : 0) : s.includes("apres demain") ? 2 : /\bdemain\b/.test(s) ? 1 : 0;
  /** A weekday that is today and gone is the next one; any other day that is gone is tomorrow. */
  const next = weekday >= 0 ? 7 : 1;
  const named = weekday >= 0 || ahead > 0;

  if (clock) {
    const word = clock[2] ?? clock[3];
    let hour = clock[1] === "midi" ? 12 : clock[1] === "minuit" ? 0 : count(word);
    const minute = clock[4] ? Number(clock[4]) : clock[5] ? (clock[5] === "quart" ? 15 : 30) : clock[6] ? -15 : 0;
    if (!Number.isFinite(hour) || hour > 23 || minute > 59) return undefined;
    const morning = clock[7] === "du matin" || /\bmatin\b/.test(s);
    if ((evening || afternoon) && hour >= 1 && hour <= 11) hour += 12;
    const at = atLocal(now, ahead, hour, minute);
    if (at > from) return at;
    // "À 7 h", said in the afternoon: this evening rather than tomorrow, as in English.
    if (!morning && !named && word && hour >= 1 && hour <= 11 && !minute) {
      const later = atLocal(now, 0, hour + 12);
      if (later > from) return later;
    }
    return atLocal(now, ahead + next, hour, minute);
  }

  const hour = evening ? 20 : afternoon ? 15 : /\bnuit\b/.test(s) ? 23 : /\bmidi\b/.test(s) ? 12 : s.includes("aujourd'hui") ? 18 : 9;
  const at = atLocal(now, ahead, hour);
  if (at > from) return at;
  return weekday >= 0 ? atLocal(now, ahead + 7, hour) : from + 60 * 60_000;
}

const reminder: ReminderWords = {
  hear: hearFrench,
  // "Rappelle-moi l'histoire" asks for the story, not for a reminder.
  lead: /^(?:(?:rappelle|rappelez|rappeler)(?! (?:moi|nous)$)(?! (?:(?:moi|nous) )?(?:l'histoire|ou (?:j'|on)|ce qui|qui (?:joue|est|a) |de quoi (?:ca )?parle))(?: (?:moi|nous))?|me rappeler|fais (?:moi|nous) penser|(?:pense|pensez) a me rappeler|(?:ajoute[rz]?|cree[rz]?|mets|met|mettre|programme[rz]?|note[rz]?)(?: moi)? un rappel|(?:nouveau )?rappel)(?![a-z])(?: ?:)?(?: (?:que|qu'il faut|de|a(?! (?:midi|minuit|\d|(?:une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze) ?h))|pour(?! (?:demain|ce |cet)))(?= )| (?:d'|qu')(?=[a-z]))? ?(.+)$/,
  after: [re(`(?<=[^ ])(?<! (?:des?|du|la|les?|et|ou|au|cette|ce)),? (?:${AT} )?(${TIME})$`)],
  before: re(`^(?:${AT} )?(${TIME})(?:,? (?:que|qu'il faut|de|a|pour) |,? (?:d'|qu')|,? )(.+)$`),
  fact: /\bqu/,
  at: "à",
  due,
};

const routine: RoutineWords = {
  hear: hearFrench,
  goodnight: only("bonne nuit", "bonsoir et bonne nuit", "au (?:lit|dodo)", "dodo", "(?:je vais|on va|je m'en vais) (?:au lit|dormir|me coucher|se coucher)", "(?:c'est|il est) l'heure (?:d'aller (?:au lit|dormir|se coucher)|de (?:dormir|se coucher))"),
  movieNight: only("soiree (?:cine|cinema|films?)", "(?:c'est|il est) l'heure du film", "on se fait un film"),
  morning: only("routine du matin", "(?:c'est|voila) le matin", "je (?:suis reveillee?|me leve|viens de me lever)"),
  hello: only("bonjour", "bon matin"),
};

const title: TitleWords = {
  hear: hearFrench,
  catchup: only(
    "ou (?:est ce que )?(?:j'en (?:etais|suis)|je me suis arretee?)",
    "ou en (?:etais|suis) je",
    `(?:rappelle moi|resume moi|resume|raconte moi|fais moi un resume de)(?: (?:l'histoire|le debut|la serie|la saison|les episodes d'avant|ou j'en etais|ce qui s'est passe(?: avant)?|${THIS}))`,
    "(?:qu'est ce qui s'est|que s'est il) passe(?: (?:avant|la derniere fois|au dernier episode|dans le dernier episode))?",
    "recapitule[rz]?|recap|fais moi un (?:resume|recap)",
  ),
  next_episode: only(
    "(?:de quoi (?:ca )?parle|c'est quoi|quel est|parle moi (?:de|du)|raconte moi) ?(?:le prochain episode|prochain episode|l'episode suivant|l'episode d'apres)",
    "(?:le )?prochain episode",
    "l'episode suivant",
    "(?:qu'est ce qui se|que se) passe(?: t il)? (?:ensuite|apres)",
  ),
  worth: only(
    `(?:est ce que )?(?:ca|il|elle|${THIS}) (?:vaut (?:le coup|la peine|le detour)|est (?:bien|bonn?e?|genial|nul))(?: (?:a voir|a regarder|d'etre vue?|d'etre regardee?))?`,
    "(?:est ce que )?c'est (?:bien|bon|nul|un bon (?:film|anime|choix)|une bonne serie)",
    `(?:quelle est (?:la|sa) note|quelle note a|la note)(?: (?:de )?${THIS})?`,
  ),
  people: only(
    `(?:qui (?:joue|est|il y a)|(?:il )?y a qui) (?:dedans|dans (?:ca|${THIS}))`,
    `qui (?:a (?:realise|fait|tourne)|sont les acteurs (?:de|dans)) (?:ca|${THIS})`,
    "qui l'a (?:realisee?|faite?)",
    "qui sont les acteurs",
    "(?:c'est )?(?:de|avec) qui",
    `(?:le )?casting(?: de ${THIS})?`,
  ),
  about: only(
    `de quoi (?:ca parle|parle (?:ca|${THIS})|(?:il|elle) parle|${THIS} parle)`,
    `(?:ca|${THIS}) parle de quoi`,
    `c'est (?:quoi|sur quoi)(?: (?:ca|${THIS}|l'histoire))?`,
    "(?:quelle est|raconte moi) l'histoire",
    `(?:parle|dis)(?: moi)? (?:plus sur|de|en plus sur) ${THIS}`,
    "(?:parle|dis) m'en(?: plus)?",
    "synopsis",
  ),
};

const followUp: FollowUpWords = {
  hear: hearFrench,
  pick: /^(?:(lance[rz]?|joue[rz]?|lis|ouvre|ouvrir|mets|mettre|regarde[rz]?|demarre[rz]?) |(?:choisis|prends|montre(?: moi)?|je (?:prends|veux)|va pour) )?(?:(?:le|la) )?(?:(premiere?|1ere?|deuxieme|2e|2eme|seconde?|troisieme|3e|3eme|quatrieme|4e|4eme|cinquieme|5e|5eme|derniere?)|(?:numero|n°|no) ?([1-8]))(?: (?:titre|film|serie|anime|choix|proposition))?$/,
  places: {
    premier: 0, premiere: 0, "1er": 0, "1ere": 0,
    deuxieme: 1, "2e": 1, "2eme": 1, second: 1, seconde: 1,
    troisieme: 2, "3e": 2, "3eme": 2,
    quatrieme: 3, "4e": 3, "4eme": 3,
    cinquieme: 4, "5e": 4, "5eme": 4,
    dernier: "last", derniere: "last",
  },
  // French says "ça" of what is on screen and of what was shown alike: route() tells them apart.
  people: only("(?:qui (?:joue|est|il y a)|(?:il )?y a qui) (?:dedans|dans (?:ca|le premier))", "qui l'a (?:realisee?|faite?)", "(?:c'est )?(?:de|avec) qui"),
  about: only("de quoi (?:ca parle|parle ca|parle le premier|(?:il|elle) parle)", "ca parle de quoi", "c'est (?:quoi|sur quoi)(?: l'histoire)?", "(?:parle|dis) m'en(?: plus)?"),
  worth: only("(?:est ce que )?(?:c'est bien|c'est bon|(?:ca|il|elle) (?:vaut (?:le coup|la peine)|est bien))"),
  instead: /\b(?:plutot|a la place|et si|et (?:une?|des)|au lieu)\b/,
  kinds: watch.kinds,
  moods: [
    [/\b(?:plus (?:legere?|drole|marrant|gai|joyeux|fun)|moins (?:serieux|serieuse|lourd|triste|sombre))\b/, "Comedy"],
    [/\bplus (?:sombre|noire?|tendue?|serieux|serieuse|intense|haletant)\b/, "Thriller"],
    [/\b(?:plus (?:effrayante?|flippante?)|(?:fait|fasse|faire) (?:plus |vraiment )?peur)\b/, "Horror"],
    [/\b(?:plus (?:calme|douce?|tranquille)|pour (?:les )?enfants|en famille)\b/, "Family"],
  ],
};

const ask: AskWords = {
  hear: hearFrench,
  weather:
    /\b(?:meteo|previsions?|parapluie|pluie|pleut|pleuvoir|pleuvra|neige|neiger|neigera|orages?|temperatures?|quel temps|temps qu'il)\b|\b(?:fait|fera|faire)(?: t)?(?: il)? (?:tres |plus )?(?:froid|chaud|beau|bon|frais|moche|gris|combien|soleil)\b|\b(?:froid|chaud) (?:dehors|ce soir|cette nuit|demain)\b/,
  wet: /\b(?:parapluie|pluie|pleut|pleuvoir|pleuvra|neige|neiger|neigera|orages?)\b/,
  tomorrow: /\bdemain\b/,
  dayAfter: /\bapres demain\b/,
  tonight: /\b(?:ce soir|cette nuit|plus tard|tout a l'heure|dans la soiree)\b/,
  music: /\b(?:mode|ambiance) musique\b/,
  // "Cinéma" on its own is no command, or any question about the cinema would put the lights out.
  lights: /\b(?:lumieres?|lampes?|eclairages?|tamise[rz]?)\b|\b(?:mode|ambiance) (?:cinema|cine|film|tamisee?|chaude)\b|^cinema$/,
  cinema: /cinema|cine\b|mode film/,
  off: /\b(?:eteins|eteint|eteindre|eteignez|coupe[rz]?|off)\b/,
  percent: /(\d{1,3}) ?(?:%|pour ?cents?\b)/,
};

const home: HomeWords = {
  small: /\b(?:les?|la|l|une?|du|des?|d|mon|ma|mes|au|aux|a|s il te plait|s il vous plait|stp|svp|merci|toute?s|tous|the|an|my|please|all)\b/g,
  percent: / (\d{1,3}) ?(?:%|pour ?cents? )/,
  off: / (?:eteins|eteint|eteindre|eteignez|coupe[rz]?|off) /,
  dim: / (?:tamise[rz]?|baisse[rz]?|attenue[rz]?) /,
  full: / (?:fond|maximum|max|pleine puissance) /,
  on: / (?:allume[rz]?|rallume[rz]?|mets|met|mettre|on) /,
  vacuum: / (?:aspirateur|robot|powerbot) /,
  dock: / (?:stop|arrete[rz]?|base|station|rentre[rz]?|retour|pause|maison|range[rz]?) /,
  sound: / (?:son|barre son|enceintes?|haut parleurs?|chaine|hifi|audio|musique) /,
  soundOff: / (?:eteins|eteint|eteindre|coupe[rz]?|arrete[rz]?|stop|off|silence) /,
  soundOn: / (?:allume[rz]?|rallume[rz]?|mets|met|mettre|lance[rz]?|demarre[rz]?|on) /,
  mode: / (?:mode|ambiance) /,
  picture: / (dynamique|dynamic|eco|economie|standard|naturel|naturelle|natural) /,
  pictureNames: { dynamique: "dynamic", economie: "eco", naturel: "natural", naturelle: "natural" },
  pictureWhere: / (?:image|ecran|mode|tele|tv) /,
  lights: / (?:lumieres?|lampes|eclairages?|tout) /,
};

const theme: ThemeWords = {
  named: /\b(?:theme|mode|apparence)\b/,
  auto: /\bauto(?:matique)?\b/,
  day: /\b(?:clair|jour|lumineux)\b/,
  night: /\b(?:sombre|nuit|noir)\b/,
};

export const FRENCH: Vocabulary = { watch, library, reminder, routine, title, followUp, ask, home, theme };
