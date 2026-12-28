// The profile's collections, changed from the phone (docs/phone.md, "Collections"): all of them, one of them, and the page
// that fills one. What the family manager wrote is only shown, moved and hidden; to change it, one makes a copy.
import { findFolder, folderBackdrop, loadNuvioCollections } from "@secretary/catalog-kit/src/lib/nuviocollections.ts";
import { tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { aboutFolder } from "../actions.tsx";
import type { CollectionStore, Version } from "../collection-store.ts";
import { add, addFolders, cleanTitle, copyFolder, copyIn, type Edit, find, folderFrom, foldersOf, isManaged, listIn, newCollection, newId, orderFolders, pictureOf, pin, type Raw, rawId, rawSources, remove, removeFolder, rename, renameFolder } from "../collections.ts";
import { cardOf, edits, everyList, homeCards, type List, makeOwn, mayEdit, pageSources, pictureFor, sourcesOf, tvHome, version, versions } from "../data.ts";
import { setCard } from "../home-store.ts";
import { Icon } from "../icons.tsx";
import { back, go } from "../nav.ts";
import { createStore, useStore } from "../store.ts";
import { FolderTile } from "../tiles.tsx";
import { Button, DragList, Empty, Field, Line, Picture, say, Segmented, Sheet, Spinner, Toggle } from "../ui.tsx";

export const Bar = ({ title, children }: { title: string; children?: ComponentChildren }) => (
  <header class="page-bar">
    <Button icon="back" quiet label={tr("Back")} onClick={back} />
    <h1>{title}</h1>
    {children}
  </header>
);

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const coverOf = (f: Raw | undefined): string | undefined => (f && (text(f.coverImageUrl) || text(f.heroBackdropUrl))) || undefined;
const folderCount = (c: Raw): string => trn(foldersOf(c).length, "{n} folder", "{n} folders");

/** Changes one and offers the way back. */
function changeAnd(what: string, id: string, edit: Edit): void {
  const was = edits.shown.get();
  if (!was || !edits.change(what, id, edit)) return void say(tr("Nuvio could not be reached"));
  say(what, { label: tr("Undo"), run: () => void edits.change(tr("Undid: {what}", { what }), "", () => was) });
}

type Saver = Pick<CollectionStore, "saving" | "flush">;
/** In the bar, where it moves nothing: whether what was changed is with the profile yet. */
export function SaveMark({ store }: { store: Saver }) {
  const s = useStore(store.saving);
  const [touched, setTouched] = useState(false);
  useEffect(() => void (s !== "saved" && setTouched(true)), [s]);
  return <small class="saving" role="status">{s === "saving" || s === "waiting" ? tr("Saving…") : touched && s === "saved" ? tr("Saved") : ""}</small>;
}

/** What to do when it could not be. */
export function SaveNote({ store }: { store: Saver }) {
  const s = useStore(store.saving);
  if (s === "failed") return <p class="saving is-bad" role="alert">{tr("Not saved: Nuvio could not be reached.")} <button type="button" class="text" onClick={() => void store.flush()}>{tr("Try again")}</button></p>;
  if (s === "moved") return <p class="saving is-bad" role="alert">{tr("Somebody else changed it at the same moment. This is their version: make your change again.")}</p>;
  if (s === "full") return <p class="saving is-bad" role="alert">{tr("That is more than Nuvio's apps can show, so it was not saved.")}</p>;
  return null;
}

/** The list was never read: with no network there is nothing to change. */
const NotYet = () => (navigator.onLine === false ? <Empty title={tr("Nuvio does not answer")}><p>{tr("Check the phone's connection.")}</p></Empty> : <Spinner />);
export const NotHere = () => <Empty title={tr("Not on a child's profile")}><p>{tr("The family manager arranges a child's profile.")}</p></Empty>;

// --- All of them ------------------------------------------------------------------------------------------------------

export function NameSheet({ title, first = "", go: label, onName, onClose }: { title: string; first?: string; go: string; onName: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(first);
  const clean = cleanTitle(name);
  return (
    <Sheet title={title} onClose={onClose}>
      <form class="stack" onSubmit={(e) => { e.preventDefault(); if (clean) onName(clean); }}>
        <Field label={tr("Name")} value={name} onValue={setName} maxLength={60} />
        <Button primary type="submit" disabled={!clean}>{label}</Button>
      </form>
    </Sheet>
  );
}

function CollectionLine({ c, on }: { c: Raw; on: boolean }) {
  const folders = foldersOf(c);
  return (
    <button type="button" class="line" onClick={() => go(`#/collections/${encodeURIComponent(rawId(c))}`)}>
      <span class="thumb"><Picture src={coverOf(folders.find((f) => coverOf(f)))} name={text(folders[0]?.coverEmoji)} /></span>
      <span class="line-text">
        <b>{text(c.title)}</b>
        <small>{[folders.length ? folderCount(c) : tr("Empty"), !on && tr("Hidden on the TV")].filter(Boolean).join(" · ")}</small>
      </span>
      <Icon name="right" size={18} />
    </button>
  );
}

export function CollectionsPage() {
  const list = useStore(edits.shown);
  useStore(version);
  const before = useStore(versions.value);
  const [naming, setNaming] = useState(false);
  const [past, setPast] = useState(false);
  if (!mayEdit()) return <><Bar title={tr("Collections")} /><NotHere /></>;
  const all = (list ?? []).filter((c): c is Raw => rawId(c) !== "");
  const off = new Set(tvHome().filter((c) => !c.on).map((c) => c.key));
  const [mine, theirs] = [all.filter((c) => !isManaged(c)), all.filter(isManaged)];
  const make = (title: string) => {
    const c = newCollection(title, []);
    if (!edits.change(tr("Made “{name}”", { name: title }), rawId(c), add(c))) return void say(tr("Nuvio could not be reached"));
    setNaming(false);
    go(`#/collections/${encodeURIComponent(rawId(c))}`);
  };
  const lines = (l: Raw[]) => <div class="group">{l.map((c) => <CollectionLine key={rawId(c)} c={c} on={!off.has(cardOf(rawId(c)))} />)}</div>;
  return (
    <>
      <Bar title={tr("Collections")}><SaveMark store={edits} /></Bar>
      <div class="page-pad">
        <SaveNote store={edits} />
        {!list ? <NotYet /> : (
          <>
            <Button primary icon="plus" onClick={() => setNaming(true)}>{tr("New collection")}</Button>
            {mine.length > 0 && <section><h2>{tr("Yours")}</h2>{lines(mine)}</section>}
            {theirs.length > 0 && <section><h2>{tr("From the family manager")}</h2>{lines(theirs)}</section>}
            <div class="group">
              <Line icon="tv" title={tr("Order on the TV")} sub={tr("Move and hide the cards of its home")} onClick={() => go("#/tvhome")} />
              {before.length > 0 && <Line icon="undo" title={tr("Earlier versions")} sub={tr("The last five, kept on this phone")} onClick={() => setPast(true)} />}
            </div>
          </>
        )}
      </div>
      {naming && <NameSheet title={tr("New collection")} go={tr("Make it")} onName={make} onClose={() => setNaming(false)} />}
      {past && <Past onClose={() => setPast(false)} />}
    </>
  );
}

function Past({ onClose }: { onClose: () => void }) {
  const [sure, setSure] = useState<Version | null>(null);
  const when = (at: number) => new Date(at).toLocaleString(document.documentElement.lang, { weekday: "short", hour: "2-digit", minute: "2-digit" });
  return sure ? (
    <Sheet key="sure" title={tr("Put all collections back?")} sub={when(sure.at)} onClose={() => setSure(null)}>
      <p>{tr("They become again what they were before “{what}”. What they are now is kept too.", { what: sure.what })}</p>
      <Button primary onClick={() => { edits.putBack(sure, tr("Put back")); onClose(); say(tr("Collections put back")); }}>{tr("Put them back")}</Button>
    </Sheet>
  ) : (
    <Sheet key="list" title={tr("Earlier versions")} sub={tr("The last five, kept on this phone")} onClose={onClose}>
      {edits.versions().map((v) => <Line key={v.at} icon="undo" title={tr("Before: {what}", { what: v.what })} sub={when(v.at)} onClick={() => setSure(v)} />)}
    </Sheet>
  );
}

// --- One of them ------------------------------------------------------------------------------------------------------

export function CollectionPage({ id }: { id: string }) {
  const list = useStore(edits.shown);
  useStore(version);
  const c = list && find(list, id);
  if (!mayEdit()) return <><Bar title="" /><NotHere /></>;
  if (!list) return <><Bar title="" /><NotYet /></>;
  if (!c) return <><Bar title="" /><Empty title={tr("This collection is gone")} /></>;
  return isManaged(c) ? <Theirs key={id} id={id} c={c} /> : <Mine key={id} id={id} c={c} />;
}

function OnHome({ id }: { id: string }) {
  const on = tvHome().find((x) => x.key === cardOf(id))?.on !== false;
  return <Toggle icon="tv" title={tr("On the TV's home")} sub={tr("And on this phone's")} on={on} onChange={(v) => homeCards.change(setCard(cardOf(id), v))} />;
}

/** The manager's: to look at, move and hide. */
function Theirs({ id, c }: { id: string; c: Raw }) {
  const shown = loadNuvioCollections().find((x) => x.id === id);
  const copy = () => {
    const mine = makeOwn(id, tr("Copied “{name}”", { name: text(c.title) }));
    if (!mine) return void say(tr("Nuvio could not be reached"));
    say(tr("This one is yours. The original is hidden."));
    go(`#/collections/${encodeURIComponent(mine)}`, true);
  };
  return (
    <>
      <Bar title={text(c.title)} />
      <div class="page-pad">
        <SaveNote store={edits} />
        <div class="note">
          <p>{tr("The family manager writes this collection, and would undo a change made here. Make your own copy to change it: the TV then shows yours in its place.")}</p>
          <Button primary icon="copy" onClick={copy}>{tr("Make my own copy")}</Button>
        </div>
        <div class="group"><OnHome id={id} /></div>
        <h2>{folderCount(c)}</h2>
        <div class="folders">{shown?.folders.map((f) => <FolderTile key={f.id} collection={shown} folder={f} />)}</div>
      </div>
    </>
  );
}

function Mine({ id, c }: { id: string; c: Raw }) {
  const [name, setName] = useState(text(c.title));
  const [open, setOpen] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const folders = foldersOf(c);
  const keepName = () => {
    const clean = cleanTitle(name);
    if (!clean) return setName(text(c.title));
    setName(clean);
    if (clean !== c.title) edits.change(tr("Renamed “{name}”", { name: text(c.title) }), id, rename(id, clean));
  };
  const drop = (f: Raw) => (setOpen(null), changeAnd(tr("Removed “{name}”", { name: text(f.title) }), id, removeFolder(id, rawId(f))));
  const del = () => {
    changeAnd(tr("Deleted “{name}”", { name: text(c.title) }), id, remove(id));
    back();
  };
  const here = open !== null && folders.find((f) => rawId(f) === open);
  return (
    <>
      <header class="page-bar">
        <Button icon="back" quiet label={tr("Back")} onClick={back} />
        <input class="title-in" value={name} aria-label={tr("Name")} maxLength={60} autocomplete="off" spellcheck={false} enterkeyhint="done" onInput={(e) => setName(e.currentTarget.value)} onBlur={keepName} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        <SaveMark store={edits} />
      </header>
      <div class="page-pad">
        <SaveNote store={edits} />
        {folders.length > 0 ? (
          <DragList
            label={tr("Folders")}
            rows={folders.map((f) => ({
              key: rawId(f), name: text(f.title),
              node: (
                <button type="button" class="line" onClick={() => setOpen(rawId(f))}>
                  <span class="thumb"><Picture src={coverOf(f)} name={text(f.coverEmoji)} /></span>
                  <span class="line-text">
                    <b>{text(f.title)}</b>
                    <small>{rawSources(f).map((s) => text(s.title) || text(s.catalogName)).filter((t) => t && t !== f.title).slice(0, 3).join(" · ")}</small>
                  </span>
                </button>
              ),
            }))}
            onOrder={(keys) => void edits.change(tr("Moved a folder of “{name}”", { name: text(c.title) }), id, orderFolders(id, keys))}
          />
        ) : <div class="note"><p>{tr("A collection holds folders, and each folder shows the titles of one or more lists. Add the first one.")}</p></div>}
        <Button primary={!folders.length} icon="plus" onClick={() => go(`#/collections/${encodeURIComponent(id)}/add`)}>{tr("Add folders")}</Button>
        <div class="group">
          <OnHome id={id} />
          <Toggle icon="up" title={tr("Ahead of the others")} sub={tr("In Nuvio's apps too")} on={c.pinToTop === true} onChange={(on) => void edits.change(on ? tr("Put “{name}” ahead", { name: text(c.title) }) : tr("Took “{name}” back in line", { name: text(c.title) }), id, pin(id, on))} />
        </div>
        <div class="group"><Line icon="trash" danger title={tr("Delete this collection")} onClick={() => setLeaving(true)} /></div>
      </div>
      {here && <FolderSheet key={open} id={id} f={here} onDrop={() => drop(here)} onClose={() => setOpen(null)} />}
      {leaving && (
        <Sheet title={tr("Delete “{name}”?", { name: text(c.title) })} sub={folderCount(c)} onClose={() => setLeaving(false)}>
          <p>{tr("It goes from the TV and from Nuvio's apps. The titles and lists in it stay where they are.")}</p>
          <Button onClick={del}>{tr("Delete")}</Button>
        </Sheet>
      )}
    </>
  );
}

function FolderSheet({ id, f, onDrop, onClose }: { id: string; f: Raw; onDrop: () => void; onClose: () => void }) {
  const [name, setName] = useState(text(f.title));
  const [choosing, setChoosing] = useState(false);
  const folder = rawId(f);
  const keep = () => {
    const clean = cleanTitle(name);
    if (clean && clean !== f.title) edits.change(tr("Renamed “{name}”", { name: text(f.title) }), id, renameFolder(id, folder, clean));
    onClose();
  };
  if (choosing) return <PictureSheet key="pictures" id={id} folder={folder} name={text(f.title)} onClose={() => setChoosing(false)} />;
  return (
    <Sheet key="folder" title={text(f.title)} sub={trn(rawSources(f).length, "{n} list", "{n} lists")} onClose={onClose}>
      <form class="stack" onSubmit={(e) => { e.preventDefault(); keep(); }}>
        <Field label={tr("Name")} value={name} onValue={setName} maxLength={60} />
        <Button primary type="submit" disabled={!cleanTitle(name)}>{tr("Done")}</Button>
      </form>
      <Line icon="picture" title={tr("Choose another picture")} onClick={() => setChoosing(true)} />
      <Line icon="trash" danger title={tr("Remove from this collection")} onClick={onDrop} />
    </Sheet>
  );
}

/** Artwork of the titles in the folder. */
function PictureSheet({ id, folder, name, onClose }: { id: string; folder: string; name: string; onClose: () => void }) {
  const [art, setArt] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    const hit = findFolder(loadNuvioCollections(), id, folder);
    if (!hit) return setArt([]);
    pageSources(sourcesOf(hit.folder)).more().then((t) => live && setArt([...new Set(t.flatMap((x) => x.background ?? []))].slice(0, 24)), () => live && setArt([]));
    return () => {
      live = false;
    };
  }, []);
  const pick = (src: string) => {
    edits.change(tr("New picture for “{name}”", { name }), id, pictureOf(id, folder, src));
    onClose();
  };
  return (
    <Sheet title={tr("Choose a picture")} sub={tr("From the titles in “{name}”", { name })} onClose={onClose}>
      {!art ? <Spinner /> : !art.length ? <p>{tr("This list does not answer.")}</p> : <div class="arts">{art.map((src) => <button key={src} type="button" class="folder-art" aria-label={tr("This picture")} onClick={() => pick(src)}><Picture src={src} name="" /></button>)}</div>}
    </Sheet>
  );
}

// --- Filling one ------------------------------------------------------------------------------------------------------

const KINDS = [["all", () => tr("All")], ["movie", () => tr("Films")], ["series", () => tr("Shows")], ["anime", () => tr("Anime")]] as const;
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Rows drawn before "Show more": a family's addon has hundreds of lists. */
const FIRST = 40;

export function FillPage({ id }: { id: string }) {
  const list = useStore(edits.shown);
  const v = useStore(version);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("all");
  const [all, setAll] = useState(false);
  const c = list && find(list, id);
  const lists = useMemo(everyList, [v]);
  const words = plain(q.trim()).split(/\s+/).filter(Boolean);
  const hit = (s: string) => words.every((w) => plain(s).includes(w));
  if (!mayEdit() || !list) return <><Bar title={tr("Add folders")} />{mayEdit() ? <NotYet /> : <NotHere />}</>;
  if (!c || isManaged(c)) return <><Bar title={tr("Add folders")} /><Empty title={tr("This collection is gone")} /></>;
  /** A tap puts it in, another takes it out, and either is saved by itself: there is nothing to confirm, or to lose on the way back. */
  const flip = (name: string, what: { raw: Raw } | { list: List }, have: Raw | undefined) => {
    if (have) return changeAnd(tr("Removed “{name}”", { name: text(have.title) }), id, removeFolder(id, rawId(have)));
    const said = tr("Added “{name}”", { name });
    if ("raw" in what) return void edits.change(said, id, addFolders(id, [copyFolder(what.raw)]));
    const f = folderFrom(what.list, name);
    edits.change(said, id, addFolders(id, [f]));
    // Its picture is asked for meanwhile, and given to it unless it was taken out or got another.
    void pictureFor(what.list).then((src) => {
      const now = foldersOf(find(edits.shown.get() ?? [], id) ?? {}).find((x) => rawId(x) === rawId(f));
      if (src && now && !coverOf(now)) edits.change(said, id, pictureOf(id, rawId(f), src), true);
    });
  };
  // Not what is hidden: it is most often the original of a copy that stands beside it.
  const off = new Set(tvHome().filter((x) => !x.on).map((x) => x.key));
  const others = kind !== "all" ? [] : list.filter((x): x is Raw => rawId(x) !== "" && rawId(x) !== id && !off.has(cardOf(rawId(x)))).map((x) => ({ x, folders: foldersOf(x).filter((f) => hit(`${text(x.title)} ${text(f.title)}`)) })).filter((o) => o.folders.length);
  const found = lists.filter((l) => (kind === "all" || l.kind === kind) && hit(`${l.name} ${l.addonName}`));
  const row = (key: string, title: string, sub: string, src: string | undefined, emoji: string, what: { raw: Raw } | { list: List }) => {
    const have = "raw" in what ? copyIn(c, what.raw) : listIn(c, what.list);
    return (
      <button key={key} type="button" class="line" role="checkbox" aria-checked={have !== undefined} onClick={() => flip(title, what, have)}>
        {"raw" in what ? <span class="thumb"><Picture src={src} name={emoji} /></span> : <Icon name={what.list.kind === "movie" ? "film" : "tv"} size={22} />}
        <span class="line-text"><b>{title}</b><small>{sub}</small></span>
        <i class="tickbox">{have && <Icon name="check" size={16} />}</i>
      </button>
    );
  };
  const kindName = (l: List) => (l.kind === "movie" ? tr("Films") : l.kind === "series" ? tr("Shows") : tr("Anime"));
  return (
    <>
      <header class="page-bar is-top">
        <Button icon="back" quiet label={tr("Back")} onClick={back} />
        <span class="line-text"><h1>{text(c.title)}</h1><small>{folderCount(c)}<SaveMark store={edits} /></small></span>
        <Button primary onClick={back}>{tr("Done")}</Button>
      </header>
      <form class="search is-in" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
        <Icon name="search" size={22} />
        <input type="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder={tr("A genre, a studio, a saga…")} aria-label={tr("Search")} autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck={false} enterkeyhint="search" maxLength={60} />
        {q && <Button icon="close" quiet label={tr("Clear")} onClick={() => setQ("")} />}
      </form>
      <Segmented label={tr("What to show")} value={kind} onPick={setKind} items={KINDS.filter(([k]) => k === "all" || lists.some((l) => l.kind === k)).map(([k, label]) => ({ id: k, label: label() }))} />
      <div class="page-pad">
        <SaveNote store={edits} />
        <p class="quiet">{tr("Tap to add, tap again to take out. It saves by itself.")}</p>
        {others.map(({ x, folders }) => (
          <section key={rawId(x)}>
            <h2>{text(x.title)}</h2>
            <div class="group">{folders.map((f) => row(`f:${rawId(x)}/${rawId(f)}`, text(f.title), tr("Copied with its picture"), coverOf(f), text(f.coverEmoji), { raw: f }))}</div>
          </section>
        ))}
        {found.length > 0 && (
          <section>
            <h2>{tr("Lists of your addons")}</h2>
            <div class="group">{found.slice(0, all ? undefined : FIRST).map((l) => row(`l:${l.url}`, l.name, `${kindName(l)} · ${l.addonName}`, undefined, "", { list: l }))}</div>
            {!all && found.length > FIRST && <button type="button" class="text" onClick={() => setAll(true)}>{tr("Show all {n}", { n: found.length })}</button>}
          </section>
        )}
        {!others.length && !found.length && <Empty title={q ? tr("Nothing found for “{q}”", { q: q.trim() }) : tr("Nothing here yet.")} />}
      </div>
    </>
  );
}

// --- From elsewhere: a folder or a list into one of one's collections --------------------------------------------------

/** What is to be put in a collection: `make` fetches a picture for it if it needs one. */
export interface Portion {
  name: string;
  make(): Promise<Raw>;
}
export const portion = createStore<Portion | null>(null);
export const listPortion = (l: List): Portion => ({ name: l.name, make: async () => folderFrom(l, l.name, await pictureFor(l)) });
export function folderPortion(collection: string, folder: string): Portion | null {
  const c = find(edits.shown.get() ?? [], collection);
  const f = c && foldersOf(c).find((x) => rawId(x) === folder);
  return f ? { name: text(f.title), make: async () => copyFolder(f) } : null;
}

export function AddToCollection() {
  const p = useStore(portion);
  const list = useStore(edits.shown);
  const [naming, setNaming] = useState(false);
  if (!p) return null;
  const close = () => (setNaming(false), portion.set(null));
  const mine = (list ?? []).filter((c): c is Raw => rawId(c) !== "").filter((c) => !isManaged(c));
  const into = async (id: string, title: string, make = false) => {
    close();
    const f = await p.make();
    const what = tr("Added “{name}” to “{to}”", { name: p.name, to: title });
    if (make) changeAnd(what, id, add(newCollection(title, [f], id)));
    else changeAnd(what, id, addFolders(id, [f]));
  };
  if (naming) return <NameSheet key="name" title={tr("New collection")} go={tr("Make it")} onName={(n) => void into(newId(), n, true)} onClose={close} />;
  return (
    <Sheet key="pick" title={tr("Add “{name}” to…", { name: p.name })} onClose={close}>
      {mine.map((c) => <Line key={rawId(c)} icon="layers" title={text(c.title)} sub={foldersOf(c).length ? folderCount(c) : tr("Empty")} onClick={() => void into(rawId(c), text(c.title))} />)}
      <Line icon="plus" title={tr("New collection")} onClick={() => setNaming(true)} />
    </Sheet>
  );
}

/** A long press on a folder's tile. */
export function FolderActions() {
  const a = useStore(aboutFolder);
  const list = useStore(edits.shown);
  const hit = a && findFolder(loadNuvioCollections(), a.collection, a.folder);
  if (!a || !hit) return null;
  const close = () => aboutFolder.set(null);
  const then = (f: () => void) => () => (close(), f());
  const p = folderPortion(a.collection, a.folder);
  return (
    <Sheet title={hit.folder.title} sub={hit.collection.title} art={folderBackdrop(hit.collection, hit.folder)} onClose={close}>
      <Line icon="right" title={tr("Open")} onClick={then(() => go(`#/c/${encodeURIComponent(a.collection)}/${encodeURIComponent(a.folder)}`))} />
      {p && <Line icon="plus" title={tr("Add to a collection…")} onClick={then(() => portion.set(p))} />}
      {list && <Line icon="edit" title={tr("Edit “{name}”", { name: hit.collection.title })} onClick={then(() => go(`#/collections/${encodeURIComponent(a.collection)}`))} />}
      <Line icon="eye" title={tr("Hide “{name}” from the home", { name: hit.collection.title })} sub={tr("On the TV too")} onClick={then(() => { homeCards.change(setCard(cardOf(a.collection), false)); say(tr("Hidden"), { label: tr("Undo"), run: () => homeCards.change(setCard(cardOf(a.collection), true)) }); })} />
    </Sheet>
  );
}
