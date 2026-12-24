import { fromHome, HOME_CARDS, type HomeCard, type HomeSettings, type ProfileState, toHome } from "@secretary/nuvio";
export type { HomeCard } from "@secretary/nuvio";
import { type Lang, Refused } from "./members.ts";
import type { Kit } from "./tv.ts";

// Which cards a profile's TV home shows. The TV reads it from Nuvio's settings store and its viewer may still change it
// there. Pure: nothing here reads or writes Nuvio.

/** Cards that make no sense beside a set of collections. */
const OFF_WITH: Partial<Record<Kit, readonly HomeCard[]>> = { films: ["shows", "anime"], general: ["anime"] };

const put = (s: ProfileState, h: HomeSettings): ProfileState => ({ ...s, home: fromHome({ ...h, auto: HOME_CARDS.filter((k) => h.auto.includes(k)) }) });

/** The home that goes with a set. A card someone chose by hand stays as chosen. */
export function homeForKit(s: ProfileState, kit: Kit, kids: boolean, lang: Lang): ProfileState {
  // A server without the store still gets its collections.
  if (s.home === undefined) return s;
  const now = toHome(s.home);
  const cards = { ...now.cards };
  for (const k of now.auto) delete cards[k];
  const auto = kids ? [] : (OFF_WITH[kit] ?? []).filter((k) => !(k in cards));
  for (const k of auto) cards[k] = false;
  return put(s, { kids, cards, auto: [...auto], lang });
}

/** The home with these cards chosen by hand. */
export function homeByHand(s: ProfileState, chosen: Partial<Record<HomeCard, boolean>>, kids: boolean, lang: Lang): ProfileState {
  if (s.home === undefined) throw new Refused(409, "no-settings-store");
  const now = toHome(s.home);
  return put(s, { kids, cards: { ...now.cards, ...chosen }, auto: now.auto.filter((k) => !(k in chosen)), lang });
}
