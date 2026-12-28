import { liveSearch, type LiveSearchState } from "@secretary/assistant/src/live-search.ts";
import { recentSearches } from "@secretary/catalog-kit/src/lib/recent-searches.ts";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { whyNot } from "../actions.tsx";
import { type Hit, mayEdit, search, tickedIds } from "../data.ts";
import { Icon } from "../icons.tsx";
import { goTab } from "../nav.ts";
import { ask, current, hasYoutube, tvs } from "../remote.ts";
import { createStore, useStore } from "../store.ts";
import { Poster } from "../tiles.tsx";
import { Button, Line, say, Segmented, Spinner } from "../ui.tsx";
import { Videos } from "./videos.tsx";

const RECENT = recentSearches("phone.searches");
/** Words from elsewhere, for the field to start with. */
const wanted = createStore("");
export const searchFor = (words: string): void => wanted.set(words);
const NONE: LiveSearchState<Hit> = { query: "", results: [], answered: "", searching: false, failed: false };

export function Search({ on }: { on: boolean }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState(NONE);
  const [recent, setRecent] = useState(RECENT.load);
  const [kind, setKind] = useState<"titles" | "videos">("titles");
  const input = useRef<HTMLInputElement>(null);
  const live = useMemo(() => liveSearch<Hit>({ find: search, onChange: setFound }), []);
  useStore(tvs);
  const tv = current();
  useEffect(() => () => live.dispose(), []);
  // Not on a child's profile, and not before a TV said it has it.
  const youtube = mayEdit() && hasYoutube();
  const videos = youtube && kind === "videos";
  useEffect(() => live.set(videos ? "" : text), [text, videos]);
  const from = useStore(wanted);
  useEffect(() => void (from && (setKind("titles"), setText(from), wanted.set(""))), [from]);
  useEffect(() => void (on && !text && input.current?.focus({ preventScroll: true })), [on]);
  const q = text.trim();
  const remember = (t = q) => setRecent((r) => RECENT.add(r, t));
  const results = q ? found.results : [];
  const ticked = useMemo(() => tickedIds(), [results]);
  const showOnTv = async () => {
    if (!tv) return goTab("tv");
    remember();
    const r = await ask(tv.id, { do: "search", text: q });
    say(r.ok ? tr("On {tv}", { tv: tv.name }) : whyNot(r.why));
  };
  return (
    <>
      <form class="search" role="search" onSubmit={(e) => { e.preventDefault(); if (!videos) remember(); input.current?.blur(); }}>
        <Icon name="search" size={22} />
        <input ref={input} type="search" value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder={videos ? tr("Videos on YouTube") : tr("Films, shows and anime")} aria-label={tr("Search")} autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck={false} enterkeyhint="search" maxLength={100} />
        {text && <Button icon="close" quiet label={tr("Clear")} onClick={() => (setText(""), input.current?.focus())} />}
      </form>
      {youtube && <Segmented label={tr("What to search")} items={[{ id: "titles", label: tr("Films & shows") }, { id: "videos", label: "YouTube" }]} value={kind} onPick={setKind} />}
      {videos ? <Videos on={on} text={text} /> : !q ? (
        recent.length > 0 && (
          <section class="list">
            <header><h2>{tr("Recent searches")}</h2><button type="button" class="text" onClick={() => setRecent(RECENT.clear())}>{tr("Clear")}</button></header>
            {recent.map((r) => <Line key={r} icon="search" title={r} onClick={() => setText(r)} />)}
          </section>
        )
      ) : (
        <>
          {tv?.here && q.length > 1 && <div class="pad"><Button icon="tv" onClick={() => void showOnTv()}>{tr("Show on {tv}", { tv: tv.name })}</Button></div>}
          <div class="grid" onClickCapture={() => remember()}>
            {results.map((r) => <Poster key={`${r.type}:${r.title.id}`} type={r.type} title={r.title} ticked={ticked.has(r.title.id)} />)}
          </div>
          {!results.length && (found.searching ? <Spinner /> : q.length < 2 ? <p class="quiet pad">{tr("Keep typing…")}</p> : <p class="quiet pad">{found.failed ? tr("Search is not answering") : tr("Nothing found for “{q}”", { q })}</p>)}
        </>
      )}
    </>
  );
}
