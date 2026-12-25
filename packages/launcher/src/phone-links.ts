// Sign-ins that start on this TV and end on the phone (docs/phone.md): the TV asks the service for a code, as Settings ›
// Accounts does, and the phone gets it. The sign-in itself comes to the TV from the service and never passes the phone.
import { startQrLogin, waitForQrLogin } from "@secretary/nuvio";
import type { Linking, Service } from "@secretary/phone/src/relay/protocol.ts";
import { accounts, cloudEnabled } from "./cloud.ts";
import { simklLink } from "./accounts-settings.tsx";
import { tvName } from "./phone.ts";
import { youtubeLink } from "./youtube-account.tsx";

/** What an account's own settings offer: starting its sign-in, and how far that is. */
export interface AccountLink {
  signedIn(): boolean;
  start(changed: () => void): void;
  stop(): void;
  now(): { phase: "idle" } | { phase: "asking" } | { phase: "waiting"; code: string; url: string } | { phase: "failed" };
}

let linking: Linking | null = null;
let end: (() => void) | null = null;
const listeners = new Set<() => void>();
export const linkNow = (): Linking | null => linking;
export function onLink(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
function set(next: Linking | null): void {
  linking = next;
  for (const l of [...listeners]) l();
}

export function linkServices(): Partial<Record<Service, boolean>> {
  const simkl = simklLink();
  return { ...(cloudEnabled && { nuvio: false }), youtube: youtubeLink.signedIn(), ...(simkl && { simkl: simkl.signedIn() }) };
}

export function stopLink(): void {
  end?.();
  end = null;
  set(null);
}

export function startLink(service: Service, onAccount: (id: string) => void): string | null {
  stopLink();
  if (service === "nuvio") return nuvio(onAccount);
  const link = service === "youtube" ? youtubeLink : simklLink();
  if (!link) return "failed";
  if (link.signedIn()) return set({ service, phase: "done" }), null;
  let over = false;
  const follow = () => {
    if (over) return;
    const n = link.now();
    if (n.phase === "idle") {
      over = true;
      return set(link.signedIn() ? { service, phase: "done" } : null);
    }
    set(n.phase === "waiting" ? { service, ...n } : n.phase === "failed" ? { service, phase: "failed", why: "The code ran out or was refused." } : { service, phase: "asking" });
  };
  end = () => {
    if (!over && !link.signedIn()) link.stop();
    over = true;
  };
  link.start(follow);
  follow();
  return null;
}

/** The phone approves the TV with its own session, as nuvio.tv does; the TV gets one of its own from Nuvio. */
function nuvio(onAccount: (id: string) => void): string | null {
  if (!cloudEnabled) return "failed";
  const stop = new AbortController();
  end = () => stop.abort();
  const service = "nuvio" as const;
  set({ service, phase: "asking" });
  const guest = accounts.guest();
  void (async () => {
    try {
      const login = await startQrLogin(guest, { deviceName: `Secretary · ${tvName()}` });
      if (stop.signal.aborted) return;
      set({ service, phase: "waiting", code: login.code, url: login.url });
      const outcome = await waitForQrLogin(guest, login, { signal: stop.signal });
      if (stop.signal.aborted) return;
      if (outcome !== "signed-in") return set({ service, phase: "failed", why: "The code ran out or was refused." });
      const id = accounts.adopt(guest.session.get()!);
      set({ service, phase: "done" });
      onAccount(id);
    } catch {
      if (!stop.signal.aborted) set({ service, phase: "failed", why: "The service did not answer." });
    }
  })();
  return null;
}
