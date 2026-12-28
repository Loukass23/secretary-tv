// Who is using the phone: the Nuvio accounts signed in here and the profile picked, as on a TV (launcher cloud.ts). The
// catalog's stores are told the same way, so its code runs here unchanged.
import { shareCloud } from "@secretary/catalog-kit/src/lib/profile-sync.ts";
import { forgetUser, setOwner } from "@secretary/catalog-kit/src/lib/owner.ts";
import { createAccounts, nuvioConfig, type Profile, type Session } from "@secretary/nuvio";
import { readJson, writeJson } from "@secretary/tv-kit/src/storage.ts";
import { clearAttic } from "./attic.ts";
import { dropBells } from "./bells.ts";

declare const __NUVIO_URL__: string;
declare const __NUVIO_KEY__: string;

export const accounts = createAccounts({ config: nuvioConfig(__NUVIO_URL__, __NUVIO_KEY__), kv: { get: readJson, set: writeJson } });

/** The client of the profile in use. */
export const cloud = accounts.client();
const session = cloud.session.get();
/** "user:profile", or null when nobody is picked. It never changes while the page lives: `use` starts the page again. */
export const owner = session && !session.anonymous ? `${session.userId}:${cloud.session.profile()}` : null;
setOwner(owner);
shareCloud(cloud);

/**
 * The app may be open twice, in a tab and from the home screen. Nuvio takes each renewal token once: the one that renewed
 * last has written it down, and the other goes on from there instead of losing the session for both.
 */
const newest = () => {
  const s = readJson<Session>(`sectv.nuvio.session#${accounts.activeId()}`);
  if (s && !s.anonymous && s.refresh !== cloud.session.get()?.refresh) cloud.session.set(s);
};
if (owner) {
  addEventListener("storage", (e) => e.key?.startsWith("sectv.nuvio.session#") && newest());
  document.addEventListener("visibilitychange", newest);
  // Nuvio ended it: the way in is shown instead of lists that no longer change.
  cloud.session.subscribe(() => !cloud.session.signedIn() && location.reload());
}

export const profileNow = () => cloud.session.profile();

/** The profile as last read, for its name and picture before the network answers. */
export const me = (): Profile | undefined => accounts.all().find((a) => a.id === accounts.activeId())?.profiles.find((p) => p.index === profileNow());

/** Another profile: the page starts anew, so nothing of the last one can stay on screen or in memory. */
export function use(account: string, profile: number): void {
  accounts.select(account, profile);
  location.replace("/#/");
  location.reload();
}

export async function leave(account: string): Promise<void> {
  // First, while the network is there anyway: a phone nobody is signed in on hears of nobody's shows.
  await Promise.race([dropBells((b) => b.owner.startsWith(`${account}:`)).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  await Promise.race([accounts.remove(account), new Promise((r) => setTimeout(r, 3000))]);
  forgetUser(account);
  await clearAttic(account).catch(() => {});
  location.replace("/#/");
  location.reload();
}
