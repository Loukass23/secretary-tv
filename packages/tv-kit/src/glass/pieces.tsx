// The pieces Secretary's home is made of, shared so the catalog screens (title pages, catalog home, search, settings)
// can take the same look: the type, spacing, glass and focus of the home row and its opened cards. Like every glass
// control they are placed absolutely and take their focus from the host screen.
//
// One of each, on every screen: a menu is `Menu`, a button `Button`, a bar `Progress`, a small label `Kicker`, a row's name
// `RowLabel`. Where an existing control already fits, use it: `Glass` for a surface, `Segmented` for a few fixed options of equal
// width, `MediaTile` for any other art, `ListCard` for a list line.
import type { ComponentChildren, JSX } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { Glass } from "./Glass.tsx";
import { Icon, ListCard, MediaTile } from "./controls.tsx";
import type { IconName } from "./icons.ts";
import { PREVIEW_LIST, previewListView } from "./preview-list.ts";

const cx = (own: string, extra?: string) => (extra ? `${own} ${extra}` : own);

export interface RankNumberProps {
  /** The box the numeral sits in, before its tile; the numeral is set at its bottom right. */
  x: number;
  y?: number;
  w: number;
  h: number;
  /** 1 for the first. */
  n: number;
  focused?: boolean;
  /** The numeral's size in px; default from the box's height. Decorative, so it is not on the type scale. */
  size?: number;
}

/**
 * A Top 10's numeral beside its tile, in one style everywhere (Secretary's cards, the catalog home, a folder): filled,
 * flat, in the number face, quiet until its tile has focus, then full ink. Focus changes only its opacity. Place it
 * before the tile, and the tile after it in the DOM so the tile draws over any overlap.
 */
export function RankNumber({ x, y = 0, w, h, n, focused, size }: RankNumberProps) {
  return (
    <span
      class={`sg-rank${focused ? " is-focus" : ""}`}
      style={{ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, fontSize: `${size ?? Math.round(Math.min(220, h * 0.46))}px` }}
    >
      {n}
    </span>
  );
}

/** The small uppercase label in the accent colour over a panel or a menu ("Watch together", a show's kicker). */
export function Kicker({ children, class: cls, style }: { children: ComponentChildren; class?: string; style?: JSX.CSSProperties }) {
  return (
    <span class={cx("sg-kicker", cls)} style={style}>
      {children}
    </span>
  );
}

/**
 * How far along something is: the accent on a quiet track, moved by transform, so playback never repaints it. As wide
 * as what holds it. `children` are marks on the track (skipped parts); `barClass` lets the host run the bar by itself
 * (a countdown).
 */
export function Progress({ at, size = "m", class: cls, barClass, barStyle, children }: { at: number; size?: "s" | "m" | "l"; class?: string; barClass?: string; barStyle?: JSX.CSSProperties; children?: ComponentChildren }) {
  return (
    <span class={cx(`sg-bar is-${size}`, cls)}>
      <i class={barClass} style={{ transform: `scaleX(${Math.max(0, Math.min(1, at))})`, ...barStyle }} />
      {children}
    </span>
  );
}

/** A menu's measures: its width, a line and the step to the next, its margin, and the room of its title. */
export const MENU = { w: 560, line: 60, step: 64, pad: 14, title: 74, info: 36 } as const;

export interface MenuLine {
  id: string;
  label: ComponentChildren;
  /** Right of it, quieter: what a setting is on ("‹ Stills ›"), or "›" for a line that leads on. */
  value?: string;
  /** The one chosen among the lines: a tick at its right. */
  picked?: boolean;
  /** A slider, 0 to 1, between its label and its value: Left and Right move it. */
  meter?: number;
}

/** The lines of a menu, on whatever surface holds them, from `top`; `at` is the one under the remote, or -1. */
export function MenuLines({ lines, at, top = MENU.pad }: { lines: readonly MenuLine[]; at: number; top?: number }) {
  return (
    <>
      {lines.map((l, i) => (
        <span key={l.id} class={`sg-menu-line${i === at ? " is-focus" : ""}`} style={{ top: `${top + i * MENU.step}px` }}>
          <span>{l.label}</span>
          {l.meter != null && <Progress size="l" at={l.meter} class="sg-menu-meter" />}
          {l.value && <em>{l.value}</em>}
          {l.picked && <b>✓</b>}
        </span>
      ))}
    </>
  );
}

export interface MenuProps {
  x: number;
  y: number;
  w?: number;
  /** What it is about: a title, a card. */
  title?: string;
  /** Quiet lines over the others, not reached by the remote (what the TV is connected to). */
  info?: readonly string[];
  lines: readonly MenuLine[];
  at: number;
  class?: string;
}

const menuTop = (title: boolean, info: number) => (title ? MENU.title : MENU.pad) + (info ? info * MENU.info + 20 : 0);
/** How tall a menu is, for a host that places it over something. */
export const menuHeight = (lines: number, title = true, info = 0): number => menuTop(title, info) + lines * MENU.step - (MENU.step - MENU.line) + MENU.pad;

/** The one menu: a long OK on a card, a title, an app or a video, the profile's, a row's look. The host owns the keys. */
export function Menu({ x, y, w = MENU.w, title, info = [], lines, at, class: cls }: MenuProps) {
  const top = menuTop(!!title, info.length);
  return (
    <Glass x={x} y={y} w={w} h={menuHeight(lines.length, !!title, info.length)} class={cx("sg-menu", cls)}>
      {title && <Kicker class="sg-menu-title">{title}</Kicker>}
      {info.map((line, i) => (
        <small key={line} class="sg-menu-info" style={{ top: `${(title ? MENU.title : MENU.pad) + 8 + i * MENU.info}px` }}>
          {line}
        </small>
      ))}
      <MenuLines lines={lines} at={at} top={top} />
    </Glass>
  );
}

/** A row's name over its tiles, with its count (or where it comes from) beside it, as over the home row's cards. */
export function RowLabel({ x, y, label, count }: { x: number; y: number; label: string; count?: number | string }) {
  return (
    <span class="sg-row-label" style={{ left: `${x}px`, top: `${y}px` }}>
      {label}
      {count != null && <em>{count}</em>}
    </span>
  );
}

export interface InfoPanelProps {
  x: number;
  y: number;
  w: number;
  /** Fixed height; leave it out to let the text set it (bare only: with `glass` it defaults to 360). */
  h?: number;
  kicker?: ComponentChildren;
  title: string;
  /** The line under the title: words, or parts joined with " · " (year, runtime, rating). */
  meta?: string | readonly string[];
  /** The synopsis, cut to `lines` lines. */
  about?: string;
  /** Default 3, as under an opened card's row. */
  lines?: number;
  /** A glass surface behind the text (a title page's panel); default false, the bare caption of the home row. */
  glass?: boolean;
  /** Under the text: a `ButtonRow`, a progress line. */
  children?: ComponentChildren;
}

/**
 * A title's name, its line and its synopsis: the caption under an opened card's row on the home screen, and the panel
 * on a title page. Bare by default; `glass` puts it on a surface (place it on the page, so the frost lines up).
 */
export function InfoPanel({ x, y, w, h, kicker, title, meta, about, lines = 3, glass, children }: InfoPanelProps) {
  const line = Array.isArray(meta) ? meta.filter(Boolean).join(" · ") : (meta as string | undefined);
  const body = (
    <>
      {kicker != null && <Kicker>{kicker}</Kicker>}
      <b class="sg-info-title">{title}</b>
      {line && <small class="sg-info-meta">{line}</small>}
      {about && (
        <p class="sg-info-about" style={{ WebkitLineClamp: lines, maxHeight: `${lines * 1.38}em` }}>
          {about}
        </p>
      )}
      {children}
    </>
  );
  if (glass) {
    return (
      <Glass x={x} y={y} w={w} h={h ?? 360} class="sg-info is-glass">
        {body}
      </Glass>
    );
  }
  return (
    <div class="sg-info" style={{ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: h != null ? `${h}px` : undefined }}>
      {body}
    </div>
  );
}

export interface ButtonProps {
  label: string;
  icon?: IconName;
  /** The main action (Play, Resume): a raised fill while it is not focused. */
  primary?: boolean;
  focused?: boolean;
  /** Before the label, in place of an icon (the assistant's orb). */
  lead?: ComponentChildren;
  /** A suggestion among several (the assistant's): a step smaller, a long one ends in an ellipsis. */
  small?: boolean;
}

/** A pill button as on the home screen's cards: hairline, the white sheet fading in on focus and a small lift. */
export function Button({ label, icon, primary, focused, lead, small }: ButtonProps) {
  return (
    <span class={`sg-btn${small ? " is-small" : ""}${primary ? " is-primary" : ""}${focused ? " is-focus" : ""}`}>
      {lead}
      {icon && <Icon name={icon} />}
      {small ? <span>{label}</span> : label}
    </span>
  );
}

/** A row of buttons, left to right from x/y; `focusIndex` is the one under the remote, or -1. */
export function ButtonRow({
  x,
  y,
  items,
  focusIndex = -1,
}: {
  /** Leave x/y out to flow inside a panel (an InfoPanel's children). */
  x?: number;
  y?: number;
  items: readonly ({ id: string } & Omit<ButtonProps, "focused">)[];
  focusIndex?: number;
}) {
  const placed = x != null && y != null;
  return (
    <div class={`sg-btn-row${placed ? " is-placed" : ""}`} style={placed ? { left: `${x}px`, top: `${y}px` } : undefined}>
      {items.map((b, i) => (
        <Button key={b.id} {...b} focused={i === focusIndex} />
      ))}
    </div>
  );
}

/** A tab's least width and the gap after it: a tab grows to fit its label (Large text, a long category name). */
export const TAB = { w: 176, h: 60, gap: 12 } as const;

/** Where the tabs of one run sit, kept while its labels and the page's type stay the same. */
interface TabPlaces {
  key: string;
  ends: { left: number; right: number }[];
}

/** What changes a tab's width besides its label: the text size, the type style and the font on <html>. */
function typeKey(): string {
  const r = typeof document !== "undefined" ? document.documentElement : null;
  return r ? `${r.getAttribute("data-sg-text")}|${r.getAttribute("data-sg-type")}|${r.getAttribute("data-sg-font")}` : "";
}

/**
 * A row of tabs (a show's seasons, a settings page's sections). `picked` is the one shown, `focusIndex` the one under
 * the remote (-1 when the remote is elsewhere). Each tab is as wide as its label (at least `TAB.w`, so a row of short
 * ones keeps its rhythm), so nothing spills at the Large text size. The row scrolls by transform to keep the focused,
 * else the picked, tab in view; the tabs are measured once per set of labels and type, not on every key. For a few
 * options of their own width, use `Segmented`.
 */
export function Tabs({ x, y, w, items, picked, focusIndex = -1 }: { x: number; y: number; w: number; items: readonly string[]; picked: number; focusIndex?: number }) {
  const run = useRef<HTMLDivElement>(null);
  const places = useRef<TabPlaces | null>(null);
  const at = focusIndex >= 0 ? focusIndex : picked;
  useLayoutEffect(() => {
    const el = run.current;
    if (!el || !items.length) return;
    const key = `${items.join("\u0000")}|${typeKey()}`;
    if (places.current?.key !== key) {
      const tabs = Array.from(el.children) as HTMLElement[];
      places.current = { key, ends: tabs.map((t) => ({ left: t.offsetLeft, right: t.offsetLeft + t.offsetWidth })) };
    }
    const ends = places.current.ends;
    const total = ends[ends.length - 1]?.right ?? 0;
    // Keep `at` in view with one tab of room after it, never past the ends.
    const room = ends[Math.min(Math.max(0, at) + 1, ends.length - 1)]?.right ?? 0;
    const offset = Math.max(0, Math.min(total - w, room - w));
    el.style.transform = `translate3d(${-offset}px,0,0)`;
  });
  return (
    <div class="sg-tabs" style={{ left: `${x}px`, top: `${y}px`, width: `${w}px` }}>
      <div class="sg-tabs-run" ref={run} style={{ gap: `${TAB.gap}px` }}>
        {items.map((label, i) => (
          <span key={i} class={`sg-tab${i === picked ? " is-picked" : ""}${i === focusIndex ? " is-focus" : ""}`} style={{ minWidth: `${TAB.w}px` }}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The home row's poster size (an opened card's titles); `gap` is between two posters. */
export const POSTER = { w: 252, h: 378, gap: 26 } as const;
/** A 16:9 still with its title on the art: Continue watching, episodes. */
export const LANDSCAPE = { w: 448, h: 252, gap: 26 } as const;

interface TileArt {
  x: number;
  y: number;
  src: string;
  focused?: boolean;
  /** Small label top left ("4K", "▶ Resume"). */
  badge?: string;
  /** Watched fraction, 0..1. */
  progress?: number;
  watched?: boolean;
  /** Times the standard size (a host's size setting). */
  scale?: number;
  class?: string;
  /** The skeleton while the art loads (MediaTile); on unless said. */
  skeleton?: boolean;
}

/** A portrait poster at the home row's size, art only: the title goes in an `InfoPanel`, fixed beside the row. */
export function PosterTile({ scale = 1, ...t }: TileArt) {
  return <MediaTile {...t} w={Math.round(POSTER.w * scale)} h={Math.round(POSTER.h * scale)} />;
}

/** A landscape still with the title and a line on the art: every Continue watching row, and episodes. */
export function LandscapeTile({ scale = 1, title, sub, ...t }: TileArt & { title?: string; sub?: string }) {
  return <MediaTile {...t} w={Math.round(LANDSCAPE.w * scale)} h={Math.round(LANDSCAPE.h * scale)} title={title} sub={sub} />;
}

export interface PreviewListItem {
  key: string;
  title: string;
  /** Over this line, naming it and those after it: read, never focused. */
  heading?: string;
  /** A line under the title: the current value of a setting, a light's state. */
  sub?: string;
  /** Right of the title: a short value ("On", "40%"). */
  meta?: string;
  /** A dot before the title. */
  color?: string;
  /** A line icon before the title, in place of the dot. */
  icon?: IconName;
  /** Switched on (a light effect, a setting that is On): the dot, the value and the line under the title take the accent, so the state reads at a glance. */
  lit?: boolean;
}

export interface PreviewListProps {
  x: number;
  y: number;
  w: number;
  h: number;
  items: readonly PreviewListItem[];
  /** The line under the remote, or -1 while the remote is elsewhere (in the preview, in the header). */
  focusIndex: number;
  /** The line the preview shows while the remote is not on the list; default the focused line, else the first. */
  shown?: number;
  /** Which side the list is on; the preview takes the rest. Default left. */
  side?: "left" | "right";
  listW?: number;
  /** Over the list: what it is ("Appearance", "Living room"). */
  kicker?: ComponentChildren;
  /** The preview of the shown line, on its own glass beside the list: a small mock of the screen, a light's state. */
  preview: ComponentChildren;
  /** The preview has the remote (it has controls of its own): its panel takes the focus sheet's hairline. */
  previewFocused?: boolean;
}

/**
 * A compact list on one side and a preview of the focused line on the other (Settings and Lights, wave 3). The list
 * scrolls by transform to keep the focused line in view and draws only the lines in view; its lines have no frost, as
 * they move with every key. The two panels are fixed, so their frost never swaps. The host owns the focus and the keys.
 */
export function PreviewList({ x, y, w, h, items, focusIndex, shown, side = "left", listW = PREVIEW_LIST.listW, kicker, preview, previewFocused }: PreviewListProps) {
  const L = PREVIEW_LIST;
  const listX = side === "left" ? x : x + w - listW;
  const previewX = side === "left" ? x + listW + L.split : x;
  const previewW = w - listW - L.split;
  const top = kicker != null ? L.head : L.pad;
  const area = h - top - L.pad;
  const { tops, offset, from, to } = previewListView(items, focusIndex >= 0 ? focusIndex : (shown ?? 0), area);
  return (
    <>
      <Glass x={listX} y={y} w={listW} h={h} class="sg-plist">
        {kicker != null && <Kicker class="sg-plist-kicker">{kicker}</Kicker>}
        <div class="sg-clip" style={{ left: "0px", top: `${top}px`, width: `${listW}px`, height: `${area}px` }}>
          <div class="sg-scroll" style={{ transform: `translate3d(0,${-offset}px,0)` }}>
            {items.slice(from, to).map((it, k) => {
              const i = from + k;
              return [
                it.heading ? (
                  <Kicker key={`${it.key}:heading`} class="sg-plist-heading" style={{ top: `${tops[i] - L.heading}px`, width: `${listW - 4 * L.pad}px` }}>
                    {it.heading}
                  </Kicker>
                ) : null,
                <ListCard
                  key={it.key}
                  x={L.pad}
                  y={tops[i]}
                  w={listW - 2 * L.pad}
                  h={L.row}
                  frost={false}
                  class={`sg-plist-line${i === (shown ?? -1) && focusIndex < 0 ? " is-picked" : ""}${it.lit ? " is-lit" : ""}`}
                  focused={i === focusIndex}
                  title={it.title}
                  sub={it.sub}
                  meta={it.meta}
                  color={it.color}
                  icon={it.icon}
                />,
              ];
            })}
          </div>
        </div>
      </Glass>
      <Glass x={previewX} y={y} w={previewW} h={h} class={`sg-plist-preview${previewFocused ? " is-active" : ""}`}>
        {preview}
      </Glass>
    </>
  );
}
