// How a media card on Nest's home row looks (Cinema, Shows, Anime), and the long-OK menu that changes it
// (docs/launcher.md, "Card styles"). Pure, so the shapes and the menu are unit tested; cards.tsx draws them.

/** The layouts the long-OK menu offers. */
export const LAYOUTS = ["poster", "stills", "grid", "row"] as const;
/** `thumbs` is the YouTube card's own look (three wide thumbnails stacked); the menu does not offer it. */
export type CardLayout = (typeof LAYOUTS)[number] | "thumbs";

/** Every card of the row is as tall as the others: a style says what the card shows, and with that how wide it is. */
export interface CardStyle {
  layout: CardLayout;
}

export const LAYOUT_LABEL: Record<CardLayout, string> = { poster: "Poster", stills: "Stills", grid: "Grid", row: "Row", thumbs: "Thumbnails" };

/** Today's look: two stills for Continue watching and Shows, one poster for Cinema, a grid for Anime. */
export const DEFAULT_STYLES: Record<string, CardStyle> = {
  continue: { layout: "stills" },
  cinema: { layout: "poster" },
  shows: { layout: "stills" },
  anime: { layout: "grid" },
};
/** The YouTube card, folded: three wide video thumbnails, one over the other. */
export const THUMBS_STYLE: CardStyle = { layout: "thumbs" };
/** Whether the long-OK menu can restyle a card in this style (a fixed look, like the YouTube card's, cannot). */
export const styleable = (style: CardStyle): boolean => (LAYOUTS as readonly string[]).includes(style.layout);
const FALLBACK: CardStyle = { layout: "poster" };

export const styleFor = (styles: Record<string, CardStyle>, key: string): CardStyle =>
  styles[key] ?? DEFAULT_STYLES[key] ?? FALLBACK;

/** How tall every card of the home row is (cards.tsx draws the others to it too). */
export const CARD_H = 540;

export interface ItemBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Which art the box shows: a portrait poster or a landscape still. */
  art: "poster" | "still";
}

export interface CardShape {
  w: number;
  h: number;
  /** Items the card shows (it may hold fewer). */
  count: number;
  /** Items to a line, for the remote. */
  across: number;
  boxes: ItemBox[];
}

/** Where each item of a collapsed media card sits, for a style. Every layout fills the card's height. */
export function collapsedShape(style: CardStyle): CardShape {
  const H = CARD_H;
  const poster = (h: number) => Math.round((h * 2) / 3);
  switch (style.layout) {
    case "poster": {
      const w = poster(H);
      return { w, h: H, count: 1, across: 1, boxes: [{ x: 0, y: 0, w, h: H, art: "poster" }] };
    }
    case "stills": {
      const h = Math.floor((H - 22) / 2);
      const gap = H - 2 * h;
      const w = 436;
      return { w, h: H, count: 2, across: 1, boxes: [0, 1].map((i) => ({ x: 0, y: i * (h + gap), w, h, art: "still" as const })) };
    }
    case "thumbs": {
      const gap = 18;
      const h = Math.floor((H - 2 * gap) / 3);
      const w = 420;
      return { w, h: H, count: 3, across: 1, boxes: [0, 1, 2].map((i) => ({ x: 0, y: i * (h + gap), w, h, art: "still" as const })) };
    }
    case "grid": {
      const h = Math.floor((H - 16) / 2);
      const gap = H - 2 * h;
      const w = poster(h);
      return {
        w: 3 * w + 2 * gap,
        h: H,
        count: 6,
        across: 3,
        boxes: Array.from({ length: 6 }, (_, i) => ({ x: (i % 3) * (w + gap), y: Math.floor(i / 3) * (h + gap), w, h, art: "poster" as const })),
      };
    }
    case "row": {
      const w = poster(H);
      const gap = 18;
      return { w: 3 * w + 2 * gap, h: H, count: 3, across: 3, boxes: [0, 1, 2].map((i) => ({ x: i * (w + gap), y: 0, w, h: H, art: "poster" as const })) };
    }
  }
}

// --- the expanded card: every item in one row, as the Ask answer row shows titles, then the app's Open tile ---

/** A poster in an opened card's rows: larger than the folded card's, so the opened card fills the screen down to its peek. */
export const EXPANDED = { w: 280, h: 420, stride: 306 } as const;
/**
 * Continue watching in an opened card: a landscape thumb with the title's logo on it, then a thick progress bar and a
 * line with the episode and the time left under it. Episodes (Shows, Anime) take the bigger tile.
 */
export const CONTINUE = { episodes: 600, films: 520, gap: 32, below: 84 } as const;
/** The expanded card spans the screen between the 80px insets. */
export const EXPANDED_W = 1920 - 2 * 80;
/** The focused title's caption under the opened row (name, line, a few lines of synopsis), fixed at its left edge. */
export const CAPTION_W = 900;

/** The caption under a row of an opened card: its gap from the tiles, and the room it keeps for a name, a line and three of synopsis. */
export const CAPTION = { top: 44, h: 176 } as const;
/**
 * The rows under the first in an opened card (My List, the genres) are the first row again: same tiles, a label over
 * each, the same caption under. Every row takes one block, so only the top of the next row (about 60px of its tiles)
 * peeks in at the bottom of the screen, whatever the row's look.
 */
export const MORE = { labelH: 52, gap: 72 } as const;
/**
 * Where extra row `k` (0-based) starts in the opened card: under the first row (`firstH` tall: a Continue watching row
 * is taller than a poster row) and its caption, then a block apiece.
 */
export const moreTop = (k: number, firstH: number = EXPANDED.h): number =>
  firstH + CAPTION.top + CAPTION.h + MORE.gap + k * (MORE.labelH + EXPANDED.h + CAPTION.top + CAPTION.h + MORE.gap);
// --- saved choices ---

export const STYLES_KEY = "nest.cardStyles";

const isStyle = (v: unknown): v is CardStyle =>
  typeof v === "object" && v !== null && (LAYOUTS as readonly string[]).includes((v as CardStyle).layout);

/** The styles the TV keeps, by card key; anything unreadable is dropped, and so is the size older ones had. */
export function loadCardStyles(store: { getItem(k: string): string | null }): Record<string, CardStyle> {
  try {
    const raw = JSON.parse(store.getItem(STYLES_KEY) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, CardStyle] => isStyle(e[1])).map(([k, s]) => [k, { layout: s.layout }]));
  } catch {
    return {};
  }
}

/** Kept with the size a Secretary from before December 2026 asks for: the styles go to the profile's other TVs too (home-prefs.ts). */
export function saveCardStyles(store: { setItem(k: string, v: string): void }, styles: Record<string, CardStyle>): void {
  try {
    store.setItem(STYLES_KEY, JSON.stringify(Object.fromEntries(Object.entries(styles).map(([k, s]) => [k, { layout: s.layout, size: "l" }]))));
  } catch {
    // the style still holds until the next start
  }
}

// --- the long-OK menu ---

/** After the four layouts, "Move", then "Remove from home". */
export const MOVE_LINE = LAYOUTS.length;
export const REMOVE_LINE = MOVE_LINE + 1;

export interface StyleMenu {
  /** The card it styles. */
  key: string;
  /** The style the card had when the menu opened: Back puts it back. */
  orig: CardStyle;
  style: CardStyle;
  line: number;
}

export function openStyleMenu(key: string, style: CardStyle): StyleMenu {
  return { key, orig: style, style, line: Math.max(0, (LAYOUTS as readonly string[]).indexOf(style.layout)) };
}

/**
 * One key in the menu. Up and Down walk the layouts (each one shows on the card at once), "Move" and "Remove from
 * home". "keep", "undo", "move" and "remove" close it: OK keeps `style` (starts moving the card on the Move line, removes
 * it on the last), Back puts `orig` back.
 */
export function stepStyleMenu(m: StyleMenu, key: string): StyleMenu | "keep" | "undo" | "remove" | "move" {
  if (key === "Enter") return m.line === REMOVE_LINE ? "remove" : m.line === MOVE_LINE ? "move" : "keep";
  if (key === "Back") return "undo";
  if (key === "Up" || key === "Down") {
    const line = Math.max(0, Math.min(REMOVE_LINE, m.line + (key === "Up" ? -1 : 1)));
    if (line === m.line) return m;
    return line >= MOVE_LINE ? { ...m, line } : { ...m, line, style: { layout: LAYOUTS[line] } };
  }
  return m;
}
