// What this TV is doing right now, for friends (launcher friends.ts sends it to the party Worker): the title playing,
// and the watch party it is in. Set by the player (through a ResumeTracker) and by the party session.
export interface Presence {
  watching?: { title: string; contentId?: string };
  room?: string;
}

let now: Presence = {};
const listeners = new Set<(p: Presence) => void>();

export const presence = (): Presence => now;

function set(next: Presence): void {
  if (JSON.stringify(next) === JSON.stringify(now)) return;
  now = next;
  for (const l of listeners) l(now);
}

export function setWatching(w: Presence["watching"] | null): void {
  set({ ...now, watching: w ?? undefined });
}

export function setPartyRoom(code: string | null): void {
  set({ ...now, room: code ?? undefined });
}

export function onPresence(l: (p: Presence) => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
