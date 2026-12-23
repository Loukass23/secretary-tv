import type { NuvioConfig } from "./config.ts";
import { createClient, type NuvioClient } from "./http.ts";
import type { Profile } from "./profiles.ts";
import { type KV, memoryKv, type Session } from "./session.ts";
import { signOut } from "./auth.ts";

// Several Nuvio accounts signed in on one TV. Each has a client and a session store of its own: with one shared
// client, a token renewed just after a switch would be written over the other account's session.

const INDEX = "sectv.nuvio.accounts";
/** Where the one account was kept before there could be several. */
const OLD = { session: "sectv.nuvio.session", profile: "sectv.nuvio.profile" };

interface Index {
  ids: string[];
  /** Whose profile is watching; null when nobody was picked, or its session ended. */
  active: string | null;
}

export interface Account {
  id: string;
  client: NuvioClient;
  /** The profiles as last read, to show before the network answers. */
  profiles: Profile[];
}

const keyFor = (id: string, k: string) => `${k}#${id}`;
const PROFILES = "sectv.nuvio.profiles";

export function createAccounts({ config, kv, fetch: f, now, ask = false }: {
  config: NuvioConfig;
  kv: KV;
  fetch?: typeof fetch;
  now?: () => number;
  /** Start with nobody watching, whoever it was last. */
  ask?: boolean;
}) {
  const make = (store: KV) => createClient({ config, kv: store, ...(f && { fetch: f }), ...(now && { now }) });
  const clients = new Map<string, NuvioClient>();
  const listeners = new Set<() => void>();
  /** Nobody's: what asks for `client()` always gets one, signed out. */
  const nobody = make(memoryKv());

  const saved = kv.get<Index>(INDEX);
  let index: Index = saved && Array.isArray(saved.ids) ? saved : { ids: [], active: null };
  const old = saved ? null : kv.get<Session>(OLD.session);
  if (old && !old.anonymous && old.userId) {
    // Kept in its new place before the old one is let go.
    kv.set(keyFor(old.userId, OLD.session), old);
    kv.set(keyFor(old.userId, OLD.profile), kv.get<number>(OLD.profile) ?? 1);
    index = { ids: [old.userId], active: old.userId };
    kv.set(INDEX, index);
    kv.set(OLD.session, null);
  }

  const save = (next: Index) => {
    index = next;
    kv.set(INDEX, next);
    for (const l of [...listeners]) l();
  };

  function open(id: string): NuvioClient {
    const c: NuvioClient = make({
      get: (k) => kv.get(keyFor(id, k)),
      // Signed out of this TV: a renewal still on its way is not kept.
      set: (k, v) => clients.get(id) === c && kv.set(keyFor(id, k), v),
    });
    clients.set(id, c);
    c.session.subscribe(() => {
      // Nuvio ended the session: nobody watches until someone is picked again. The account stays, to be renewed.
      if (index.active === id && !c.session.signedIn()) save({ ...index, active: null });
    });
    return c;
  }
  for (const id of index.ids) open(id);
  /** Who watched last, for the picker to start on. */
  const last = index.active;
  if (index.active && (ask || !clients.get(index.active)?.session.signedIn())) index = { ...index, active: null };

  return {
    /** The client of the account that is watching. */
    client: (): NuvioClient => clients.get(index.active ?? "") ?? nobody,
    activeId: (): string | null => index.active,
    last,
    all: (): Account[] => index.ids.map((id) => ({ id, client: clients.get(id)!, profiles: kv.get<Profile[]>(keyFor(id, PROFILES)) ?? [] })),
    keepProfiles: (id: string, list: readonly Profile[]) => kv.set(keyFor(id, PROFILES), list),
    /** Called after another profile was picked, or nobody watches any more. */
    subscribe(l: () => void): () => void {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    /** A client to sign in with. It keeps nothing: hand its session to `adopt`. */
    guest: (): NuvioClient => make(memoryKv()),
    /** Keeps a signed-in session, a known account's in place of its last one. Nobody starts watching yet: `select` does. */
    adopt(session: Session): string {
      const id = session.userId;
      if (!id || session.anonymous) throw new Error("not a signed-in session");
      (clients.get(id) ?? open(id)).session.set(session);
      if (!index.ids.includes(id)) save({ ...index, ids: [...index.ids, id] });
      return id;
    },
    select(id: string, profile: number): void {
      const c = clients.get(id);
      if (!c?.session.signedIn()) return;
      c.session.setProfile(profile);
      save({ ...index, active: id });
    },
    /** Signs one account out of this TV and forgets it; the others stay. */
    async remove(id: string): Promise<void> {
      const c = clients.get(id);
      if (!c) return;
      clients.delete(id);
      save({ ids: index.ids.filter((x) => x !== id), active: index.active === id ? null : index.active });
      const done = signOut(c);
      for (const k of [OLD.session, OLD.profile, PROFILES]) kv.set(keyFor(id, k), null);
      await done;
    },
  };
}
export type Accounts = ReturnType<typeof createAccounts>;
