// YouTube, under Search: what the TV has of it, and what a search there finds. YouTube refuses web pages, so the TV asks
// it and plays it; this phone shows it (docs/phone.md).
import { liveSearch, type LiveSearchState } from "@secretary/assistant/src/live-search.ts";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { VideoInfo, VideoRow } from "../../relay/protocol.ts";
import { whyNot } from "../actions.tsx";
import { ask, current, picked, type Tv, tvs } from "../remote.ts";
import { createStore, useStore } from "../store.ts";
import { Empty, Line, Picture, say, Sheet, Spinner } from "../ui.tsx";
import { clock } from "./tv.tsx";

/** YouTube has ten seconds on the TV, and the answer has to come back. */
const LONG_MS = 13_000;
const FRESH_MS = 60_000;
const thumb = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
const facts = (v: VideoInfo) => [v.by, v.when].filter(Boolean).join(" · ");
/** The TV words its rows in its own language: those it always has are worded here. */
const labelOf = (r: VideoRow): string => (r.key === "going" ? tr("Continue watching") : r.key === "new" ? tr("New from your channels") : r.key === "later" ? tr("Watch later") : r.label);

const kept = createStore<{ of: string; at: number; rows: VideoRow[] } | null>(null);
/** The video whose sheet is open. */
export const video = createStore<VideoInfo | null>(null);
const ofTv = (tv: Tv) => `${tv.id} ${tv.state?.who?.mark ?? ""}`;

async function read(tv: Tv): Promise<string | null> {
  const r = await ask(tv.id, { do: "videos" });
  if (r.ok) kept.set({ of: ofTv(tv), at: Date.now(), rows: r.rows ?? [] });
  return r.ok ? null : (r.why ?? "failed");
}

/** The TV that has YouTube for this phone now, or why there is none. */
function useTv(): { tv: Tv | null; why: "none" | "off" | "child" | "old" | null } {
  useStore(tvs);
  useStore(picked);
  const tv = current();
  if (!tv) return { tv, why: "none" };
  if (!tv.here || !tv.state) return { tv, why: "off" };
  return { tv, why: tv.state.can.includes("youtube") ? null : tv.state.who?.kids ? "child" : "old" };
}

const Time = ({ v }: { v: VideoInfo }) => (v.live ? <em class="time is-live">{tr("Live")}</em> : v.sec ? <em class="time">{clock(v.sec)}</em> : null);

function Tile({ v }: { v: VideoInfo }) {
  return (
    <button type="button" class="going is-video" onClick={() => video.set(v)}>
      <span class="going-art">
        <Picture src={thumb(v.id)} name={v.title} />
        <Time v={v} />
        {v.part && <i class="bar"><b style={{ width: `${v.part * 100}%` }} /></i>}
      </span>
      <b>{v.title}</b>
      <small>{facts(v)}</small>
    </button>
  );
}

const Found = ({ v }: { v: VideoInfo }) => (
  <button type="button" class="ep is-video" onClick={() => video.set(v)}>
    <span class="ep-art"><Picture src={thumb(v.id)} name="" /><Time v={v} /></span>
    <span class="ep-text"><b>{v.title}</b><small>{facts(v)}</small></span>
  </button>
);

export function Videos({ on, text }: { on: boolean; text: string }) {
  const { tv, why } = useTv();
  const have = useStore(kept);
  const [failed, setFailed] = useState<string | null>(null);
  const [found, setFound] = useState<LiveSearchState<VideoInfo>>({ query: "", results: [], answered: "", searching: false, failed: false });
  const live = useMemo(
    () =>
      liveSearch<VideoInfo>({
        wait: 600,
        async find(q) {
          const now = current();
          const r = now ? await ask(now.id, { do: "videos", text: q }, LONG_MS) : null;
          if (!r?.ok) throw new Error(r?.why ?? "away");
          return r.rows?.flatMap((x) => x.videos) ?? [];
        },
        onChange: setFound,
      }),
    [],
  );
  useEffect(() => () => live.dispose(), []);
  useEffect(() => live.set(why ? "" : text), [text, why]);
  const of = tv && !why ? ofTv(tv) : null;
  const rows = have && have.of === of ? have.rows : null;
  useEffect(() => {
    if (!on || !tv || !of || (rows && Date.now() - have!.at < FRESH_MS)) return;
    let live = true;
    void read(tv).then((w) => live && setFailed(w));
    return () => {
      live = false;
    };
  }, [on, of]);

  if (why === "none") return <Empty title={tr("YouTube comes from the TV")}><p>{tr("Connect a TV first, on the TV tab.")}</p></Empty>;
  if (why === "off") return <Empty title={tr("YouTube comes from the TV")}><p>{tr("Open Secretary on {tv}: this page follows by itself.", { tv: tv!.name })}</p></Empty>;
  if (why === "child") return <Empty title={tr("Not on a child's profile")}><p>{tr("Someone else has to be watching on {tv}.", { tv: tv!.name })}</p></Empty>;
  if (why === "old") return <Empty title={tr("Secretary on the TV has to be updated first")}><p>{tr("On {tv}: Settings, then Updates.", { tv: tv!.name })}</p></Empty>;
  const q = text.trim();
  if (q) {
    return (
      <div class="found">
        {found.results.map((v) => <Found key={v.id} v={v} />)}
        {!found.results.length && (found.searching ? <Spinner /> : q.length < 2 ? <p class="quiet">{tr("Keep typing…")}</p> : <p class="quiet">{found.failed ? tr("YouTube is not answering") : tr("Nothing found for “{q}”", { q })}</p>)}
      </div>
    );
  }
  if (!rows) return failed ? <Empty title={whyNot(failed)} /> : <Spinner />;
  return (
    <>
      <p class="quiet pad">{tr("From {tv}, where {name} is watching.", { tv: tv!.name, name: tv!.state?.who?.name ?? "" })}</p>
      {rows.map((r) => (
        <section key={r.key} class="row">
          <header><h2>{labelOf(r)}</h2></header>
          <div class="strip">{r.videos.map((v) => <Tile key={v.id} v={v} />)}</div>
        </section>
      ))}
      {!rows.length && <Empty title={tr("Nothing here yet.")}><p>{tr("Search for a video above.")}</p></Empty>}
    </>
  );
}

/** What can be done with a video: over every page, as a title's is. */
export function VideoActions() {
  const v = useStore(video);
  const { tv, why } = useTv();
  if (!v) return null;
  const close = () => video.set(null);
  const run = async (act: "play" | "later" | "notLater") => {
    close();
    if (!tv) return;
    const r = await ask(tv.id, { do: "video", id: v.id, act }, LONG_MS);
    say(!r.ok ? whyNot(r.why) : act === "play" ? tr("Starting on {tv}", { tv: tv.name }) : act === "later" ? tr("Kept in Watch later") : tr("Removed from Watch later"));
    if (r.ok && act !== "play") void read(tv);
  };
  return (
    <Sheet title={v.title} sub={facts(v)} art={thumb(v.id)} wide onClose={close}>
      <Line icon="play" title={v.part ? tr("Resume on {tv}", { tv: tv?.name ?? "TV" }) : tr("Play on {tv}", { tv: tv?.name ?? "TV" })} sub={why ? (why === "child" || why === "old" ? whyNot(why) : tr("Secretary is not open there")) : undefined} disabled={!!why} onClick={() => void run("play")} />
      <Line icon={v.later ? "check" : "clock"} title={v.later ? tr("Remove from Watch later") : tr("Watch later")} disabled={!!why} onClick={() => void run(v.later ? "notLater" : "later")} />
    </Sheet>
  );
}

/** The video of a link, as the TV knows it. Throws the reason when there is none. */
export async function videoOfLink(id: string): Promise<VideoInfo> {
  const tv = current();
  if (!tv?.here) throw new Error("away");
  if (!tv.state?.can.includes("youtube")) throw new Error(tv.state?.who?.kids ? "child" : "old");
  const r = await ask(tv.id, { do: "videos", text: `https://youtu.be/${id}` }, LONG_MS);
  const v = r.rows?.[0]?.videos[0];
  if (!r.ok || !v) throw new Error(r.ok ? "gone" : (r.why ?? "failed"));
  return v;
}
