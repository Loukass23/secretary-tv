import { findFolder, folderBackdrop, loadNuvioCollections } from "@secretary/catalog-kit/src/lib/nuviocollections.ts";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useMemo, useState } from "preact/hooks";
import { type CatalogType, pageRow, pageSources, rows, sourcesOf, version } from "../data.ts";
import { back } from "../nav.ts";
import { useStore } from "../store.ts";
import { Grid } from "../tiles.tsx";
import { Button, Empty, Picture, Segmented, useLight } from "../ui.tsx";

const Bar = ({ title }: { title: string }) => (
  <header class="page-bar">
    <Button icon="back" quiet label={tr("Back")} onClick={back} />
    <h1>{title}</h1>
  </header>
);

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
      <Bar title={hit.folder.title} />
      {sources.length > 1 && <Segmented label={tr("Lists")} value={key} onPick={setKey} items={[{ id: "all", label: tr("All") }, ...sources.map((s) => ({ id: s.key, label: tr(s.title) }))]} />}
      <Grid key={`${which}/${key}`} pager={pager} kind={sources[0].kind} />
    </>
  );
}

export function RowPage({ kind, id }: { kind: CatalogType; id: string }) {
  const v = useStore(version);
  const def = useMemo(() => rows(kind).find((r) => r.id === id), [v, kind, id]);
  const pager = useMemo(() => def && pageRow(def), [def?.url]);
  return (
    <>
      <Bar title={def ? tr(def.title) : ""} />
      {def && pager ? <Grid key={def.url} pager={pager} kind={kind} /> : <Empty title={tr("Nothing here yet.")} />}
    </>
  );
}
