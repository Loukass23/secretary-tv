// The app shelf under the home cards, and All apps (shelf.ts says what they hold). Flat tiles on one layer: a frosted
// surface for each would be eight more layers for the TV to blend under every move of the cards.
import { Component } from "preact";
import { tr } from "@secretary/tv-kit";
import { Glass, Icon, Scroller } from "@secretary/tv-kit/src/glass/index.ts";
import { APPS_ACROSS, type ShelfItem } from "./shelf.ts";

/** Low enough that the row's marks stand between the cards and it (style.css .nest-marks). */
export const SHELF = { x: 80, y: 876, w: 200, h: 112, gap: 22 } as const;
const GRID = { x: 200, y: 150, w: 1520, h: 800, pad: 60, top: 124, foot: 46, tile: { w: 216, h: 122 }, gap: { x: 21, y: 26 } } as const;
const LINE = GRID.tile.h + GRID.gap.y;
/** Lines of All apps on the screen at once. */
const LINES = Math.floor((GRID.h - GRID.top) / LINE);
const GLYPH = { all: "apps", input: "input", settings: "settings" } as const;

/** One app, input or All apps, on the shelf, in the Apps card and in All apps. */
export function AppTile({ it, x, y, w, h, on, lifted }: { it: ShelfItem; x: number; y: number; w: number; h: number; on: boolean; lifted?: boolean }) {
  return (
    <div class="nest-app-at" style={{ transform: `translate(${x}px,${y}px)`, width: `${w}px`, height: `${h}px` }}>
      <div class={`nest-app${on ? " is-focus" : ""}${lifted ? " is-lifted" : ""}${it.hidden ? " is-off" : ""}`}>
        {it.banner ? (
          <img class="nest-app-wide" src={it.banner} alt={it.label} decoding="async" />
        ) : (
          <>
            {it.kind !== "app" ? <Icon name={GLYPH[it.kind]} size={42} /> : it.icon ? <img src={it.icon} alt="" decoding="async" /> : <b>{it.label.slice(0, 1)}</b>}
            <small>{it.label}</small>
          </>
        )}
        <i class="nest-app-ring" />
      </div>
    </div>
  );
}

interface ShelfProps {
  items: readonly ShelfItem[];
  /** The tile the remote is on, or -1. */
  at: number;
  /** A card is open across the screen, or the assistant's bar is where the shelf is. */
  gone: boolean;
  /** The key of the app being moved. */
  moving: string | null;
}

/** Drawn again only when something on it changed, as the cards are. */
export class Shelf extends Component<ShelfProps> {
  shouldComponentUpdate(next: ShelfProps): boolean {
    const p = this.props;
    return p.items !== next.items || p.at !== next.at || p.gone !== next.gone || p.moving !== next.moving;
  }
  render({ items, at, gone, moving }: ShelfProps) {
    return (
      <div class={`nest-shelf${gone ? " is-gone" : ""}${moving ? " is-moving" : ""}`} style={{ left: `${SHELF.x}px`, top: `${SHELF.y}px` }}>
        {items.map((it, i) => (
          <AppTile key={it.key} it={it} x={i * (SHELF.w + SHELF.gap)} y={0} w={SHELF.w} h={SHELF.h} on={at === i} lifted={moving === it.key} />
        ))}
      </div>
    );
  }
}

/** Every app of the TV, over the home. */
export function AllApps({ items, at }: { items: readonly ShelfItem[]; at: number }) {
  const line = Math.floor(at / APPS_ACROSS);
  const lines = Math.ceil(items.length / APPS_ACROSS);
  const first = Math.max(0, Math.min(line - 1, lines - LINES));
  const it = items[at];
  const h = GRID.top + Math.min(lines, LINES) * LINE + GRID.foot;
  return (
    <Glass x={GRID.x} y={GRID.y} w={GRID.w} h={h} class="nest-allapps">
      <span class="nest-allapps-head">
        {tr("All apps")} <em>{it?.hidden ? tr("{name} · not on the shelf", { name: it.label }) : it?.label}</em>
      </span>
      <Scroller x={GRID.pad - 14} y={GRID.top - 14} w={GRID.w - 2 * GRID.pad + 28} h={h - GRID.top} axis="y" offset={first * LINE}>
        {items.map((a, i) => {
          const r = Math.floor(i / APPS_ACROSS);
          // Only the lines on the screen and one beyond.
          if (r < first - 1 || r > first + LINES) return null;
          return <AppTile key={a.key} it={a} x={14 + (i % APPS_ACROSS) * (GRID.tile.w + GRID.gap.x)} y={14 + r * LINE} w={GRID.tile.w} h={GRID.tile.h} on={at === i} />;
        })}
      </Scroller>
    </Glass>
  );
}

/** Where a shelf tile's menu opens: over the tile, inside the screen. */
export const shelfMenuAt = (i: number, w: number, h: number) => ({ x: Math.max(80, Math.min(SHELF.x + i * (SHELF.w + SHELF.gap), 1840 - w)), y: SHELF.y - h - 24 });
