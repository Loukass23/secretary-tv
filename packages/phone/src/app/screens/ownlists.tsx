// One's own lists of titles (docs/phone.md, "My lists"): all of them, one of them, the sheet that puts a title in, and the
// question that comes before the first one shows on the TV.
import { tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useState } from "preact/hooks";
import type { Item, OwnList } from "../../relay/shelf-format.ts";
import { type About, about, askLists } from "../actions.tsx";
import { cleanTitle } from "../collections.ts";
import { edits, mayEdit, tickedIds, type Title, version } from "../data.ts";
import { Icon } from "../icons.tsx";
import * as own from "../lists-store.ts";
import { back, go, openTitle } from "../nav.ts";
import { createStore, useStore } from "../store.ts";
import { Button, DragList, Empty, Line, Picture, posterOf, say, Sheet, Spinner, Toggle, usePress } from "../ui.tsx";
import { Bar, NameSheet, NotHere, SaveMark, SaveNote } from "./collections.tsx";

export const titleOf = (i: Item): Title => ({ id: i.id, name: i.name, year: i.year ?? "", rating: "", ...(i.poster && { poster: i.poster }), ...(i.background && { background: i.background }) });
const count = (l: OwnList): string => trn(l.items.length, "{n} title", "{n} titles");

/** The list that waits for the answer whether lists may show on the TV. */
const asking = createStore<OwnList | null>(null);
/** On the TV at once when that was allowed before, else asked for. */
function toTv(l: OwnList): void {
  if (own.ready()) own.show(l);
  else asking.set(l);
}

export function AskTv() {
  const l = useStore(asking);
  return l && <Asking key={l.id} l={l} />;
}

function Asking({ l }: { l: OwnList }) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [shared, setShared] = useState(false);
  useEffect(() => {
    void own.addonsAt().then((p) => setShared(p === 1 && own.sharesFirst()), () => {});
  }, []);
  const yes = async () => {
    setBusy(true);
    setWhy("");
    try {
      await own.connect();
      own.show(own.listBy(l.id) ?? l);
      asking.set(null);
      say(tr("“{name}” is on the TV", { name: l.title }));
    } catch (err) {
      console.warn("[lists]", err);
      setWhy(tr("That did not work, and nothing was changed on the TV. Try again in a moment."));
    }
    setBusy(false);
  };
  return (
    <Sheet title={tr("Show it on the TV?")} sub={l.title} onClose={() => asking.set(null)}>
      <div class="stack">
        <p>{tr("The TV reads lists from addons. So one more is added to this profile, “My lists”, served by this app's own site at a private address. The site keeps the titles in your lists, and not whose they are.")}</p>
        <p class="quiet">{shared ? tr("This profile uses the addons of the account's first profile, so it is added there. The others stay as they are.") : tr("Your other addons stay as they are. This is asked once.")}</p>
        {why && <p role="alert">{why}</p>}
        <Button primary icon="tv" busy={busy} onClick={() => void yes()}>{busy ? tr("Adding…") : tr("Show it on the TV")}</Button>
        <Button quiet disabled={busy} onClick={() => asking.set(null)}>{tr("Only on the phone for now")}</Button>
      </div>
    </Sheet>
  );
}

// --- Putting a title in ----------------------------------------------------------------------------------------------

export function AddToList() {
  const a = useStore(askLists);
  // Made anew for each title: nothing of the last one is there to be put back.
  return a && <Adding key={a.title.id} a={a} />;
}

function Adding({ a }: { a: About }) {
  useStore(own.entry.shown);
  const [item, setItem] = useState<Item | null | undefined>(undefined);
  const [naming, setNaming] = useState(false);
  useEffect(() => {
    let live = true;
    void own.toItem(a.type, a.title).then((i) => live && setItem(i), () => live && setItem(null));
    return () => {
      live = false;
    };
  }, []);
  const close = () => askLists.set(null);
  const make = (title: string) => {
    const no = own.noRoom();
    if (no) return say(no);
    const id = own.make(title, item ? [item] : []);
    close();
    toTv(own.listBy(id)!);
  };
  if (naming) return <NameSheet key="name" title={tr("New list")} go={tr("Make it")} onName={make} onClose={close} />;
  const all = own.lists();
  const flip = (l: OwnList) => {
    if (!item) return;
    if (l.items.some((i) => i.id === item.id)) return own.drop(l.id, item.id);
    const no = own.noRoom(l.id);
    if (no) return say(no);
    own.put(l.id, item);
  };
  return (
    <Sheet key="lists" title={tr("Lists")} sub={a.title.name} art={posterOf(a.title)} onClose={close}>
      {item === undefined ? <Spinner /> : item === null ? <p>{tr("The TV would not know this title, so it cannot be in a list.")}</p> : (
        <>
          {all.map((l) => {
            const has = l.items.some((i) => i.id === item.id);
            return (
              <button key={l.id} type="button" class="line" role="checkbox" aria-checked={has} onClick={() => flip(l)}>
                <Icon name="list" size={22} />
                <span class="line-text"><b>{l.title}</b><small>{count(l)}</small></span>
                <i class="tickbox">{has && <Icon name="check" size={16} />}</i>
              </button>
            );
          })}
          {!all.length && <p>{tr("A list holds the titles you pick: for a movie night, for the holidays, for a rainy Sunday.")}</p>}
          <Line icon="plus" title={tr("New list")} onClick={() => setNaming(true)} />
        </>
      )}
    </Sheet>
  );
}

// --- The pages -------------------------------------------------------------------------------------------------------

export function ListsPage() {
  useStore(version);
  useStore(own.entry.shown);
  useStore(edits.shown);
  const [naming, setNaming] = useState(false);
  if (!mayEdit()) return <><Bar title={tr("My lists")} /><NotHere /></>;
  const all = own.lists();
  const make = (title: string) => {
    const no = own.noRoom();
    if (no) return say(no);
    const id = own.make(title);
    setNaming(false);
    go(`#/lists/${id}`);
  };
  return (
    <>
      <Bar title={tr("My lists")}><SaveMark store={own.entry} /></Bar>
      <div class="page-pad">
        <SaveNote store={own.entry} />
        <Button primary icon="plus" onClick={() => setNaming(true)}>{tr("New list")}</Button>
        {all.length > 0 ? (
          <div class="group">
            {all.map((l) => {
              const art = l.items.find((i) => i.background)?.background;
              return (
                <button key={l.id} type="button" class="line" onClick={() => go(`#/lists/${l.id}`)}>
                  <span class={`thumb${art ? "" : " is-icon"}`}>{art ? <Picture src={art} name="" /> : <Icon name="list" size={22} />}</span>
                  <span class="line-text"><b>{l.title}</b><small>{[l.items.length ? count(l) : tr("Empty"), own.onTvNow(l) && tr("On the TV")].filter(Boolean).join(" · ")}</small></span>
                  <Icon name="right" size={18} />
                </button>
              );
            })}
          </div>
        ) : <div class="note"><p>{tr("A list holds the titles you pick: for a movie night, for the holidays, for a rainy Sunday.")}</p><p class="quiet">{tr("Open any title, or hold its poster, and tap Lists.")}</p></div>}
      </div>
      {naming && <NameSheet title={tr("New list")} go={tr("Make it")} onName={make} onClose={() => setNaming(false)} />}
    </>
  );
}

function Tile({ list, item, ticked }: { list: OwnList; item: Item; ticked: boolean }) {
  const title = titleOf(item);
  const press = usePress(() => openTitle(item.type, title), () => about.set({ type: item.type, title, list: { id: list.id, title: list.title } }));
  return (
    <button type="button" class="poster" {...press} aria-label={[item.name, item.year].filter(Boolean).join(", ")}>
      <Picture src={posterOf(title)} name={item.name} />
      {ticked && <span class="tick"><Icon name="check" size={14} /></span>}
    </button>
  );
}

export function ListPage({ id }: { id: string }) {
  useStore(version);
  useStore(own.entry.shown);
  useStore(edits.shown);
  const l = own.listBy(id);
  if (!mayEdit()) return <><Bar title="" /><NotHere /></>;
  return l ? <One key={id} l={l} /> : <><Bar title="" /><Empty title={tr("This list is gone")} /></>;
}

function One({ l }: { l: OwnList }) {
  const [name, setName] = useState(l.title);
  const [arranging, setArranging] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const here = own.onTvNow(l);
  const ticked = tickedIds();
  const keepName = () => {
    const clean = cleanTitle(name);
    if (!clean) return setName(l.title);
    setName(clean);
    if (clean !== l.title) own.name(l.id, clean);
  };
  const del = () => {
    own.forgetList(l.id);
    say(tr("Deleted “{name}”", { name: l.title }), { label: tr("Undo"), run: () => own.bringBack(l, here) });
    back();
  };
  return (
    <>
      <header class="page-bar">
        <Button icon="back" quiet label={tr("Back")} onClick={back} />
        <input class="title-in" value={name} aria-label={tr("Name")} maxLength={60} autocomplete="off" spellcheck={false} enterkeyhint="done" onInput={(e) => setName(e.currentTarget.value)} onBlur={keepName} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        <SaveMark store={own.entry} />
      </header>
      <div class="page-pad">
        <SaveNote store={own.entry} />
        <div class="group"><Toggle icon="tv" title={tr("On the TV")} sub={tr("In the collection “My lists”")} on={here} onChange={(on) => (on ? toTv(l) : own.hide(l))} /></div>
        <div class="between">
          <p class="quiet">{count(l)}</p>
          {l.items.length > 1 && <button type="button" class="text" aria-pressed={arranging} onClick={() => setArranging(!arranging)}>{arranging ? tr("Done") : tr("Arrange")}</button>}
        </div>
        {!l.items.length && <div class="note"><p>{tr("Nothing here yet.")}</p><p class="quiet">{tr("Open any title, or hold its poster, and tap Lists.")}</p><Button icon="search" onClick={() => go("#/search")}>{tr("Search")}</Button></div>}
        {arranging && (
          <DragList
            label={l.title}
            rows={l.items.map((i) => ({
              key: i.id, name: i.name,
              node: (
                <>
                  <Button icon="close" quiet label={tr("Remove “{name}”", { name: i.name })} onClick={() => own.drop(l.id, i.id)} />
                  <button type="button" class="line is-title" onClick={() => openTitle(i.type, titleOf(i))}>
                    <span class="thumb"><Picture src={posterOf(titleOf(i))} name="" /></span>
                    <span class="line-text"><b>{i.name}</b><small>{i.year}</small></span>
                  </button>
                </>
              ),
            }))}
            onOrder={(ids) => own.order(l.id, ids)}
          />
        )}
      </div>
      {!arranging && l.items.length > 0 && <div class="grid">{l.items.map((i) => <Tile key={i.id} list={l} item={i} ticked={ticked.has(i.id)} />)}</div>}
      <div class="page-pad is-end">
        <div class="group"><Line icon="trash" danger title={tr("Delete this list")} onClick={() => setLeaving(true)} /></div>
      </div>
      {leaving && (
        <Sheet title={tr("Delete “{name}”?", { name: l.title })} sub={count(l)} onClose={() => setLeaving(false)}>
          <p>{tr("The titles stay where they are elsewhere: My List and what you watched do not change.")}</p>
          <Button onClick={del}>{tr("Delete")}</Button>
        </Sheet>
      )}
    </>
  );
}
