// The catalog apps' Nuvio Cloud side (docs/nuvio-cloud.md): the session Nest hands over at launch, and watch
// progress and watched history synced with the profile it names.
import {
  type LaunchPayload,
  listCounts,
  pullAddons,
  pullCollections,
  pullPlugins,
  pushAddons,
  pushPlugins,
  readLaunch,
  sharesPrimary,
} from "@secretary/nuvio";
import { createPartyApi } from "@secretary/party/src/client.ts";
import { readJson, writeJson } from "@secretary/tv-kit";
import { manifestUrl } from "@secretary/plugins";
import { addonManifestUrl } from "./addons.ts";
import type { CollectionsRemote } from "./nuviocollections.ts";
import { isFirstOwner, readMine, writeMine } from "./owner.ts";
import { createListSync, type ListSide } from "./listsync.ts";
import { cloud, cloudEnabled, installId, owner } from "./profile-sync.ts";
import { saveHomeGrant } from "./home.ts";

export { cloud, cloudEnabled, nuvioLibrary, nuvioRemote, owner, shareCloud } from "./profile-sync.ts";

declare const __PARTY_URL__: string | undefined;

/** Watch together (docs/watch-party.md): rooms on the party Worker, as the signed-in Nuvio profile. */
export const partyApi = createPartyApi({
  url: typeof __PARTY_URL__ !== "undefined" ? __PARTY_URL__ : "",
  token: () => cloud.token(),
});

/**
 * Whether the account and profile this page's local lists belong to are still the signed-in ones; when not, the lists of
 * the previous one are dropped (`onOwnerChange`) so they are never pushed to the new profile. Embedded, Nest does not
 * send a launch payload, so the catalog asks this itself each time it opens.
 */
export function checkOwner(onOwnerChange: () => void): void {
  const now = owner();
  if (now !== readJson<string>(OWNER)) {
    writeJson(OWNER, now);
    onOwnerChange();
  }
}

const LAUNCH_AT = "sectv.nuvio.launchAt";
const OWNER = "sectv.nuvio.owner";

/**
 * Applies Nest's launch payload once: a session for another account or profile replaces this app's, and the local
 * lists of the previous one are dropped (through `onOwnerChange`). Returns the title Nest asked to open.
 */
export function takeLaunch(
  onOwnerChange: () => void,
  read: () => LaunchPayload | null = readLaunch,
  onFolder?: (f: NonNullable<LaunchPayload["folder"]>) => void,
  onPlay?: (p: NonNullable<LaunchPayload["play"]>) => void,
): LaunchPayload["open"] | null {
  const p = read();
  if (!p || p.at <= (readJson<number>(LAUNCH_AT) ?? 0)) return null;
  writeJson(LAUNCH_AT, p.at);
  if (p.home) saveHomeGrant(p.home);
  if (p.grant && cloudEnabled) {
    const next = `${p.grant.session.userId}:${p.grant.profile}`;
    if (owner() !== next) {
      cloud.session.set(p.grant.session);
      cloud.session.setProfile(p.grant.profile);
    }
  }
  checkOwner(onOwnerChange);
  if (p.folder) onFolder?.(p.folder);
  if (p.play) onPlay?.(p.play);
  return p.open ?? null;
}

/** The profile's collections (lib/nuviocollections.ts), read only: editing stays on nuvio.tv. */
export function nuvioCollections(): CollectionsRemote {
  return {
    owner,
    async pull() {
      if (!cloudEnabled || !cloud.session.signedIn()) return null;
      try {
        return (await pullCollections(cloud, cloud.session.profile()))?.collections ?? null;
      } catch {
        return null;
      }
    },
  };
}

/**
 * Plugin repositories and addons kept the same as the profile's lists on Nuvio Cloud (lib/listsync.ts). A profile
 * set to use profile 1's lists reads them and never writes them.
 */
export function startListSync(plugins: ListSide, addons: ListSide): { sync(): Promise<void>; stop(): void } {
  const live = () => cloudEnabled && cloud.session.signedIn();
  let share = { addons: false, plugins: false };
  let foreign: Awaited<ReturnType<typeof pullPlugins>>["foreign"] = [];
  const pluginSync = createListSync({
    key: "sectv.nuvio.pluginSync",
    side: plugins,
    kv: { get: readMine, set: writeMine },
    normalize: manifestUrl,
    cloud: {
      owner,
      seeds: () => isFirstOwner(),
      readOnly: () => share.plugins,
      async pull() {
        if (!live()) return null;
        try {
          const [c, p] = [cloud, cloud.session.profile()];
          share = await sharesPrimary(c, p);
          const got = await pullPlugins(c, share.plugins ? 1 : p);
          foreign = got.foreign;
          return got.rows;
        } catch {
          return null;
        }
      },
      async push(rows) {
        try {
          await pushPlugins(cloud, cloud.session.profile(), rows, foreign, installId());
          return true;
        } catch {
          return false;
        }
      },
      count: async () => (await listCounts(cloud, cloud.session.profile()))?.plugins ?? null,
    },
  });
  const addonSync = createListSync({
    key: "sectv.nuvio.addonSync",
    side: addons,
    kv: { get: readMine, set: writeMine },
    normalize: (u) => {
      try {
        return addonManifestUrl(u);
      } catch {
        return u;
      }
    },
    cloud: {
      owner,
      seeds: () => isFirstOwner(),
      readOnly: () => share.addons,
      async pull() {
        if (!live()) return null;
        try {
          return await pullAddons(cloud, share.addons ? 1 : cloud.session.profile());
        } catch {
          return null;
        }
      },
      async push(rows) {
        try {
          await pushAddons(cloud, cloud.session.profile(), rows, installId());
          return true;
        } catch {
          return false;
        }
      },
      count: async () => (await listCounts(cloud, cloud.session.profile()))?.addons ?? null,
    },
  });
  // Plugins first: their pull learns whether the profile shares profile 1's lists.
  return {
    sync: () => pluginSync.sync().then(() => addonSync.sync()),
    // The stores outlive the screen when the catalog runs inside Nest: unsubscribe when it closes.
    stop: () => {
      pluginSync.stop();
      addonSync.stop();
    },
  };
}

/** Brings the profile's lists here once, without a screen: Secretary asks for it when another profile starts watching. */
export async function syncListsOnce(plugins: ListSide, addons: ListSide): Promise<void> {
  const lists = startListSync(plugins, addons);
  try {
    await lists.sync();
  } finally {
    lists.stop();
  }
}
