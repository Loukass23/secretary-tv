import { findFolder, folderBackdrop, loadNuvioCollections } from "@secretary/catalog-kit/src/lib/nuviocollections.ts";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useMemo, useState } from "preact/hooks";
import { type CatalogType, everyList, kinds, mayEdit, pageRow, pageSources, rows, saved, sourcesOf, tickedIds, version } from "../data.ts";
import { useStore } from "../store.ts";
import { Grid, Poster } from "../tiles.tsx";
import { Button, Empty, Picture, Segmented, useLight } from "../ui.tsx";
import { Bar, folderPortion, listPortion, type Portion, portion } from "./collections.tsx";
import { KIND } from "./home.tsx";

/** Puts what the page shows into a collection. */
const Add = ({ p }: { p: Portion | null | undefined }) => (p && mayEdit() ? <Button icon="plus" quiet label={tr("Add to a collection")} onClick={() => portion.set(p)} /> : null);

/** A folder of a collection: everything in it, or one of its lists. */
export function FolderPage({ collection, folder }: { collection: string; folder: string }) {
  const v = useStore(version);
  const hit = useMemo(() => findFolder(loadNuvioCollections(), collection, folder), [v, collection, folder]);
  const sources = useMemo(() => (hit ? sourcesOf(hit.folder) : []), [hit]);
  const [key, setKey] = useState("all");
  const which = sources.map((s) => s.key).join("|");
  const pager = useMemo(() => pageSources(key === "all" ? sources.slice(0, 8) : sources.filter((s) => s.key === key)), [which, key]);
  const art = hit && folderBackdrop(hit.collection, hit.folder);
  useLight(art || undefined);
  if (!hit || !sources.length) return <><Bar title={hit?.folder.title ?? ""} /><Empty title={tr("Nothing here yet.")} /></>;
  return (
    <>
      {art && <div class="hero-art is-low"><Picture src={art} name="" eager /></div>}
      <Bar title={hit.folder.title}><Add p={folderPortion(collection, folder)} /></Bar>
      {sources.length > 1 && <Segmented label={tr("Lists")} value={key} onPick={setKey} items={[{ id: "all", label: tr("All") }, ...sources.map((s) => ({ id: s.key, label: tr(s.title) }))]} />}
      <Grid key={`${which}/${key}`} pager={pager} kind={sources[0].kind} />
    </>
  );
}

export function RowPage({ kind, id }: { kind: CatalogType; id: string }) {
  const v = useStore(version);
  const def = useMemo(() => rows(kind).find((r) => r.id === id), [v, kind, id]);
  const pager = useMemo(() => def && pageRow(def), [def?.url]);
  // Only an addon's list can fill a folder; the general ones are Secretary's own.
  const list = useMemo(() => def && everyList().find((l) => l.url === def.url), [v, def?.url]);
  return (
    <>
      <Bar title={def ? tr(def.title) : ""}><Add p={list && listPortion(list)} /></Bar>
      {def && pager ? <Grid key={def.url} pager={pager} kind={kind} /> : <Empty title={tr("Nothing here yet.")} />}
    </>
  );
}

/** All of My List: what the row on Home has the first of. */
export function SavedPage() {
  useStore(version);
  const [kind, setKind] = useState<CatalogType | "all">("all");
  const list = saved(kind === "all" ? undefined : kind);
  const ticked = tickedIds();
  return (
    <>
      <Bar title={tr("My List")} />
      {kinds().length > 1 && <Segmented label={tr("What to show")} value={kind} onPick={setKind} items={[{ id: "all" as const, label: tr("All") }, ...kinds().map((k) => ({ id: k, label: KIND[k]() }))]} />}
      {list.length ? <div class="grid">{list.map((e) => <Poster key={e.title.id} type={e.type} title={e.title} ticked={ticked.has(e.title.id)} />)}</div> : <Empty title={tr("Nothing here yet.")}><p>{tr("Hold a poster, or open a title, to add it.")}</p></Empty>}
    </>
  );
}
