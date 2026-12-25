// The Secretary home screen (docs/launcher.md): the person top left, a small clock and quiet buttons top right, and one row of
// content cards, the Assistant first, then the weather, Calendar, Recent and one per app, running off the right
// edge. App.tsx renders the shared bottom AssistantDock and ConversationOverlay across screens.
import { useRef } from "preact/hooks";
import { centreScroll, isAndroid } from "@secretary/tv-kit";
import { Glass, Glow, Header, type HeaderButton, Icon, type IconName, Scroller, type WaveState } from "@secretary/tv-kit/src/glass/index.ts";
import { type CardStyle, LAYOUT_LABEL, LAYOUTS, type StyleMenu } from "./card-style.ts";
import { CARD_H, columnShape, expands, isNear, itemBox, LABEL_H, RowCard, type RowColumn, rowLayout } from "./cards.tsx";
import { WATCH_TOGETHER } from "./config.ts";
import { homeConfigured } from "./home-control.ts";
import { MoodStrip, type MoodStripView } from "./mood-strip.tsx";
import { moodIcon } from "./moods.ts";
import { AllApps, Shelf, shelfMenuAt } from "./shelf.tsx";
import type { ShelfItem } from "./shelf.ts";
import { type Focus, HEADER_BELL, HEADER_PROFILE, headerItems } from "./nest-nav.ts";

const PAD = 80;
// On Android the picture mode is the TV's the device is plugged into, reached only through SmartThings.
export const HEADER_ITEMS = headerItems(WATCH_TOGETHER, !isAndroid() || homeConfigured());
export const HEADER_ORDER = HEADER_ITEMS.filter((i) => i !== HEADER_PROFILE);

/** Each header button's icon, by its nest-nav number (1 Watch together ... 7 the bell). */
const ICONS = (pictureMode: string | undefined, soundOn: boolean | undefined, mood: string | null): readonly IconName[] => [
  "party",
  "party",
  "search",
  moodIcon(mood),
  pictureIcon(pictureMode),
  soundOn === false ? "hifi-off" : "hifi",
  "settings",
  "bell",
];

/**
 * The header's buttons, as home draws them and as every other screen and panel draws them (catalog-kit host.ts). The
 * lights button shows the active mood's icon (moods.ts moodIcon), the plain bulb before any.
 */
export const headerButtons = (pictureMode: string | undefined, soundOn: boolean | undefined, open: number, mood: string | null = null): HeaderButton[] => {
  const icons = ICONS(pictureMode, soundOn, mood);
  return HEADER_ORDER.map((i) => ({ key: String(i), icon: icons[i], badge: i === HEADER_BELL ? open : undefined }));
};

function pictureIcon(mode: string | undefined): IconName {
  const m = (mode ?? "").toLowerCase();
  return m.startsWith("dynamic") ? "picture-bright" : m.startsWith("eco") ? "picture-dim" : "picture";
}

const ROW = { x: PAD, y: 236, h: LABEL_H + CARD_H + 240 };
/** What the row's cards are centred in: the screen between its insets. */
const VIEW_W = 1920 - 2 * PAD;
const MENU = { x: PAD, y: 150, w: 480, item: 76 };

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
  links?: readonly { icon: IconName; off?: boolean }[];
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
  /** The mood strip under the lights button, while it is open (focus area "moods"). */
  moodStrip?: Omit<MoodStripView, "at"> | null;
  /** The app shelf's tiles (none: no shelf), and All apps' while it is open. */
  shelf?: readonly ShelfItem[];
  apps?: readonly ShelfItem[] | null;
  /** A mark over a row too long for the screen says where the remote is in it; never on a child's home. */
  marks?: boolean;
  /** The menu on an app (a long OK), and the app being moved. */
  appMenu?: TileMenu | null;
  movingApp?: string | null;
}

const INFO_H = 36;
const menuTop = (info: readonly string[]) => (info.length ? 22 + info.length * INFO_H + 20 : 12);

function Links({ links }: { links: readonly { icon: IconName; off?: boolean }[] }) {
  return (
    <span class="nest-links">
      {links.map((l) => (
        <span key={l.icon} class="nest-link">
          <Icon name={l.icon} />
          {l.off && <b class="nest-link-off" />}
        </span>
      ))}
    </span>
  );
}

const STYLE_W = 460;
const STYLE_LINE = 72;

function CardStyleMenu({ m, x, y, name }: { m: StyleMenu; x: number; y: number; name: string }) {
  const lines = [...LAYOUTS.map((l) => LAYOUT_LABEL[l]), "Move", "Remove from home"];
  return (
    <Glass x={x} y={y} w={STYLE_W} h={96 + lines.length * STYLE_LINE + 24} class="nest-menu nest-style">
      <span class="nest-kicker nest-style-head">{name} · card style</span>
      {lines.map((label, i) => (
        <span
          key={i}
          class={`nest-menu-item${m.line === i ? " is-focus" : ""}${LAYOUTS[i] === m.style.layout ? " is-picked" : ""}`}
          style={{ top: `${76 + i * STYLE_LINE}px` }}
        >
          {label}
        </span>
      ))}
    </Glass>
  );
}

export interface CardMenu {
  key: string;
  line: number;
}

export interface TileMenu {
  name: string;
  lines: { id: string; label: string }[];
  at: number;
}

function TitleTileMenu({ m }: { m: TileMenu }) {
  return (
    <Glass x={1920 - PAD - STYLE_W} y={ROW.y + LABEL_H} w={STYLE_W} h={96 + m.lines.length * STYLE_LINE + 24} class="nest-menu nest-style">
      <span class="nest-kicker nest-style-head">{m.name}</span>
      {m.lines.map((l, i) => (
        <span key={l.id} class={`nest-menu-item${m.at === i ? " is-focus" : ""}`} style={{ top: `${76 + i * STYLE_LINE}px` }}>
          {l.label}
        </span>
      ))}
    </Glass>
  );
}

/** The menu on an app: over its tile on the shelf, or at the side of All apps. */
function AppMenu({ m, at }: { m: TileMenu; at: number }) {
  const h = 96 + m.lines.length * STYLE_LINE + 24;
  const { x, y } = at >= 0 ? shelfMenuAt(at, STYLE_W, h) : { x: 1920 - PAD - STYLE_W, y: 320 };
  return (
    <Glass x={x} y={y} w={STYLE_W} h={h} class="nest-menu nest-style">
      <span class="nest-kicker nest-style-head">{m.name}</span>
      {m.lines.map((l, i) => (
        <span key={l.id} class={`nest-menu-item${m.at === i ? " is-focus" : ""}`} style={{ top: `${76 + i * STYLE_LINE}px` }}>
          {l.label}
        </span>
      ))}
    </Glass>
  );
}

function RemoveMenu({ m, x, y, name }: { m: CardMenu; x: number; y: number; name: string }) {
  const lines = ["Move", "Remove from home"];
  return (
    <Glass x={x} y={y} w={STYLE_W} h={96 + lines.length * STYLE_LINE + 24} class="nest-menu nest-style">
      <span class="nest-kicker nest-style-head">{name}</span>
      {lines.map((label, i) => (
        <span key={label} class={`nest-menu-item${m.line === i ? " is-focus" : ""}`} style={{ top: `${76 + i * STYLE_LINE}px` }}>
          {label}
        </span>
      ))}
    </Glass>
  );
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

export function Home({ focus, time, ask, menu, menuInfo = [], links = [], glow, columns, open, status, me, styleMenu, removeMenu, tileMenu, moving, pictureMode, soundOn, mood = null, moodStrip, shelf = NO_SHELF, apps = null, marks = true, appMenu = null, movingApp = null }: Props) {
  const on = (area: Focus["area"], i: number) => focus?.area === area && focus.i === i;
  const openCol = focus?.area === "row" && focus.inside && expands(columns[focus.col ?? 0]) ? (focus.col ?? 0) : -1;
  const layout = rowLayout(columns, openCol);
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

  return (
    <>
      <Header
        time={time}
        person={{ name: me?.name ?? "Secretary", sub: status || <Links links={links} />, color: me?.color, img: me?.img }}
        buttons={headerButtons(pictureMode, soundOn, open, mood)}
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
              behind={pickedCol >= 0 && pickedCol !== c && menuKey == null}
            />
          ))}
        </Scroller>
      </div>

      {shelf.length > 0 && <Shelf items={shelf} at={focus?.area === "shelf" ? focus.i : -1} gone={openCol >= 0 || focus?.area === "apps" || focus?.area === "ask" || ask.full || ask.wave !== "idle"} moving={movingApp} />}
      {apps && focus?.area === "apps" && <AllApps items={apps} at={focus.i} />}
      {appMenu && <AppMenu m={appMenu} at={focus?.area === "shelf" ? focus.i : -1} />}

      {tileMenu && <TitleTileMenu m={tileMenu} />}
      {menuKey && !moving && (() => {
        const c = columns.findIndex((k) => k.key === menuKey);
        if (c < 0) return null;
        const cardX = ROW.x + layout.x[c] - rowScroll;
        const right = cardX + columnShape(columns[c]).w + 28;
        const mx = right + STYLE_W > 1920 - PAD ? cardX - STYLE_W - 28 : right;
        const k = columns[c];
        const name = k.kind === "media" ? k.name : k.label;
        return styleMenu ? <CardStyleMenu m={styleMenu} x={mx} y={ROW.y + LABEL_H} name={name} /> : <RemoveMenu m={removeMenu!} x={mx} y={ROW.y + LABEL_H} name={name} />;
      })()}
      {moodStrip && <MoodStrip {...moodStrip} at={focus?.area === "moods" ? focus.i : -1} />}
      {menu && (
        <Glass x={MENU.x} y={MENU.y} w={MENU.w} h={menuTop(menuInfo) + menu.length * MENU.item + 12} class="nest-menu">
          {menuInfo.map((line, i) => (
            <small key={line} class="nest-menu-info" style={{ top: `${22 + i * INFO_H}px` }}>
              {line}
            </small>
          ))}
          {menu.map((m, i) => (
            <span key={m} class={`nest-menu-item${on("menu", i) ? " is-focus" : ""}`} style={{ top: `${menuTop(menuInfo) + i * MENU.item}px` }}>
              {m}
            </span>
          ))}
        </Glass>
      )}
    </>
  );
}
