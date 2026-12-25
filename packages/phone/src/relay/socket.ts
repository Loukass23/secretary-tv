// The line to the relay that the phone and the TV both hold: it says hello, comes back by itself after a break, and goes
// away while nobody looks (docs/phone.md).
import { CLOSE, type Hello, PING_MS } from "./protocol.ts";

export interface SocketLike {
  send(data: string): void;
  close(code?: number): void;
  readyState: number;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
}
export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(h: unknown): void;
}
const real: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export interface LineOptions {
  /** The relay's address for this TV: `https://<app>/tv/<id>`. */
  url: string;
  hello: Hello;
  onMessage(m: Record<string, unknown>): void;
  /** Connected or not. */
  onLine(up: boolean): void;
  /** The relay does not know this key any more: it does not come back. */
  onRefused(): void;
  open?: (url: string) => SocketLike;
  timers?: Timers;
}

export interface Line {
  send(m: unknown): boolean;
  /** Off while the page is hidden; on again when it shows. */
  use(on: boolean): void;
  close(): void;
}

const FIRST_MS = 800;
const LAST_MS = 30_000;

export function openLine({ url, hello, onMessage, onLine, onRefused, open = (u) => new WebSocket(u) as unknown as SocketLike, timers = real }: LineOptions): Line {
  const address = `${url.replace(/^http/, "ws")}/ws`;
  let ws: SocketLike | null = null;
  let wanted = true;
  let done = false;
  let up = false;
  let wait = FIRST_MS;
  let again: unknown = null;
  let ping: unknown = null;

  const line = (on: boolean) => {
    if (up === on) return;
    up = on;
    onLine(on);
  };
  const beat = (s: SocketLike) => {
    ping = timers.set(() => {
      if (ws !== s) return;
      try {
        s.send("ping");
        beat(s);
      } catch {
        s.close();
      }
    }, PING_MS);
  };
  const drop = () => {
    const s = ws;
    ws = null;
    if (ping != null) timers.clear(ping);
    if (s) {
      s.onopen = s.onmessage = s.onclose = null;
      try {
        s.close(1000);
      } catch {
        // Never opened.
      }
    }
    line(false);
  };
  const connect = () => {
    if (again != null) timers.clear(again);
    again = null;
    if (ws || !wanted || done) return;
    let s: SocketLike;
    try {
      s = open(address);
    } catch {
      return later();
    }
    ws = s;
    s.onopen = () => {
      if (ws !== s) return;
      s.send(JSON.stringify(hello));
      beat(s);
    };
    s.onmessage = (e) => {
      if (ws !== s || typeof e.data !== "string" || e.data === "pong") return;
      let m: unknown;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      // The relay answered the hello: only now is the line good.
      wait = FIRST_MS;
      line(true);
      if (m && typeof m === "object") onMessage(m as Record<string, unknown>);
    };
    s.onclose = (e) => {
      if (ws !== s) return;
      ws = null;
      if (ping != null) timers.clear(ping);
      line(false);
      if (e.code === CLOSE.unknown) {
        done = true;
        return onRefused();
      }
      // The same phone in another tab: the newest one keeps the line.
      if (e.code === CLOSE.replaced) return void (wanted = false);
      later();
    };
  };
  const later = () => {
    if (!wanted || done) return;
    again = timers.set(connect, wait);
    wait = Math.min(LAST_MS, wait * 2);
  };
  connect();

  return {
    send(m) {
      if (!ws || !up) return false;
      try {
        ws.send(JSON.stringify(m));
        return true;
      } catch {
        return false;
      }
    },
    use(on) {
      if (done) return;
      wanted = on;
      if (on) {
        wait = FIRST_MS;
        connect();
      } else {
        if (again != null) timers.clear(again);
        again = null;
        drop();
      }
    },
    close() {
      done = true;
      if (again != null) timers.clear(again);
      drop();
    },
  };
}
