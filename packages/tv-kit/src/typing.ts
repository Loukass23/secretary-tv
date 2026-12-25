// Text being typed on the TV, for whoever can type it better than the remote: Secretary's phone app (docs/phone.md). A
// screen offers its field while it takes text; the last one offered is the one that is typed into. A field that is not
// offered here, a password's, is never known outside the TV.

export interface TypingField {
  id: number;
  /** What it is for, in English; the phone has its own words for it. */
  label: string;
  text: string;
}
interface Open extends TypingField {
  rev: number;
  onText(text: string): void;
  onEnter?(): void;
}
export interface Offered {
  /** The text changed on the TV. */
  update(text: string): void;
  close(): void;
}

let open: Open[] = [];
let last = 0;
const listeners = new Set<() => void>();
const tell = () => {
  for (const l of [...listeners]) l();
};

export function offerField(label: string, text: string, { onText, onEnter }: { onText(text: string): void; onEnter?(): void }): Offered {
  const f: Open = { id: ++last, label, text, rev: 0, onText, onEnter };
  open.push(f);
  tell();
  return {
    update(next) {
      if (next === f.text) return;
      f.text = next;
      tell();
    },
    close() {
      if (!open.includes(f)) return;
      open = open.filter((x) => x !== f);
      tell();
    },
  };
}

/** The field that takes text now, or null. */
export function typingField(): TypingField | null {
  const f = open.at(-1);
  return f ? { id: f.id, label: f.label, text: f.text } : null;
}

export function onTypingField(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Puts the whole text in a field; one older than what is there (`rev`) is left out. False when that field is closed. */
export function typeInto(id: number, text: string, rev: number): boolean {
  const f = open.at(-1);
  if (f?.id !== id) return false;
  if (rev <= f.rev) return true;
  f.rev = rev;
  if (text !== f.text) {
    f.text = text;
    f.onText(text);
    tell();
  }
  return true;
}

/** Done typing. */
export function enterInto(id: number): boolean {
  const f = open.at(-1);
  if (f?.id !== id) return false;
  f.onEnter?.();
  return true;
}
