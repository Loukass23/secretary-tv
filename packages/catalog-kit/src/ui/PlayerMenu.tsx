import { keyName, tr } from "@secretary/tv-kit";
import { Glass, GlassRoot, MENU, MenuLines } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { type MenuKey, menuAt, type MenuPage, type MenuRow, openingRow, startMenu, stepMenu, TOP_PAGE, windowRows } from "../lib/playermenu.ts";

const W = 620;
const HEAD_H = 120;
const SHOWN = 8;
const MENU_KEYS = new Set(["Up", "Down", "Left", "Right", "Enter", "Back"]);

/**
 * The player's options (Up opens it): one smoked glass panel on the right, a list of pages (Audio, Picture, Room, Info).
 * It takes every key while open, like the control centre: Up and Down move, OK opens a page or chooses, Left and Right
 * cycle a value, Back goes up a page and then closes. The video plays on behind it; the panel is flat glass with no frost.
 */
export function PlayerMenu({
  open,
  pageOf,
  heading,
  onPick,
  onClose,
  start = TOP_PAGE,
}: {
  /** The page it opens on (the pause menu's Subtitles or Audio); Back from there closes it. */
  start?: string;
  open: boolean;
  pageOf(id: string): MenuPage | undefined;
  heading: string;
  onPick(page: string, row: MenuRow, dir: -1 | 0 | 1): void;
  onClose(): void;
}) {
  const [nav, setNav] = useState(startMenu);
  const navRef = useRef(nav);
  navRef.current = nav;
  // The props change under the key handler (a pick checks another row), so it reads the latest through a ref.
  const latest = useRef({ pageOf, onPick, onClose });
  latest.current = { pageOf, onPick, onClose };

  useEffect(() => {
    if (open) setNav(menuAt(start, pageOf));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const name = keyName(e);
      if (!name || name === "ChannelUp") return;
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
  const h = HEAD_H + Math.max(1, win.rows.length) * MENU.step + MENU.pad;
  return (
    <GlassRoot mode="flat" class="pm-root">
      <Glass x={1920 - 80 - W} y={60} w={W} h={h} frost={false} class={`pm${open ? " is-open" : ""}`}>
        <div class="pm-head">
          <span class="pm-title">{page?.title ?? ""}</span>
          <span class="pm-sub">{heading}</span>
        </div>
        <MenuLines
          top={HEAD_H}
          lines={win.rows.map((row) => ({ id: row.id, label: row.label, picked: row.checked, meter: row.meter, value: row.go ? `${row.value ?? ""} ›` : row.value }))}
          at={open ? nav.row - win.from : -1}
        />
        {!rows.length && <div class="pm-empty">{page?.empty ?? tr("Nothing here")}</div>}
      </Glass>
    </GlassRoot>
  );
}

export { openingRow };
