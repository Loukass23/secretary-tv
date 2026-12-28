import { episodeLabel } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { ratingLabel } from "@secretary/catalog-kit/src/lib/cinemeta.ts";
import type { CollectionFolder, NuvioCollection } from "@secretary/nuvio";
import { tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { about, aboutFolder, onTv } from "./actions.tsx";
import { type CatalogType, details, kindOf, mayEdit, type Pager, type RowDef, tickedIds, type Title, titlesAt, type UnifiedResumeEntry } from "./data.ts";
import { Icon } from "./icons.tsx";
import { listBy } from "./lists-store.ts";
import { isListsAddon } from "../relay/shelf-format.ts";
import { go, openTitle } from "./nav.ts";
import { backdropOf, Button, Picture, posterOf, Spinner, usePress } from "./ui.tsx";

export function Poster({ type, title, ticked }: { type: CatalogType; title: Title; ticked?: boolean }) {
  const kind = kindOf(type, title);
  const press = usePress(() => openTitle(kind, title), () => about.set({ type: kind, title }));
  return (
    <button type="button" class="poster" {...press} aria-label={[title.name, title.year].filter(Boolean).join(", ")}>
      <Picture src={posterOf(title)} name={title.name} />
      {ticked && <span class="tick"><Icon name="check" size={14} /></span>}
    </button>
  );
}

/** A title in progress as its page has it: Nuvio keeps the place, and a name or a picture only sometimes. */
export function useFilled(type: CatalogType, title: Title): Title {
  const [full, setFull] = useState<Title | null>(null);
  useEffect(() => {
    let live = true;
    details(type, title.id, title).then((t) => live && setFull(t), () => {});
    return () => {
      live = false;
    };
  }, [type, title.id]);
  return full?.id === title.id ? full : title;
}

/** What is in progress: the still, how far, and which episode. A tap opens it; its play button starts it on the TV. */
export function GoingTile({ entry }: { entry: UnifiedResumeEntry }) {
  const { type, episode, posSec, durSec } = entry;
  const title = useFilled(type, entry.title);
  const press = usePress(() => openTitle(type, title), () => about.set({ type, title, going: entry }));
  const part = durSec > 0 ? Math.min(1, posSec / durSec) : 0;
  const left = part > 0 ? trn(Math.max(1, Math.round((durSec - posSec) / 60)), "{n} min left", "{n} min left") : episode ? tr("Next episode") : "";
  return (
    <div class="going">
      <button type="button" class="going-art" {...press} aria-label={title.name}>
        <Picture src={backdropOf(title)} name={title.name} />
        {part > 0 && <i class="bar"><b style={{ width: `${part * 100}%` }} /></i>}
      </button>
      <span class="going-play"><Button icon="play" label={tr("Resume on the TV")} onClick={() => void onTv(type, title, true, episode)} /></span>
      <b>{title.name}</b>
      <small>{[episode && episodeLabel(episode), left].filter(Boolean).join(" · ")}</small>
    </div>
  );
}

const SHAPE = { POSTER: "is-poster", LANDSCAPE: "is-wide", SQUARE: "is-square" } as const;
export function FolderTile({ collection, folder }: { collection: NuvioCollection; folder: CollectionFolder }) {
  // One's own list opens as itself, where it can be changed.
  const mine = folder.catalogSources.flatMap((s) => (s.provider === "addon" && isListsAddon(s.addonId) ? (listBy(s.catalogId) ?? []) : []))[0];
  const press = usePress(() => go(mine ? `#/lists/${mine.id}` : `#/c/${encodeURIComponent(collection.id)}/${encodeURIComponent(folder.id)}`), mayEdit() ? () => aboutFolder.set({ collection: collection.id, folder: folder.id }) : undefined);
  return (
    <button type="button" class={`folder ${SHAPE[folder.tileShape]}`} {...press}>
      <span class="folder-art">
        {folder.coverImageUrl ? <Picture src={folder.coverImageUrl} name={folder.title} /> : <span class="noart">{folder.coverEmoji && <i>{folder.coverEmoji}</i>}{folder.title}</span>}
      </span>
      {folder.coverImageUrl && !folder.hideTitle && <small>{folder.title}</small>}
    </button>
  );
}

export function Row({ title, onMore, children }: { title: string; onMore?: () => void; children: ComponentChildren }) {
  return (
    <section class="row">
      <header>
        <h2>{title}</h2>
        {onMore && (
          <button type="button" class="all" onClick={onMore}>
            {tr("See all")}
            <Icon name="right" size={16} />
          </button>
        )}
      </header>
      <div class="strip">{children}</div>
    </section>
  );
}

/** One of the lists: asked for once it is about to be seen, and gone when it has nothing. */
export function ListRow({ def, title }: { def: RowDef; title: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [items, setItems] = useState<Title[] | null>(null);
  useEffect(() => {
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "500px 0px" });
    if (ref.current) o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let live = true;
    titlesAt(def.url, def.kind).then((t) => live && setItems(t), () => live && setItems([]));
    return () => {
      live = false;
    };
  }, [near, def.url]);
  if (items && !items.length) return null;
  const ticked = items ? tickedIds() : null;
  return (
    <div ref={ref}>
      <Row title={title} onMore={def.page ? () => go(`#/l/${def.kind}/${encodeURIComponent(def.id)}`) : undefined}>
        {items ? items.slice(0, 30).map((t) => <Poster key={t.id} type={def.kind} title={t} ticked={ticked?.has(t.id)} />) : Array.from({ length: 5 }, (_, i) => <span class="poster is-empty" key={i} />)}
      </Row>
    </div>
  );
}

/** A list that goes on under the finger. */
export function Grid({ pager, kind }: { pager: Pager; kind: CatalogType }) {
  const [items, setItems] = useState<Title[]>([]);
  const [state, setState] = useState<"more" | "over" | "failed">("more");
  const [turn, setTurn] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  useEffect(() => {
    let live = true;
    const more = () => {
      if (busy.current || !live) return;
      busy.current = true;
      pager.more().then(
        (t) => {
          busy.current = false;
          if (!live) return;
          if (!t.length) return setState("over");
          setItems((was) => [...was, ...t]);
          // The end may still be in view: the next page is asked for once this one is drawn.
          setTurn((x) => x + 1);
        },
        () => {
          busy.current = false;
          if (live) setState("failed");
        },
      );
    };
    if (state !== "more") return;
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && more(), { rootMargin: "900px 0px" });
    if (end.current) o.observe(end.current);
    return () => {
      live = false;
      busy.current = false;
      o.disconnect();
    };
  }, [pager, state, turn]);
  const ticked = tickedIds();
  return (
    <>
      <div class="grid">{items.map((t) => <Poster key={t.id} type={t.catalogType ?? kind} title={t} ticked={ticked.has(t.id)} />)}</div>
      <div ref={end}>
        {state === "more" && <Spinner />}
        {state === "over" && !items.length && <p class="quiet">{tr("Nothing here yet.")}</p>}
        {state === "failed" && (
          <p class="quiet">
            {tr("This list does not answer.")} <button type="button" class="text" onClick={() => setState("more")}>{tr("Try again")}</button>
          </p>
        )}
      </div>
    </>
  );
}

export const metaLine = (t: Pick<Title, "year" | "runtime" | "rating">, more: (string | undefined)[] = []): string => [t.year, ...more, t.runtime, ratingLabel(t.rating)].filter(Boolean).join(" · ");
