// Secretary's Nuvio Cloud account (docs/nuvio-cloud.md): the signed-in session lives here, and the embedded catalog
// uses this same client (catalog-host.tsx).
import { createAccounts, type NuvioClient, nuvioConfig } from "@secretary/nuvio";
import { createPartyApi } from "@secretary/party/src/client.ts";
import { forgetUser, setOwner } from "@secretary/catalog-kit/src/lib/owner.ts";
import { readJson, writeJson } from "@secretary/tv-kit";
import { NUVIO_KEY, NUVIO_URL, PARTY_URL, SYNC_BACKEND } from "./config.ts";

/** Settings › Accounts "Ask who's watching at start": for the TV, as it is read before anyone is picked. */
const ASK = "nest.askWho";
export const askWho = () => readJson<boolean>(ASK) === true;
export const setAskWho = (on: boolean) => writeJson(ASK, on);

/** The Nuvio accounts signed in on this TV. */
export const accounts = createAccounts({ config: nuvioConfig(NUVIO_URL, NUVIO_KEY), kv: { get: readJson, set: writeJson }, ask: askWho() });

/** The client of the account that is watching. A live binding, swapped on a switch: read it once before an `await`. */
export let cloud: NuvioClient = accounts.client();

export const cloudEnabled = SYNC_BACKEND === "nuvio";

/** Whose TV it is (catalog-kit lib/owner.ts), from the first import on: every list and setting is read as that profile's. */
const tellOwner = () => {
  cloud = accounts.client();
  const s = cloudEnabled ? cloud.session.get() : null;
  setOwner(s && !s.anonymous ? `${s.userId}:${cloud.session.profile()}` : null);
};
tellOwner();
accounts.subscribe(tellOwner);

/** Watch together: Secretary looks a code up, and its embedded catalog joins the room. */
export const partyApi = createPartyApi({ url: PARTY_URL, token: () => cloud.token() });

/** The user chose "Not now" on the first-run sign-in. */
const SKIPPED = "sectv.nuvio.skipped";

/** Signs an account out, and forgets what its profiles kept on this TV. */
export function leaveAccount(id: string): void {
  void accounts.remove(id);
  forgetUser(id);
}

export const signInSkipped = () => readJson<boolean>(SKIPPED) === true;
export const skipSignIn = () => writeJson(SKIPPED, true);
