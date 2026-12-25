// A channel's card, and what fills it as it comes into view: its picture, and the channels of a subject.
import { showImg } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import type { YoutubeApi } from "./api.ts";
import type { Library } from "./library.ts";
import { PAGE_W } from "./parts.tsx";

export const CHANNEL_COLS = 3;
const GAP = 24;
export const CHANNEL = { w: Math.floor((PAGE_W - (CHANNEL_COLS - 1) * GAP) / CHANNEL_COLS), h: 136, gap: GAP } as const;

/** One layer, as a video's tile. `lines`: two at most, under the name. `picked`: with a tick, or the room for one. */
export function ChannelCard({ x, y, name, face, lines, focused, quiet, picked }: { x: number; y: number; name: string; face?: string; lines: readonly string[]; focused: boolean; quiet?: boolean; picked?: boolean }) {
  return (
    <div class={`yt-chan${focused ? " is-focus" : ""}${quiet ? " is-quiet" : ""}`} style={{ left: `${x}px`, top: `${y}px`, width: `${CHANNEL.w}px`, height: `${CHANNEL.h}px` }}>
      <span class="yt-face">{face ? <img src={face} alt="" decoding="async" onLoad={showImg} /> : name.slice(0, 1)}</span>
      <span class="yt-chan-text">
        <b>{name}</b>
        {lines.filter(Boolean).map((l, i) => <small key={i}>{l}</small>)}
      </span>
      {picked !== undefined && <i class="yt-tick">{picked ? "✓" : ""}</i>}
    </div>
  );
}

/** Not while the remote passes over them. */
const REST_MS = 400;

/** The pictures of these channels, asked for one after the other once the remote rests, and kept. */
export function useFaces(api: YoutubeApi, lib: Library, active: boolean, ids: readonly string[]): void {
  const tried = useRef(new Set<string>());
  const missing = ids.filter((id) => !tried.current.has(id)).join(" ");
  useEffect(() => {
    if (!active || !missing) return;
    let live = true;
    const rest = setTimeout(async () => {
      const have = lib.faces();
      for (const id of missing.split(" ")) {
        if (!live) return;
        if (tried.current.has(id)) continue;
        tried.current.add(id);
        if (have.has(id)) continue;
        const url = await api.face(id).catch(() => "");
        if (url) lib.setFace(id, url);
      }
    }, REST_MS);
    return () => {
      live = false;
      clearTimeout(rest);
    };
  }, [active, missing]);
}

/** The channels or the videos of a subject once the remote rests on it: undefined while they are asked for, null when YouTube does not answer. */
export function useSubject<T>(ask: (subject: string) => Promise<T[]>, active: boolean, subject: string | null): T[] | null | undefined {
  const [found, setFound] = useState<Readonly<Record<string, T[] | null>>>({});
  useEffect(() => {
    if (!active || !subject || found[subject]) return;
    let live = true;
    const put = (list: T[] | null) => live && setFound((f) => ({ ...f, [subject]: list }));
    const rest = setTimeout(() => void ask(subject).then(put, () => put(null)), REST_MS);
    return () => {
      live = false;
      clearTimeout(rest);
    };
  }, [active, subject]);
  return subject ? found[subject] : undefined;
}
