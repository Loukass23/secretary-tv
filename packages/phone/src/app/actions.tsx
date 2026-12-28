// What can be done with a title, from its page and from a long press on its poster alike.
import { episodeLabel } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { type CatalogType, details, forget, inLibrary, isTitleWatched, kindOf, markTitle, mayEdit, type Title, toggleSaved, type UnifiedResumeEntry } from "./data.ts";
import { drop, inLists } from "./lists-store.ts";
import { go, openTitle } from "./nav.ts";
import { ask, current, refOf } from "./remote.ts";
import { createStore, useStore } from "./store.ts";
import { Line, posterOf, say, Sheet } from "./ui.tsx";

export interface About {
  type: CatalogType;
  title: Title;
  /** From Continue watching: it can be taken off it. */
  going?: UnifiedResumeEntry;
  /** From one's own list: it can be taken out. */
  list?: { id: string; title: string };
}
export const about = createStore<About | null>(null);
/** The title whose lists are asked for (screens/ownlists.tsx). */
export const askLists = createStore<About | null>(null);
/** A folder of a collection, held: its sheet is in screens/collections.tsx. */
export const aboutFolder = createStore<{ collection: string; folder: string } | null>(null);

/** Why a TV did not do it, in words. */
export function whyNot(why?: string): string {
  if (why === "child") return tr("Not on a child's profile");
  if (why === "nobody") return tr("Nobody is watching on the TV: pick a profile there first");
  if (why === "away") return tr("The TV does not answer. Is Secretary open on it?");
  if (why === "gone") return tr("It is no longer there");
  if (why === "old") return tr("Secretary on the TV has to be updated first");
  if (why === "nothing") return tr("Nothing is playing");
  return tr("The TV could not do that");
}

/** Opens a title on the TV, or starts it there. A TMDB title gets the id the TV knows it by first. */
export async function onTv(type: CatalogType, t: Title, play: boolean, episode?: { season: number; episode: number }): Promise<boolean> {
  const tv = current();
  if (!tv) return void go("#/tv"), false;
  const known = t.id.startsWith("tmdb:") ? await details(type, t.id, t).catch(() => null) : t;
  if (!known) return void say(tr("Nothing plays under this title")), false;
  const r = await ask(tv.id, { do: "open", play, title: refOf(kindOf(type, known), known), ...(episode && { episode: { season: episode.season, episode: episode.episode } }) });
  say(r.ok ? (play ? tr("Starting on {tv}", { tv: tv.name }) : tr("Opened on {tv}", { tv: tv.name })) : whyNot(r.why));
  return r.ok;
}

export function TitleActions() {
  const a = useStore(about);
  if (!a) return null;
  const { type, title, going, list } = a;
  const tv = current();
  const close = () => about.set(null);
  /** The sheet goes first: what it did shows on the page under it. */
  const then = (f: () => void) => () => {
    close();
    f();
  };
  const saved = inLibrary(type, title.id);
  const watched = isTitleWatched(title.id);
  const ep = going?.episode;
  return (
    <Sheet title={title.name} sub={ep ? episodeLabel(ep) : title.year} art={posterOf(title)} onClose={close}>
      {tv && <Line icon="play" title={going ? tr("Resume on {tv}", { tv: tv.name }) : tr("Play on {tv}", { tv: tv.name })} sub={tv.here ? undefined : tr("Secretary is not open there")} disabled={!tv.here} onClick={then(() => void onTv(type, title, true, ep))} />}
      {tv && <Line icon="tv" title={tr("Open on {tv}", { tv: tv.name })} disabled={!tv.here} onClick={then(() => void onTv(type, title, false))} />}
      <Line icon="more" title={tr("Details")} onClick={then(() => openTitle(type, title))} />
      <Line icon={saved ? "check" : "plus"} title={saved ? tr("Remove from My List") : tr("Add to My List")} onClick={then(() => say(toggleSaved(type, title) ? tr("Added to My List") : tr("Removed from My List")))} />
      {mayEdit() && <Line icon="list" title={tr("Lists…")} sub={inLists(title.id).map((l) => l.title).join(", ") || undefined} onClick={then(() => askLists.set({ type, title }))} />}
      <Line icon="eye" title={watched ? tr("Mark as not watched") : tr("Mark as watched")} onClick={then(() => { markTitle(type, title, !watched); say(watched ? tr("Marked as not watched") : tr("Marked as watched")); })} />
      {list && <Line icon="close" title={tr("Take out of “{name}”", { name: list.title })} onClick={then(() => drop(list.id, title.id))} />}
      {going && <Line icon="close" title={tr("Take off Continue watching")} onClick={then(() => void forget(title.id).then((ok) => say(ok ? tr("Taken off Continue watching") : tr("Nuvio could not be reached"))))} />}
    </Sheet>
  );
}
