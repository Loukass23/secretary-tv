// The player that has the screen, for controls that are not the remote's keys: Secretary's phone app (docs/phone.md). The
// film player and YouTube's each offer themselves while they are open, and do what their own keys do.

export interface TrackChoice {
  id: string;
  label: string;
  on: boolean;
}
export interface NowPlaying {
  title: string;
  /** The episode, or a video's channel. */
  sub?: string;
  art?: string;
  /** Seconds. */
  pos: number;
  dur: number;
  playing: boolean;
  /** Loading, or waiting for the network. */
  waiting?: boolean;
  /** Nothing of it plays: the screen says why. */
  failed?: boolean;
  /** The episode after this one. */
  next?: string;
  audio?: TrackChoice[];
  subs?: TrackChoice[];
  /** Watched with others: the room decides. */
  together?: boolean;
}
export type PlayerAct = { act: "toggle" | "next" | "stop" } | { act: "seek"; to: number } | { act: "audio" | "subs"; id: string };
export interface PlayerControls {
  now(): NowPlaying | null;
  /** False when it cannot be done now. */
  run(a: PlayerAct): boolean;
}

let controls: PlayerControls | null = null;
const listeners = new Set<() => void>();

/** Something other than the place in the film changed. */
export function playerChanged(): void {
  for (const l of [...listeners]) l();
}

export function offerControls(c: PlayerControls): () => void {
  controls = c;
  playerChanged();
  return () => {
    if (controls !== c) return;
    controls = null;
    playerChanged();
  };
}

export const nowPlaying = (): NowPlaying | null => controls?.now() ?? null;
export const runPlayer = (a: PlayerAct): boolean => controls?.run(a) ?? false;
export function onPlayer(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
