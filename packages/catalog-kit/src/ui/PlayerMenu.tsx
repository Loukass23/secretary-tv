import { keyName, tr } from "@secretary/tv-kit";
import { Glass, GlassRoot, MENU, MenuLines } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type MenuKey, menuAt, type MenuPage, type MenuRow, type MenuState, stepMenu, windowRows } from "../lib/playermenu.ts";

const W = 620;
const HEAD_H = 88;
/** Two lines of a note, where a page has any: the panel keeps its size as the remote moves. */
const NOTE_H = 84;
/** Six, so that the subtitles have their place over the list, whatever their size (player.css `.ply-cap`). */
const SHOWN = 6;
/** As far from the screen's edges as the bar. */
const EDGE = 80;
const MENU_KEYS = new Set(["Up", "Down", "Left", "Right", "Enter", "Back"]);

/**
 * The list a button of the player's bar opens (Subtitles, Sound, Picture, More), just above it: one smoked glass panel that
 * grows up from `bottom`. It takes every key while open: Up and Down move, OK opens a page or chooses, Left and Right cycle a
 * value, Back goes up a page and then closes. The video plays on behind it; the panel is flat glass with no frost.
 */
export function PlayerMenu({
  open,
  pageOf,
  onPick,
  onClose,
  start,
  x,
  bottom,
}: {
  /** The page it opens on; Back from there closes it. */
  start: string;
  open: boolean;
  /** The button's left edge, and where the list ends over the bar. */
  x: number;
  bottom: number;
  pageOf(id: string): MenuPage | undefined;
  onPick(page: string, row: MenuRow, dir: -1 | 0 | 1): void;
  onClose(): void;
}) {
  const [nav, setNav] = useState<MenuState>({ stack: [start], row: 0 });
  const navRef = useRef(nav);
  navRef.current = nav;
  // The props change under the key handler (a pick checks another row), so it reads the latest through a ref.
  const latest = useRef({ pageOf, onPick, onClose });
  latest.current = { pageOf, onPick, onClose };

  // Before it is painted, or it would come up with the lines of the list before it.
  useLayoutEffect(() => {
    if (open) setNav(menuAt(start, pageOf));
  }, [open, start]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const name = keyName(e);
      if (!name || name === "ChannelUp" || name === "SearchVoice") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (!MENU_KEYS.has(name)) return;
      const step = stepMenu(navRef.current, name as MenuKey, latest.current.pageOf);
      if (step.close) return latest.current.onClose();
      setNav(step.state);
      if (step.pick) latest.current.onPick(step.pick.page, step.pick.row, step.pick.dir);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  const page = pageOf(nav.stack[nav.stack.length - 1]);
  const rows = page?.rows ?? [];
  const win = windowRows(rows, nav.row, SHOWN);
  const noted = rows.some((r) => r.note);
  const linesEnd = HEAD_H + Math.max(1, win.rows.length) * MENU.step;
  const h = linesEnd + (noted ? NOTE_H : 0) + MENU.pad;
  return (
    <GlassRoot mode="flat" class="pm-root">
      <Glass x={Math.max(EDGE, Math.min(1920 - EDGE - W, x))} y={bottom - h} w={W} h={h} frost={false} class={`pm${open ? " is-open" : ""}`}>
        <span class="pm-title">{page?.title ?? ""}</span>
        <MenuLines
          top={HEAD_H}
          lines={win.rows.map((row) => ({ id: row.id, label: row.label, picked: row.checked, meter: row.meter, value: row.go ? `${row.value ?? ""} ›` : row.value }))}
          at={open ? nav.row - win.from : -1}
        />
        {noted && (
          <div class="pm-note" style={{ top: `${linesEnd + 8}px` }}>
            {rows[nav.row]?.note}
          </div>
        )}
        {!rows.length && <div class="pm-empty">{page?.empty ?? tr("Nothing here")}</div>}
      </Glass>
    </GlassRoot>
  );
}
