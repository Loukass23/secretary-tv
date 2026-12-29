// The French half of the offline evaluation set: the prompts of eval-prompts.ts as a French viewer says them, with their own
// near misses. Words are chosen to vary what a TV keyboard and a transcription give: accents or none, "8h" and "8 h", "tu" and "vous".
import type { EvalCase } from "./eval-prompts.ts";

const SHOWN = [
  {
    prompt: "montre-moi un thriller",
    reply: "Voici des films à suspense à voir.",
    action: "watch",
    results: [
      { type: "movie" as const, title: { id: "tt3397884", name: "Sicario", year: "2015", rating: "7.7" } },
      { type: "movie" as const, title: { id: "tt1392214", name: "Prisoners", year: "2013", rating: "8.2" } },
    ],
  },
];

export const EVAL_PROMPTS_FR: readonly EvalCase[] = [
  // 1. Reminders: the time after the task, or before it
  { prompt: "Rappelle-moi d'arroser les plantes", expectedAction: "reminder_added", expectedReminder: ["arroser les plantes", undefined] },
  { prompt: "Rappelle-moi demain à 8 h d'appeler maman", expectedAction: "reminder_added", expectedReminder: ["appeler maman", "demain à 8 h"] },
  { prompt: "rappelle moi d'appeler maman demain a 8h", expectedAction: "reminder_added", expectedReminder: ["appeler maman", "demain a 8h"] },
  { prompt: "Rappelle-moi dans 20 minutes de sortir le plat", expectedAction: "reminder_added", expectedReminder: ["sortir le plat", "dans 20 minutes"] },
  { prompt: "Rappelle-moi de partir dans une heure et demie", expectedAction: "reminder_added", expectedReminder: ["partir", "dans une heure et demie"] },
  { prompt: "Ajoute un rappel pour vérifier le four à 20h15", expectedAction: "reminder_added", expectedReminder: ["vérifier le four", "20h15"] },
  { prompt: "Rappel : acheter du lait demain", expectedAction: "reminder_added", expectedReminder: ["acheter du lait", "demain"] },
  { prompt: "Mets un rappel demain soir pour les poubelles", expectedAction: "reminder_added", expectedReminder: ["les poubelles", "demain soir"] },
  { prompt: "Fais-moi penser à payer le loyer", expectedAction: "reminder_added", expectedReminder: ["payer le loyer", undefined] },
  { prompt: "Rappelle-moi samedi à 10 heures d'acheter du pain", expectedAction: "reminder_added", expectedReminder: ["acheter du pain", "samedi à 10 heures"] },
  { prompt: "Rappelle-moi demain d'appeler maman à 8 h", expectedAction: "reminder_added", expectedReminder: ["appeler maman", "demain à 8 h"] },
  { prompt: "Rappelle-moi demain que le train part à 8 h", expectedAction: "reminder_added", expectedReminder: ["le train part à 8 h", "demain"], nearMiss: true },
  { prompt: "Tu peux me rappeler d'éteindre le four à 18:00 s'il te plaît ?", expectedAction: "reminder_added", expectedReminder: ["éteindre le four", "18:00"] },

  // 2. Watch: named titles and kinds
  { prompt: "Lance Dune", expectedAction: "watch", expectedWatch: { term: "Dune" }, expectedQuery: "« Dune »" },
  { prompt: "Mets le film Heat", expectedAction: "watch", expectedWatch: { term: "Heat", kind: "movie" } },
  { prompt: "Mets Le Parrain", expectedAction: "watch", expectedWatch: { term: "Le Parrain" } },
  { prompt: "Je veux regarder la série Lupin", expectedAction: "watch", expectedWatch: { term: "Lupin", kind: "series" } },
  { prompt: "Est-ce que tu peux me mettre Intouchables ?", expectedAction: "watch", expectedWatch: { term: "Intouchables" } },
  { prompt: "Pourriez-vous lancer Paddington 2, s'il vous plaît ?", expectedAction: "watch", expectedWatch: { term: "Paddington 2" } },
  { prompt: "Cherche Le Fabuleux Destin d’Amélie Poulain", expectedAction: "watch", expectedWatch: { term: "Le Fabuleux Destin d’Amélie Poulain" } },
  { prompt: "Dis Secretary, mets The Office", expectedAction: "watch", expectedWatch: { term: "The Office" } },
  { prompt: "J'ai envie de voir Spider-Man", expectedAction: "watch", expectedWatch: { term: "Spider-Man" } },

  // 3. Watch: genre, kind and open discovery
  { prompt: "Quelque chose pour ce soir", expectedAction: "watch", expectedWatch: { term: undefined, kind: undefined, genre: undefined }, expectedQuery: "films et séries du moment" },
  { prompt: "Qu'est-ce qu'on regarde ce soir ?", expectedAction: "watch", expectedWatch: { term: undefined, kind: undefined, genre: undefined } },
  { prompt: "Que regarder ?", expectedAction: "watch", expectedWatch: { term: undefined } },
  { prompt: "Montre-moi une comédie", expectedAction: "watch", expectedWatch: { term: undefined, genre: "Comedy" }, expectedQuery: "films et séries comiques" },
  { prompt: "Une série à suspense", expectedAction: "watch", expectedWatch: { term: undefined, kind: "series", genre: "Thriller" } },
  { prompt: "Un truc drôle à regarder", expectedAction: "watch", expectedWatch: { term: undefined, genre: "Comedy" } },
  { prompt: "Trouve-moi un animé qui fait peur", expectedAction: "watch", expectedWatch: { term: undefined, kind: "anime", genre: "Horror" }, expectedQuery: "anime d'horreur" },
  { prompt: "Conseille-moi une bonne série policière", expectedAction: "watch", expectedWatch: { term: undefined, kind: "series", genre: "Crime" } },
  { prompt: "Recommande-moi un film pour les enfants", expectedAction: "watch", expectedWatch: { term: undefined, kind: "movie", genre: "Family" } },
  { prompt: "Je voudrais voir un film de science-fiction", expectedAction: "watch", expectedWatch: { term: undefined, kind: "movie", genre: "Sci-Fi" } },
  { prompt: "J'ai envie d'une comédie romantique", expectedAction: "watch", expectedWatch: { term: undefined, genre: "Romance" } },
  { prompt: "Quels sont les films populaires en ce moment ?", expectedAction: "watch", expectedWatch: { term: undefined, kind: "movie", genre: undefined }, expectedQuery: "films du moment" },

  // 4. Weather
  { prompt: "Quel temps fait-il ?", expectedAction: "weather" },
  { prompt: "Quel temps fait-il demain ?", expectedAction: "weather" },
  { prompt: "quel temps fera t il demain", expectedAction: "weather" },
  { prompt: "Météo de demain", expectedAction: "weather" },
  { prompt: "Est-ce que j'ai besoin d'un parapluie ?", expectedAction: "weather" },
  { prompt: "Il va pleuvoir ?", expectedAction: "weather" },
  { prompt: "Il fera froid ce soir ?", expectedAction: "weather" },

  // 5. Lights, music and routines
  { prompt: "Mode cinéma", expectedAction: "domotics_updated", expectedLights: { scene: "cinema" } },
  { prompt: "Ambiance musique", expectedAction: "domotics_updated", expectedLights: { scene: "music" } },
  { prompt: "Éteins les lumières", expectedAction: "domotics_updated", expectedLights: { scene: "off" } },
  { prompt: "eteins la lumiere", expectedAction: "domotics_updated", expectedLights: { scene: "off" } },
  { prompt: "Baisse les lumières à 20 %", expectedAction: "domotics_updated", expectedLights: { level: 20 } },
  { prompt: "Mets la lampe du salon à 65 pour cent", expectedAction: "domotics_updated", expectedLights: { level: 65 } },
  { prompt: "Allume la lumière s'il te plaît", expectedAction: "domotics_updated", expectedLights: { scene: "warm" } },
  { prompt: "Bonne nuit", expectedAction: "domotics_updated", expectedLights: { scene: "off" } },
  { prompt: "Soirée cinéma", expectedAction: "watch", expectedWatch: { kind: "movie" }, expectedQuery: "films du moment", expectedLights: { scene: "cinema" } },
  { prompt: "Routine du matin", expectedAction: "weather", expectedLights: { scene: "warm" } },

  // 6. The title on screen, Continue watching and My List
  { prompt: "De quoi parle ce film ?", expectedAction: "title_info" },
  { prompt: "De quoi ça parle ?", expectedAction: "title_info" },
  { prompt: "C'est bien ?", expectedAction: "title_info" },
  { prompt: "Où est-ce que j'en étais ?", expectedAction: "title_info" },
  { prompt: "De quoi parle le prochain épisode ?", expectedAction: "title_info" },
  { prompt: "Qui joue dedans ?", expectedAction: "title_info" },
  { prompt: "Qu'est-ce que je regardais ?", expectedAction: "watch", expectedQuery: "Reprendre" },
  { prompt: "Reprends Severance", expectedAction: "resume", expectedQuery: "« Severance »" },
  { prompt: "Montre-moi ma liste", expectedAction: "watch", expectedQuery: "Ma liste" },
  { prompt: "Ajoute-le à ma liste", expectedAction: "mylist_updated" },
  { prompt: "Enlève cette série de ma liste", expectedAction: "mylist_updated" },

  // 7. Free text
  { prompt: "Raconte-moi une blague", expectedAction: "briefing", freeText: true },
  { prompt: "Qui a réalisé Dune ?", expectedAction: "briefing", freeText: true },
  { prompt: "Combien de temps dure Les Sept Samouraïs ?", expectedAction: "briefing", freeText: true },
  { prompt: "Bonsoir", expectedAction: "briefing", freeText: true },

  // 8. Near misses: words of one request in another
  { prompt: "Rappelle-moi l'histoire", expectedAction: "title_info", nearMiss: true },
  { prompt: "Rappelle-moi que la réunion de demain est annulée", expectedAction: "reminder_added", expectedReminder: ["la réunion de demain est annulée", undefined], nearMiss: true },
  { prompt: "Rappelle-moi de regarder le film de 20 h", expectedAction: "reminder_added", expectedReminder: ["regarder le film de 20 h", undefined], nearMiss: true },
  { prompt: "Lance Bonne nuit les petits", expectedAction: "watch", expectedWatch: { term: "Bonne nuit les petits" }, nearMiss: true },
  { prompt: "Mets Moi, moche et méchant", expectedAction: "watch", expectedWatch: { term: "Moi, moche et méchant" }, nearMiss: true },
  { prompt: "Regarde Les Animaux fantastiques", expectedAction: "watch", expectedWatch: { term: "Les Animaux fantastiques" }, nearMiss: true },
  { prompt: "Qu'est-ce qui passe au cinéma ?", expectedAction: "briefing", freeText: true, nearMiss: true },
  { prompt: "qu'est ce qui passe au cinema", expectedAction: "briefing", freeText: true, nearMiss: true },
  { prompt: "Montre-moi la météo", expectedAction: "weather", nearMiss: true },
  { prompt: "Montre-moi les lumières", expectedAction: "domotics_updated", expectedLights: { scene: "warm" }, nearMiss: true },
  { prompt: "Un film avec Louis de Funès", expectedAction: "briefing", freeText: true, nearMiss: true },
  { prompt: "Un rappel", expectedAction: "briefing", freeText: true, nearMiss: true },
  { prompt: "Quels sont mes rappels ?", expectedAction: "briefing", freeText: true, nearMiss: true },
  { prompt: "Donne-moi l'heure", expectedAction: "briefing", freeText: true, nearMiss: true },
  { prompt: "Lance", expectedAction: "briefing", nearMiss: true },
  { prompt: "Le deuxième", expectedAction: "watch", expectedQuery: "« Prisoners »", history: SHOWN },
  { prompt: "Lance le premier", expectedAction: "resume", expectedQuery: "« Sicario »", history: SHOWN },
  { prompt: "Et qui joue dedans ?", expectedAction: "briefing", freeText: true, history: SHOWN },

  // 9. English, as said or typed on a French page
  { prompt: "Remind me to call mum tomorrow at 8", expectedAction: "reminder_added", expectedReminder: ["call mum", "tomorrow at 8"] },
  { prompt: "Play Le Mans 66", expectedAction: "watch", expectedWatch: { term: "le mans 66" } },
  { prompt: "What's the weather tomorrow?", expectedAction: "weather" },
  { prompt: "Turn off the lights", expectedAction: "domotics_updated", expectedLights: { scene: "off" } },
];
