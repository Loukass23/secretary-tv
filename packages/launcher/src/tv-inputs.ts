// The Samsung TV's HDMI inputs, for the end of the app shelf: those with something connected, by the name the TV has for
// it. On Android there are none: the devices Secretary runs on there are themselves plugged into one.
import type { TvInput } from "./shelf.ts";

interface Source {
  type: string;
  number: number;
  /** The connected device's name, from HDMI-CEC or as the viewer renamed it. */
  editName?: string;
}
type Tizen = {
  systeminfo?: { getPropertyValue(k: string, ok: (v: { connected?: Source[] }) => void, err: () => void): void };
  tvwindow?: { setSource(s: Source, ok: () => void, err: (e: unknown) => void): void };
  application?: { launch(id: string, ok: () => void, err: (e: unknown) => void): void };
};
const tizen = () => (globalThis as { tizen?: Tizen }).tizen;

/** Shows whatever input the TV is on. */
const VIEWER = "org.tizen.tv-viewer";
const idOf = (s: Source) => `source:${s.type}:${s.number}`;

const sources = (): Promise<Source[]> =>
  new Promise((resolve) => {
    try {
      tizen()!.systeminfo!.getPropertyValue("VIDEOSOURCE", (v) => resolve([...(v.connected ?? [])]), () => resolve([]));
    } catch {
      resolve([]);
    }
  });

/** Pure, so it is unit tested. */
export const toInputs = (list: readonly Source[]): TvInput[] =>
  list.filter((s) => s.type === "HDMI").sort((a, b) => a.number - b.number).map((s) => ({ id: idOf(s), label: s.editName?.trim() || `HDMI ${s.number}` }));

export const listInputs = (): Promise<TvInput[]> => sources().then(toInputs);

/** Puts the TV on that input. */
export async function openInput(id: string): Promise<void> {
  const source = (await sources()).find((s) => idOf(s) === id);
  if (!source) throw new Error("not connected");
  await new Promise<void>((resolve, reject) => tizen()!.tvwindow!.setSource(source, resolve, reject));
  await new Promise<void>((resolve, reject) => tizen()!.application!.launch(VIEWER, resolve, reject));
}
