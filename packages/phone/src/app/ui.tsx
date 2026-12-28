import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { extractPalette, type Palette } from "@secretary/tv-kit/src/glass/palette.ts";
import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";
import type { Title } from "./data.ts";
import { Icon, type IconName } from "./icons.tsx";
import { createStore, useStore } from "./store.ts";

// --- Pictures --------------------------------------------------------------------------------------------------------

const METAHUB = "https://images.metahub.space";
/** Sharper than the TV's: a phone has three dots where a TV has one. */
export const posterOf = (t: Pick<Title, "id" | "poster">) => (t.poster ? t.poster.replace("/poster/small/", "/poster/medium/") : t.id.startsWith("tt") ? `${METAHUB}/poster/medium/${t.id}/img` : undefined);
export const backdropOf = (t: Pick<Title, "id" | "background">) => t.background ?? (t.id.startsWith("tt") ? `${METAHUB}/background/medium/${t.id}/img` : undefined);

/** A picture that fades in, over the title's name for as long as there is none. */
export function Picture({ src, name, eager }: { src?: string; name: string; eager?: boolean }) {
  // Kept with the picture it speaks of: one from the cache is there before an effect could say it is awaited.
  const [seen, setSeen] = useState<{ src?: string; is: "in" | "none" }>({ is: "none" });
  const state = !src ? "none" : seen.src === src ? seen.is : "wait";
  return (
    <>
      {state === "none" && <span class="noart">{name}</span>}
      {src && state !== "none" && (
        <img src={src} alt="" class={state === "in" ? "is-in" : ""} loading={eager ? "eager" : "lazy"} decoding="async" referrerpolicy="no-referrer" draggable={false} onLoad={() => setSeen({ src, is: "in" })} onError={() => setSeen({ src, is: "none" })} />
      )}
    </>
  );
}

export function Avatar({ name, color, img, size = 36 }: { name: string; color?: string; img?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [img]);
  return (
    <span class="avatar" style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px`, backgroundColor: color ?? "var(--sg-raised)" }} aria-hidden="true">
      {img && !broken ? <img src={img} alt="" referrerpolicy="no-referrer" onError={() => setBroken(true)} /> : name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

// --- The room's light: the page behind everything takes the colour of the artwork in view -----------------------------

const light = createStore<Palette | null>(null);
const palettes = new Map<string, Palette | null>();

/** Lights the page from a picture, for as long as the caller shows it. A picture that may not be read leaves it as it is. */
export function useLight(src: string | undefined, on = true): void {
  useEffect(() => {
    if (!src || !on) return;
    const hit = palettes.get(src);
    if (hit !== undefined) return light.set(hit);
    let live = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [32, 18];
      const g = c.getContext("2d", { willReadFrequently: true });
      if (!g) return;
      g.drawImage(img, 0, 0, 32, 18);
      try {
        palettes.set(src, extractPalette(g.getImageData(0, 0, 32, 18).data, 32, 18));
      } catch {
        palettes.set(src, null);
      }
      if (live) light.set(palettes.get(src) ?? null);
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src, on]);
}

export function Backdrop() {
  const p = useStore(light);
  const [a, b] = p ? [p.accent, p.lights[1]] : [[226, 112, 58], [122, 52, 22]];
  return <div class="backdrop" style={{ "--a": a.join(" "), "--b": b.join(" ") }} aria-hidden="true" />;
}

// --- Touch -----------------------------------------------------------------------------------------------------------

const HOLD_MS = 420;

/** A tap, and a longer press for the menu. A finger that moves is scrolling and does neither. */
export function usePress(onTap: () => void, onHold?: () => void) {
  const s = useRef({ timer: 0, x: 0, y: 0, held: false });
  const stop = () => {
    clearTimeout(s.current.timer);
    s.current.timer = 0;
  };
  useEffect(() => stop, []);
  return {
    onPointerDown(e: PointerEvent) {
      s.current.held = false;
      if (!onHold || e.button !== 0) return;
      [s.current.x, s.current.y] = [e.clientX, e.clientY];
      s.current.timer = window.setTimeout(() => {
        s.current.held = true;
        navigator.vibrate?.(12);
        onHold();
      }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => void (s.current.timer && Math.hypot(e.clientX - s.current.x, e.clientY - s.current.y) > 8 && stop()),
    onPointerUp: stop,
    onPointerCancel: stop,
    onContextMenu(e: MouseEvent) {
      if (!onHold) return;
      e.preventDefault();
      // A mouse's right button, and the keyboard's menu key, ask for the same.
      if (!s.current.held && !s.current.timer) onHold();
    },
    onClick(e: MouseEvent) {
      if (s.current.held) return void ((s.current.held = false), e.preventDefault());
      onTap();
    },
  };
}

// --- Pieces ----------------------------------------------------------------------------------------------------------

export function Button({ icon, children, primary, quiet, busy, ...rest }: { icon?: IconName; children?: ComponentChildren; primary?: boolean; quiet?: boolean; busy?: boolean; onClick?: () => void; disabled?: boolean; type?: "button" | "submit"; label?: string; pressed?: boolean }) {
  const { label, pressed, ...props } = rest;
  return (
    <button type="button" {...props} disabled={rest.disabled || busy} aria-label={label} aria-pressed={pressed} class={`btn${primary ? " is-primary" : ""}${quiet ? " is-quiet" : ""}${children ? "" : " is-round"}${pressed ? " is-on" : ""}`}>
      {icon && <Icon name={icon} size={children ? 20 : 22} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function Segmented<T extends string>({ label, items, value, onPick }: { label: string; items: { id: T; label: string }[]; value: T; onPick: (id: T) => void }) {
  return (
    <div class="segs" role="group" aria-label={label}>
      {items.map((i) => (
        <button key={i.id} type="button" aria-pressed={i.id === value} onClick={() => onPick(i.id)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export const Spinner = ({ label }: { label?: string }) => (
  <div class="wait" role="status">
    <i />
    <span class={label ? "" : "sr"}>{label ?? tr("Loading…")}</span>
  </div>
);

export function Empty({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Field({ label, onValue, hint, ...input }: { label: string; value: string; onValue: (v: string) => void; hint?: string; type?: string; placeholder?: string; maxLength?: number; inputMode?: "numeric" | "text"; autocomplete?: string }) {
  const id = useId();
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <input id={id} {...input} autocapitalize="none" autocorrect="off" spellcheck={false} onInput={(e) => onValue(e.currentTarget.value)} />
      {hint && <small>{hint}</small>}
    </div>
  );
}

// --- What comes over the page ----------------------------------------------------------------------------------------

/** A sheet from the bottom: a native dialog, so focus stays inside and the phone's Back closes it. */
export function Sheet({ title, sub, art, wide, onClose, children }: { title: string; sub?: string; art?: string; /** The picture is a still, not a poster. */ wide?: boolean; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [leaving, setLeaving] = useState(false);
  const close = () => setLeaving(true);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(onClose, 180);
    return () => clearTimeout(t);
  }, [leaving]);
  return (
    <dialog ref={ref} class={`sheet${leaving ? " is-leaving" : ""}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => e.target === ref.current && close()}>
      <div class="sheet-in">
        <header>
          {art && <span class={`thumb${wide ? " is-wide" : ""}`}><Picture src={art} name="" eager /></span>}
          <span>
            <h2 id={id}>{title}</h2>
            {sub && <small>{sub}</small>}
          </span>
          <Button icon="close" quiet label={tr("Close")} onClick={close} />
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Line({ icon, title, sub, value, on, danger, onClick, disabled }: { icon?: IconName; title: string; sub?: string; value?: string; on?: boolean; danger?: boolean; onClick?: () => void; disabled?: boolean }) {
  const body = (
    <>
      {icon && <Icon name={icon} size={22} />}
      <span class="line-text">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      {value && <em>{value}</em>}
      {on && <Icon name="check" size={20} />}
    </>
  );
  return onClick ? <button type="button" class={`line${danger ? " is-danger" : ""}`} disabled={disabled} onClick={onClick}>{body}</button> : <div class="line">{body}</div>;
}

export interface Way {
  label: string;
  run: () => void;
}
/** On or off, with what it is about beside it. */
export function Toggle({ icon, title, sub, on, onChange }: { icon?: IconName; title: string; sub?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" class="line" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      {icon && <Icon name={icon} size={22} />}
      <span class="line-text">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      <i class="switch" />
    </button>
  );
}

/** The height of a row, which is what a finger has to pass to change places. */
const ROW = 68;
const EDGE = 96;

export interface DragRow {
  key: string;
  /** For the ear: what is moved. */
  name: string;
  node: ComponentChildren;
}

/** Rows put in order by their handle: dragged, or with the arrow keys. */
export function DragList({ label, rows, onOrder }: { label: string; rows: readonly DragRow[]; onOrder: (keys: string[]) => void }) {
  const [drag, setDrag] = useState<{ key: string; from: number; to: number; dy: number } | null>(null);
  const [told, setTold] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const hand = useRef({ y: 0, now: 0, top: 0, frame: 0 });
  const put = (from: number, to: number) => {
    if (to === from || to < 0 || to >= rows.length) return;
    const keys = rows.map((r) => r.key);
    keys.splice(to, 0, ...keys.splice(from, 1));
    setTold(tr("{name}: place {n} of {all}", { name: rows[from].name, n: to + 1, all: rows.length }));
    onOrder(keys);
  };
  useEffect(() => () => cancelAnimationFrame(hand.current.frame), []);
  const begin = (e: PointerEvent, key: string, from: number) => {
    if (e.button !== 0) return;
    const page = list.current?.closest<HTMLElement>(".screen");
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    navigator.vibrate?.(8);
    hand.current = { y: e.clientY, now: e.clientY, top: page?.scrollTop ?? 0, frame: 0 };
    setDrag({ key, from, to: from, dy: 0 });
    // The page moves on when the finger rests near its end.
    const follow = () => {
      const h = hand.current;
      if (page) {
        const past = h.now < EDGE ? h.now - EDGE : h.now > innerHeight - EDGE * 1.4 ? h.now - innerHeight + EDGE * 1.4 : 0;
        if (past) page.scrollTop += past / 9;
      }
      const dy = h.now - h.y + (page?.scrollTop ?? 0) - h.top;
      setDrag((d) => d && (d.dy === dy ? d : { ...d, dy, to: Math.max(0, Math.min(rows.length - 1, d.from + Math.round(dy / ROW))) }));
      h.frame = requestAnimationFrame(follow);
    };
    hand.current.frame = requestAnimationFrame(follow);
  };
  const end = (keep: boolean) => {
    cancelAnimationFrame(hand.current.frame);
    if (drag && keep) put(drag.from, drag.to);
    setDrag(null);
  };
  const shift = (i: number) => {
    if (!drag) return undefined;
    if (i === drag.from) return `translateY(${drag.dy}px)`;
    return i > drag.from && i <= drag.to ? `translateY(${-ROW}px)` : i < drag.from && i >= drag.to ? `translateY(${ROW}px)` : undefined;
  };
  return (
    <>
      <ul ref={list} class={`group drag${drag ? " is-dragging" : ""}`} aria-label={label}>
        {rows.map((r, i) => (
          <li key={r.key} class={drag?.key === r.key ? "is-held" : ""} style={{ transform: shift(i) }}>
            {r.node}
            <button
              type="button" class="grip" aria-label={tr("Move {name}", { name: r.name })}
              onPointerDown={(e) => begin(e, r.key, i)} onPointerMove={(e) => void (hand.current.now = e.clientY)} onPointerUp={() => end(true)} onPointerCancel={() => end(false)}
              onKeyDown={(e) => { const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (by) (e.preventDefault(), put(i, i + by)); }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <Icon name="grip" size={22} />
            </button>
          </li>
        ))}
      </ul>
      <span class="sr" role="status">{told}</span>
    </>
  );
}

const note = createStore<{ text: string; n: number; way?: Way } | null>(null);
let count = 0;
/** A short word at the bottom, gone after a moment; `way`: what can be done about it, for a little longer. */
export const say = (text: string, way?: Way): void => note.set({ text, n: ++count, way });

export function Toast() {
  const t = useStore(note);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => note.set(null), t.way ? 7000 : 2800);
    return () => clearTimeout(h);
  }, [t]);
  return (
    <div class="toast-place" role="status" aria-live="polite">
      {t && (
        <p class="toast" key={t.n}>
          {t.text}
          {t.way && <button type="button" onClick={() => (note.set(null), t.way!.run())}>{t.way.label}</button>}
        </p>
      )}
    </div>
  );
}
