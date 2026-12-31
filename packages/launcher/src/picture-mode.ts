// Which picture mode the TV is in where it does not say so itself (catalog-kit lib/tvpicture.ts is where it does): SmartThings' report or
// Secretary's own last word, whichever is newer (docs/smartthings.md, "Picture mode").

/** What Secretary last set and when (epoch ms; 0 when stored before the time was kept). */
export interface PictureSet {
  mode: string;
  at: number;
}

/** What SmartThings reports and when the TV last changed it (epoch ms), when it reports it. */
export interface PictureReport {
  mode?: string;
  at?: number;
}

/**
 * The picture mode the TV is in, best guess first: the TV's own reading; without one, whichever of SmartThings' report
 * and Secretary's last set is newer (SmartThings' when only it has a time, Secretary's when only it is known).
 */
export function currentPicture(onDevice: string | undefined, last: PictureSet | undefined, st: PictureReport | undefined): string | undefined {
  if (onDevice) return onDevice;
  if (!last) return st?.mode;
  if (!st?.mode) return last.mode;
  return (st.at ?? 0) > last.at ? st.mode : last.mode;
}

/** `nest.pictureLast` as stored: JSON `{ mode, at }`, or the plain mode name of older builds. */
export function parsePictureSet(raw: string | null): PictureSet | undefined {
  if (!raw) return undefined;
  if (raw.startsWith("{")) {
    try {
      const v = JSON.parse(raw) as Partial<PictureSet>;
      return typeof v.mode === "string" && v.mode ? { mode: v.mode, at: typeof v.at === "number" ? v.at : 0 } : undefined;
    } catch {
      return undefined;
    }
  }
  return { mode: raw, at: 0 };
}
