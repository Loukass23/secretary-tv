// The search keyboard in its glass panel on the right, for Secretary's search and YouTube's: the field, the keys, and a QR
// code that opens a phone keyboard on Secretary Desk (phone-keys.ts) whose typing lands in the field.
import { getTvInputBridge, tr } from "@secretary/tv-kit";
import { Glass } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useMemo, useState } from "preact/hooks";
import { phoneUrl, typeCode, watchPhone } from "./phone-keys.ts";
import { QrCode } from "./qr.tsx";
import { KEY_COLS, KEY_ROWS, type SearchFocus, typeKey } from "./search-nav.ts";

/** The keyboard panel, right; `pad` is its inner margin. */
export const PANEL = { x: 1360, y: 150, w: 480, pad: 24 } as const;
const FIELD_H = 72;
const KEY = { w: 64, h: 60, gap: 8 } as const;
const KEYS_Y = PANEL.pad + FIELD_H + 24;
const ACTIONS_Y = KEYS_Y + (KEY_ROWS.length - 1) * (KEY.h + KEY.gap);
const QR = { size: 168, y: ACTIONS_Y + KEY.h + 32 } as const;

/** The typed text from every way in but the panel's own keys: the phone, the TV's keyboard and a USB one. */
export function useTyping(initial: string, desk: string | undefined, active = true) {
  const [text, setText] = useState(initial);
  const [ime, setIme] = useState(false);
  // The phone keyboard: one code for each time the screen opens.
  const code = useMemo(() => (desk ? typeCode() : ""), [desk]);
  useEffect(() => (desk && active ? watchPhone(desk, code, (t) => setText(t)) : undefined), [desk, code, active]);

  // A physical keyboard types too (a USB keyboard on the TV). Backspace stays Back, as on the
  // workbench's remote; the panel's Delete key deletes.
  useEffect(() => {
    if (ime || !active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.length === 1 && /^[a-z0-9 ]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setText((t) => typeKey(t, e.key === " " ? "space" : e.key.toLowerCase()));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ime, active]);

  const tvKeyboard = () => {
    const opened = getTvInputBridge().open(text, {
      onChange: (v) => setText(v),
      onCommit: (v) => {
        setIme(false);
        setText(v);
      },
      onCancel: () => setIme(false),
    });
    setIme(opened);
  };
  return { text, setText, ime, code, tvKeyboard };
}

export function SearchKeyboard({ text, ime, hint, focus, desk, code }: { text: string; ime: boolean; hint: string; focus: SearchFocus; desk?: string; code: string }) {
  const label: Record<string, string> = { space: tr("Space"), delete: tr("Delete"), clear: tr("Clear") };
  return (
    <Glass x={PANEL.x} y={PANEL.y} w={PANEL.w} h={(desk ? QR.y + QR.size : ACTIONS_Y + KEY.h) + PANEL.pad} class="nest-kb">
      <div class="nest-kb-field" style={{ left: `${PANEL.pad}px`, top: `${PANEL.pad}px`, width: `${PANEL.w - 2 * PANEL.pad}px`, height: `${FIELD_H}px` }}>
        {text ? <span class="nest-kb-text">{text}</span> : <span class="nest-kb-hint">{ime ? tr("Typing on the TV keyboard…") : hint}</span>}
        <i class="nest-kb-caret" />
      </div>
      {KEY_ROWS.map((row, r) =>
        row.map((k, c) => {
          const wide = row.length < KEY_COLS;
          const w = wide ? 2 * KEY.w + KEY.gap : KEY.w;
          return (
            <span
              key={k}
              class={`nest-kb-key${wide ? " is-word" : ""}${focus.area === "keys" && focus.row === r && focus.col === c ? " is-focus" : ""}`}
              style={{ left: `${PANEL.pad + c * (w + KEY.gap)}px`, top: `${KEYS_Y + r * (KEY.h + KEY.gap)}px`, width: `${w}px`, height: `${KEY.h}px` }}
            >
              {label[k] ?? k}
            </span>
          );
        }),
      )}
      {desk && (
        <div class="nest-kb-phone" style={{ left: `${PANEL.pad}px`, top: `${QR.y}px`, width: `${PANEL.w - 2 * PANEL.pad}px` }}>
          <span class="nest-kb-qr">
            <QrCode text={phoneUrl(desk, code)} size={QR.size - 16} />
          </span>
          <span class="nest-kb-phone-text">
            <b>{tr("Type on your phone")}</b>
            <small>{tr("Scan with the camera: your phone's keyboard types here.")}</small>
          </span>
        </div>
      )}
    </Glass>
  );
}
