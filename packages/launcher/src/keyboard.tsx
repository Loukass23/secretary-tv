// The search keyboard in its glass panel on the right, for Secretary's search and YouTube's: the field, the keys, and the
// code that lets the phone app type into the field (phone.ts, docs/phone.md).
import { kidsMode } from "@secretary/catalog-kit/src/lib/profilemode.ts";
import { getTvInputBridge, maybeAndroid, offerField, type Offered, tr } from "@secretary/tv-kit";
import { Glass } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { PHONE_URL } from "./config.ts";
import { showCode, usePhone } from "./phone.ts";
import { QrCode } from "./qr.tsx";
import { KEY_COLS, KEY_ROWS, type SearchFocus, typeKey } from "./search-nav.ts";
import { canHear, hear, type Hearing, whyNot } from "./speech.ts";

/** The keyboard panel, right; `pad` is its inner margin. */
export const PANEL = { x: 1360, y: 150, w: 480, pad: 24 } as const;
const FIELD_H = 72;
const KEY = { w: 64, h: 60, gap: 8 } as const;
const KEYS_Y = PANEL.pad + FIELD_H + 24;
const ACTIONS_Y = KEYS_Y + (KEY_ROWS.length - 1) * (KEY.h + KEY.gap);
const QR = { size: 168, y: ACTIONS_Y + KEY.h + 32 } as const;

/** How long the field says why nothing was understood, before its text is back. */
const WHY_MS = 3_000;

/** `said`: once it is all said; `words`: what of it goes in the field. */
export interface Dictation {
  said?(): void;
  words?(said: string): string;
}

/**
 * The typed text from every way in but the panel's own keys: the phone, the TV's keyboard, a USB one and the microphone
 * key. `label` is what the field is for; `onEnter`, the phone's Done.
 */
export function useTyping(initial: string, label: string, active = true, onEnter?: () => void, dictation?: Dictation) {
  const [text, setText] = useState(initial);
  const [ime, setIme] = useState(false);
  /** What the field says of the microphone, in place of its text: while it waits for words, and when none came. */
  const [mic, setMic] = useState<string | null>(null);
  const hearing = useRef<Hearing | null>(null);
  const spoken = useRef(dictation);
  spoken.current = dictation;
  const field = useRef<Offered | null>(null);
  const enter = useRef(onEnter);
  enter.current = onEnter;
  const now = useRef(text);
  now.current = text;
  useEffect(() => {
    if (!active) return;
    const f = offerField(label, now.current, { onText: setText, onEnter: () => enter.current?.() });
    field.current = f;
    return () => {
      field.current = null;
      f.close();
    };
  }, [active, label]);
  useEffect(() => field.current?.update(text), [text]);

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
      label,
      onChange: (v) => setText(v),
      onCommit: (v) => {
        setIme(false);
        setText(v);
      },
      onCancel: () => setIme(false),
    });
    setIme(opened);
  };

  // Leaving the field ends the listening, and its last answer finds nobody.
  useEffect(() => (active ? () => hearing.current?.cancel() : undefined), [active]);

  /** The microphone key: what is said lands in the field as it is understood; the key again ends it. On a Samsung TV its keyboard dictates. */
  const speak = () => {
    if (!maybeAndroid || !canHear()) return tvKeyboard();
    if (hearing.current) return hearing.current.stop();
    const ours = (w: string) => spoken.current?.words?.(w) ?? w;
    const h = hear({
      onReady: () => setMic(tr("Listening · speak now")),
      onWords: (w) => {
        setMic(null);
        setText(ours(w));
      },
    });
    hearing.current = h;
    setMic(tr("One moment…"));
    const over = (why: string | null) => {
      hearing.current = null;
      setMic(why);
      if (why) setTimeout(() => setMic((now) => (now === why ? null : now)), WHY_MS);
    };
    h.done.then(
      (w) => {
        over(w || h.cancelled ? null : tr("Couldn't hear anything"));
        if (!w) return;
        setText(ours(w));
        spoken.current?.said?.();
      },
      (e) => over(whyNot(e)),
    );
  };
  return { text, setText, ime, mic, speak };
}

/** Under the keys: the phone that types here, or the code that lets one in. Nothing without the phone app, or for a child. */
function PhoneTyping() {
  const { phones, code } = usePhone();
  const here = phones.filter((p) => p.here);
  useEffect(() => (here.length ? undefined : showCode()), [here.length > 0]);
  return (
    <div class="nest-kb-phone" style={{ left: `${PANEL.pad}px`, top: `${QR.y}px`, width: `${PANEL.w - 2 * PANEL.pad}px` }}>
      {here.length ? (
        <span class="nest-kb-phone-text">
          <b>{tr("{phone} types here", { phone: here.map((p) => p.name).join(", ") })}</b>
          <small>{tr("What is typed in the phone app lands in this field.")}</small>
        </span>
      ) : (
        code && (
          <>
            <span class="nest-kb-qr">
              <QrCode text={code.url} size={QR.size - 16} />
            </span>
            <span class="nest-kb-phone-text">
              <b>{tr("Type on your phone")}</b>
              <small>{tr("Scan it, or type in the app:")}</small>
              <b class="nest-kb-letters">{code.letters}</b>
            </span>
          </>
        )
      )}
    </div>
  );
}

export function SearchKeyboard({ text, ime, mic, hint, focus }: { text: string; ime: boolean; mic: string | null; hint: string; focus: SearchFocus }) {
  const phone = PHONE_URL !== "" && !kidsMode();
  const label: Record<string, string> = { space: tr("Space"), delete: tr("Delete"), clear: tr("Clear") };
  return (
    <Glass x={PANEL.x} y={PANEL.y} w={PANEL.w} h={(phone ? QR.y + QR.size : ACTIONS_Y + KEY.h) + PANEL.pad} class="nest-kb">
      <div class="nest-kb-field" style={{ left: `${PANEL.pad}px`, top: `${PANEL.pad}px`, width: `${PANEL.w - 2 * PANEL.pad}px`, height: `${FIELD_H}px` }}>
        {text && !mic ? <span class="nest-kb-text">{text}</span> : <span class="nest-kb-hint">{mic ? mic : ime ? tr("Typing on the TV keyboard…") : hint}</span>}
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
      {phone && <PhoneTyping />}
    </Glass>
  );
}
