// The Secretary home screen (docs/launcher.md): the person top left, a small clock and quiet buttons top right, and one row of
// content cards, the Assistant first, then the weather, Calendar, Recent and one per app, running off the right
// edge. App.tsx renders the shared bottom AssistantDock and ConversationOverlay across screens.
import { useRef } from "preact/hooks";
import { centreScroll, isAndroid, tr } from "@secretary/tv-kit";
import { Glow, Header, type HeaderButton, Icon, type IconName, Menu, MENU, menuHeight, type MenuLine, Scroller, Tabs, type WaveState } from "@secretary/tv-kit/src/glass/index.ts";
import { type CardStyle, LAYOUT_LABEL, LAYOUTS, type StyleMenu } from "./card-style.ts";
import { CARD_H, columnShape, expands, isNear, itemBox, LABEL_H, RowCard, type RowColumn, rowLayout } from "./cards.tsx";
import { WATCH_TOGETHER } from "./config.ts";
import { homeConfigured } from "./home-control.ts";
import { MoodStrip, type MoodStripView } from "./mood-strip.tsx";
import { moodIcon } from "./moods.ts";
import { AllApps, Shelf, shelfMenuAt } from "./shelf.tsx";
import type { ShelfItem } from "./shelf.ts";
import { ABOVE, type Focus, HEADER_BELL, HEADER_NIGHT, HEADER_PROFILE, headerItems } from "./nest-nav.ts";

const PAD = 80;
// On Android the picture mode is the TV's the device is plugged into, reached only through SmartThings.
export const HEADER_ITEMS = headerItems(WATCH_TOGETHER, !isAndroid() || homeConfigured());
export const HEADER_ORDER = HEADER_ITEMS.filter((i) => i !== HEADER_PROFILE);
/** A child's: night mode is the TV's there, set from a grown-up's profile. */
export const HEADER_KIDS = HEADER_ITEMS.filter((i) => i !== HEADER_NIGHT);

/** Night mode as the header shows it: a moon for each mode, marked while the screen is dark; null leaves the button out (a child's home). */
export type MoonView = { mode: keyof typeof MOON_ICON; on: boolean } | null;
const MOON_ICON = { off: "clear-night", on: "night", auto: "night-auto" } as const satisfies Record<string, IconName>;
const NO_NIGHT: MoonView = { mode: "off", on: false };

/** Each header button's icon, by its nest-nav number (1 Watch together ... 8 the moon). */
const ICONS = (pictureMode: string | undefined, soundOn: boolean | undefined, mood: string | null, night: keyof typeof MOON_ICON): readonly IconName[] => [
  "party",
  "party",
  "search",
  moodIcon(mood),
  pictureIcon(pictureMode),
  soundOn === false ? "hifi-off" : "hifi",
  "settings",
  "bell",
  MOON_ICON[night],
];

/**
 * The header's buttons, as home draws them and as every other screen and panel draws them (catalog-kit host.ts). The
 * lights button shows the active mood's icon (moods.ts moodIcon), the plain bulb before any; the moon shows
 * night mode's own.
 */
export const headerButtons = (pictureMode: string | undefined, soundOn: boolean | undefined, open: number, mood: string | null = null, night: MoonView = NO_NIGHT): HeaderButton[] => {
  const icons = ICONS(pictureMode, soundOn, mood, night?.mode ?? "off");
  return HEADER_ORDER.filter((i) => night !== null || i !== HEADER_NIGHT).map((i) => ({ key: String(i), icon: icons[i], badge: i === HEADER_BELL ? open : i === HEADER_NIGHT ? night?.on : undefined }));
};

function pictureIcon(mode: string | undefined): IconName {
  const m = (mode ?? "").toLowerCase();
  return m.startsWith("dynamic") ? "picture-bright" : m.startsWith("eco") ? "picture-dim" : "picture";
}

const ROW = { x: PAD, y: 236, h: LABEL_H + CARD_H + 240 };
/** What the row's cards are centred in: the screen between its insets. */
const VIEW_W = 1920 - 2 * PAD;
/** An opened card's tabs, where YouTube has its own (youtube/tabs.tsx). */
const TABS_Y = 142;
/** The profile's menu, under the person. */
const PROFILE_MENU = { x: PAD, y: 150 };

export interface AskView {
  wave: WaveState;
  status: string;
  prompt?: string;
  reply: string;
  turnId: number;
  focused: boolean;
  full: boolean;
}

interface Props {
  focus: Focus | null;
  time: string;
  ask: AskView;
  menu: readonly string[] | null;
  menuInfo?: readonly string[];
  links?: readonly IconName[];
  glow?: string;
  columns: readonly RowColumn[];
  open: number;
  status: string;
  me: { name: string; color?: string; img?: string } | null;
  styleMenu?: StyleMenu | null;
  removeMenu?: CardMenu | null;
  tileMenu?: TileMenu | null;
  moving?: string | null;
  pictureMode?: string;
  soundOn?: boolean;
  /** The active mood's key: the lights button's icon. */
  mood?: string | null;
  night?: MoonView;
  /** The mood strip under the lights button, while it is open (focus area "moods"). */
  moodStrip?: Omit<MoodStripView, "at"> | null;
  /** The app shelf's tiles (none: no shelf), and All apps' while it is open. */
  shelf?: readonly ShelfItem[];
  apps?: readonly ShelfItem[] | null;
  /** A mark under a row too long for the screen says where the remote is in it; never on a child's home. */
  marks?: boolean;
  /** The menu on an app (a long OK), and the app being moved. */
  appMenu?: TileMenu | null;
  movingApp?: string | null;
}

function Links({ links }: { links: readonly IconName[] }) {
  return (
    <span class="nest-links">
      {links.map((icon) => (
        <Icon key={icon} name={icon} />
      ))}
    </span>
  );
}

/** Move, then Remove from home: the last lines of every card's menu. */
const cardLines = (): MenuLine[] => [
  { id: "move", label: tr("Move") },
  { id: "remove", label: tr("Remove from home") },
];
const styleLines = (m: StyleMenu): MenuLine[] => [...LAYOUTS.map((l) => ({ id: l, label: tr(LAYOUT_LABEL[l]), picked: l === m.style.layout })), ...cardLines()];

export interface CardMenu {
  key: string;
  line: number;
}

export interface TileMenu {
  name: string;
  lines: MenuLine[];
  at: number;
}

/** The menu on an app: over its tile on the shelf, or at the side of All apps. */
function AppMenu({ m, at }: { m: TileMenu; at: number }) {
  const place = at >= 0 ? shelfMenuAt(at, MENU.w, menuHeight(m.lines.length)) : { x: 1920 - PAD - MENU.w, y: 320 };
  return <Menu {...place} title={m.name} lines={m.lines} at={m.at} />;
}

const NO_SHELF: readonly ShelfItem[] = [];

/** Where the remote is in a row longer than the screen: a tick a card, the current one in the accent. */
function RowMarks({ n, at, gone }: { n: number; at: number; gone: boolean }) {
  return (
    <div class={`nest-marks${gone ? " is-gone" : ""}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} class={i === at ? "is-on" : undefined} />
      ))}
    </div>
  );
}

export const shownStyle = (m: StyleMenu | null | undefined, key: string, saved: CardStyle): CardStyle => (m?.key === key ? m.style : saved);

export function Home({ focus, time, ask, menu, menuInfo = [], links = [], glow, columns, open, status, me, styleMenu, removeMenu, tileMenu, moving, pictureMode, soundOn, mood = null, night, moodStrip, shelf = NO_SHELF, apps = null, marks = true, appMenu = null, movingApp = null }: Props) {
  const openCol = focus?.area === "row" && focus.inside && expands(columns[focus.col ?? 0]) ? (focus.col ?? 0) : -1;
  const opened = columns[openCol];
  const tabs = opened?.kind === "media" ? opened.tabs : undefined;
  const layout = rowLayout(columns, openCol);
  const buttons = headerButtons(pictureMode, soundOn, open, mood, night);
  const lastCol = useRef(0);
  if (focus?.area === "row") lastCol.current = focus.col ?? 0;
  const colAt = Math.min(lastCol.current, Math.max(0, columns.length - 1));
  // The card the remote is on (or was, while it is elsewhere) sits in the middle; the row's ends rest at the insets.
  const scrollOf = (l: typeof layout) => centreScroll(l.x[colAt] ?? 0, l.w[colAt] ?? 0, VIEW_W, l.width);
  const rowScroll = scrollOf(layout);
  // The cards drawn are those around the screen with every card folded, so the ones beside an opened card slide away.
  const folded = openCol < 0 ? layout : rowLayout(columns);
  const foldedScroll = scrollOf(folded);
  const inside = focus?.area === "row" && focus.inside;
  const focusBox = inside && columns[colAt] && focus.i >= 0 ? itemBox(columns[colAt], focus.i, colAt === openCol) : null;
  const pickedCol = focus?.area === "row" && !inside && !moving && columns[colAt] ? colAt : -1;
  const artCard = pickedCol >= 0 && ["media", "folders"].includes(columns[pickedCol].kind);
  const pickedBox = artCard ? { x: 0, y: 0, w: columnShape(columns[pickedCol]).w, h: CARD_H } : null;
  const box = focusBox ?? pickedBox;
  const glowAt = box ? { x: ROW.x + layout.x[colAt] - rowScroll + box.x, y: ROW.y + LABEL_H + box.y, w: box.w, h: box.h } : null;
  const menuKey = styleMenu?.key ?? removeMenu?.key ?? moving ?? null;
  // A tile's menu is at the right, or at the left when there it would cover the tile it is about and here it does not.
  const aside = 1920 - PAD - MENU.w;
  const tileMenuX = glowAt && glowAt.x + glowAt.w > aside && glowAt.x >= PAD + MENU.w ? PAD : aside;

  return (
    <>
      <Header
        time={time}
        person={{ name: me?.name ?? "Secretary", sub: status || <Links links={links} />, color: me?.color, img: me?.img }}
        buttons={buttons}
        focus={focus?.area !== "header" ? null : focus.i === HEADER_PROFILE ? "person" : HEADER_ORDER.indexOf(focus.i)}
      />

      <div class={`nest-glow${!focusBox && pickedBox ? " is-card" : ""}`}>
        <Glow at={glowAt} src={glow} />
      </div>

      {marks && folded.width > VIEW_W && <RowMarks n={columns.length} at={colAt} gone={openCol >= 0 || ask.full || focus?.area === "apps"} />}

      <div class={`nest-stage${ask.full || focus?.area === "apps" ? " is-away" : ""}`}>
        <Scroller x={0} y={ROW.y} w={1920} h={ROW.h} axis="x" offset={rowScroll}>
          {columns.map((col, c) => !isNear(ROW.x + folded.x[c], folded.w[c], foldedScroll) ? null : (
            <RowCard
              key={col.key}
              col={col}
              x={ROW.x + layout.x[c]}
              page={[ROW.x + layout.x[c] - rowScroll, ROW.y + LABEL_H]}
              picked={focus?.area === "row" && !inside && colAt === c}
              lifted={moving === col.key}
              focus={inside && colAt === c ? focus!.i : null}
              dim={menuKey != null && menuKey !== col.key}
              away={openCol >= 0 && openCol !== c}
              movingApp={movingApp}
              behind={pickedCol >= 0 && pickedCol !== c && menuKey == null}
            />
          ))}
        </Scroller>
      </div>

      {tabs && (
        <div class="nest-open-in">
          <Tabs x={PAD} y={TABS_Y} w={VIEW_W} items={tabs.names} picked={tabs.at} focusIndex={focus?.i === ABOVE ? tabs.at : -1} />
        </div>
      )}

      {shelf.length > 0 && <Shelf items={shelf} at={focus?.area === "shelf" ? focus.i : -1} gone={openCol >= 0 || focus?.area === "apps" || focus?.area === "ask" || ask.full || ask.wave !== "idle"} moving={movingApp} />}
      {apps && focus?.area === "apps" && <AllApps items={apps} at={focus.i} />}
      {appMenu && <AppMenu m={appMenu} at={focus?.area === "shelf" ? focus.i : -1} />}

      {tileMenu && <Menu x={tileMenuX} y={ROW.y + LABEL_H} title={tileMenu.name} lines={tileMenu.lines} at={tileMenu.at} />}
      {menuKey && !moving && (() => {
        const c = columns.findIndex((k) => k.key === menuKey);
        if (c < 0) return null;
        const cardX = ROW.x + layout.x[c] - rowScroll;
        // Beside the card, right of it when there is room, else left; over the edge of one too wide for either.
        const right = cardX + columnShape(columns[c]).w + 28;
        const left = cardX - MENU.w - 28;
        const last = 1920 - PAD - MENU.w;
        const mx = right <= last ? right : left >= PAD ? left : last;
        const k = columns[c];
        const name = k.kind === "media" ? k.name : k.label;
        const m = styleMenu ? { title: tr("{name} · card style", { name }), lines: styleLines(styleMenu), at: styleMenu.line } : { title: name, lines: cardLines(), at: removeMenu!.line };
        return <Menu x={mx} y={ROW.y + LABEL_H} {...m} />;
      })()}
      {moodStrip && <MoodStrip {...moodStrip} buttons={buttons.length} at={focus?.area === "moods" ? focus.i : -1} />}
      {menu && <Menu {...PROFILE_MENU} info={menuInfo} lines={menu.map((label) => ({ id: label, label }))} at={focus?.area === "menu" ? focus.i : -1} />}
    </>
  );
}
