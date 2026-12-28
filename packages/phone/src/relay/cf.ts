// The slice of the Cloudflare Workers runtime the relay uses, typed here so the repo needs no workers-types.

export interface Socket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  /** Kept with the socket while the object sleeps. */
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  deleteAll(): Promise<void>;
  list<T>(): Promise<Map<string, T>>;
  setAlarm(at: number): Promise<void>;
}

export interface ObjectState {
  storage: Storage;
  acceptWebSocket(ws: Socket): void;
  getWebSockets(): Socket[];
  setWebSocketAutoResponse(pair: unknown): void;
}

interface Objects {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(req: Request): Promise<Response> };
}
export interface Env {
  LINKS: Objects;
  CODES: Objects;
  SHELVES: Objects;
  BELLS: Objects;
  SIGNER: Objects;
  /** Only while trying things out on one computer: where the make-believe air dates are. */
  TRIAL?: string;
  ASSETS: { fetch(req: Request): Promise<Response> };
}

const g = globalThis as unknown as {
  WebSocketPair: new () => Record<0 | 1, Socket>;
  WebSocketRequestResponsePair: new (ask: string, answer: string) => unknown;
};
/** [the visitor's end, the relay's end] */
export const socketPair = (): [Socket, Socket] => {
  const p = new g.WebSocketPair();
  return [p[0], p[1]];
};
export const pingPong = () => new g.WebSocketRequestResponsePair("ping", "pong");
/** The 101 answer that hands over the visitor's end. */
export const upgraded = (client: Socket) => new Response(null, { status: 101, webSocket: client } as ResponseInit);
