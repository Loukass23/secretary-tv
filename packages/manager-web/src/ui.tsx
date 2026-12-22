import { type ComponentChildren, createContext } from "preact";
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "preact/hooks";
import { encode } from "uqr";
import { ApiError } from "./api.ts";
import { type I18n, translator } from "./i18n.ts";

export const Words = createContext<I18n>(translator("en"));
export const useWords = () => useContext(Words);

/** Runs one action at a time and keeps its error, as a code to translate. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.code : "server");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clear: () => setError(null) };
}

/** Loads on mount and again on `reload`; the last data stays on screen meanwhile. */
export function useLoad<T>(load: (again: boolean) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const { busy, error, run } = useAction();
  const latest = useRef(load);
  latest.current = load;
  const go = useCallback((again: boolean) => run(async () => setData(await latest.current(again))), [run]);
  useEffect(() => void go(false), [go]);
  return { data, busy, error, reload: useCallback(() => go(true), [go]) };
}

export function Problem({ code, retry }: { code: string | null; retry?: () => void }) {
  const w = useWords();
  if (!code) return null;
  return (
    <p class="problem" role="alert">
      {w.error(code)} {retry && <button type="button" class="text" onClick={retry}>{w.t("retry")}</button>}
    </p>
  );
}

export function Select<T extends string>({ label, value, options, onValue }: { label: string; value: T; options: { value: T; label: string }[]; onValue: (v: T) => void }) {
  const id = useId();
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onValue(e.currentTarget.value as T)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </div>
  );
}

export function Check({ label, checked, onValue }: { label: string; checked: boolean; onValue: (v: boolean) => void }) {
  return <label class="check"><input type="checkbox" checked={checked} onChange={(e) => onValue(e.currentTarget.checked)} /> {label}</label>;
}

export function Field({ label, hint, optional, ...input }: { label: string; hint?: string; optional?: boolean; value: string; onValue: (v: string) => void; type?: string; autocomplete?: string; maxLength?: number; autofocus?: boolean; readOnly?: boolean }) {
  const id = useId();
  const { onValue, autofocus, ...rest } = input;
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => void (autofocus && ref.current?.focus()), [autofocus]);
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <input {...rest} ref={ref} id={id} required={!optional} autocapitalize="none" spellcheck={false} aria-describedby={hint ? `${id}-hint` : undefined} onInput={(e) => onValue(e.currentTarget.value)} />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function Choice<T extends string>({ legend, value, options, onValue }: { legend: string; value: T; options: { value: T; label: string; text?: string }[]; onValue: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset class="choice">
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} checked={o.value === value} onChange={() => onValue(o.value)} />
          <span>{o.label}{o.text && <small>{o.text}</small>}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** A native modal dialog: focus stays inside, Escape closes it, and focus goes back where it was. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

export function Confirm({ title, text, action, onClose, run }: { title: string; text: string; action: string; onClose: () => void; run: () => Promise<unknown> }) {
  const { t } = useWords();
  const a = useAction();
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      <Problem code={a.error} />
      <div class="actions">
        <button type="button" onClick={onClose}>{t("cancel")}</button>
        <button type="button" class="danger" disabled={a.busy} onClick={async () => (await a.run(run)) && onClose()}>{action}</button>
      </div>
    </Dialog>
  );
}

export function CopyLink({ url, label }: { url: string; label: string }) {
  const { t } = useWords();
  const [done, setDone] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      // Not allowed: the address is selected instead, ready to copy by hand.
      box.current?.querySelector("input")?.select();
    }
  };
  return (
    <div class="copy" ref={box}>
      <input readOnly value={url} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={copy}><span aria-live="polite">{done ? t("copied") : t("copy")}</span></button>
    </div>
  );
}

export function QrCode({ text, label }: { text: string; label: string }) {
  const { path, n } = useMemo(() => {
    const { data } = encode(text, { ecc: "M", border: 2 });
    let d = "";
    data.forEach((row, y) => row.forEach((dark, x) => dark && (d += `M${x} ${y}h1v1h-1z`)));
    return { path: d, n: data.length };
  }, [text]);
  return (
    <svg class="qr" viewBox={`0 0 ${n} ${n}`} shape-rendering="crispEdges" role="img" aria-label={label}>
      <rect width={n} height={n} fill="#fff" />
      <path d={path} fill="#101114" />
    </svg>
  );
}

export function Avatar({ name, color, image }: { name: string; color: string; image?: string | null }) {
  const [broken, setBroken] = useState(false);
  return (
    <span class="avatar" style={{ backgroundColor: color }} aria-hidden="true">
      {image && !broken ? <img src={image} alt="" referrerpolicy="no-referrer" onError={() => setBroken(true)} /> : name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
