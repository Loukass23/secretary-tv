// The channels a Google account follows, read once to bring them in (docs/youtube.md, "Bringing in the channels of a Google
// account"). YouTube's TV client lists them all in one answer: 894 of them in 1.2 MB, 2026-12-25. Unofficial, as
// innertube.ts is.
import { isChannelId } from "./feed.ts";
import { biggest, browse, BROWSE, findAll, first, textOf } from "./innertube.ts";
import { type Channel, sized } from "./public.ts";

/** Each channel once, in YouTube's order; what is no channel is left out. */
export function parseAccountChannels(body: unknown): Channel[] {
  const found = new Map<string, Channel>();
  for (const tile of findAll(body, "tileRenderer")) {
    const id = first(tile.onSelectCommand, "browseEndpoint")?.browseId;
    const name = textOf(first(tile.metadata, "tileMetadataRenderer")?.title);
    if (!isChannelId(id) || !name || found.has(id)) continue;
    const avatar = biggest(first(tile.header, "thumbnail")?.thumbnails);
    found.set(id, { id, name, ...(avatar && { avatar: sized(avatar, 176) }) });
  }
  return [...found.values()];
}

export const accountChannels = async (token: string, o: Parameters<typeof browse>[2] = {}): Promise<Channel[]> => parseAccountChannels(await browse(token, BROWSE.channels, o));

/** Ends a sign-in at Google, for one that was for a single reading. It runs out by itself if this fails. */
export async function endSignIn(t: { access: string; refresh?: string }, f: typeof fetch = fetch): Promise<void> {
  await f("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t.refresh ?? t.access }).toString() }).catch(() => undefined);
}
