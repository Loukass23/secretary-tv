// YouTube's home in Secretary: what is being watched, the new videos of the channels followed, Watch later, more like the
// last one, the history, then the shelves of a Google sign-in if there is one. A profile that follows no channel gets some to
// pick from.
import { rowView, tr, useKeys, useLanguage, useOkHold } from "@secretary/tv-kit";
import { ButtonRow, InfoPanel, RowLabel, Scroller, TAB, Tabs } from "@secretary/tv-kit/src/glass/index.ts";
import type { Channel, FeedRow, Video } from "@secretary/youtube";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { homeRows } from "./card-rows.ts";
import { groupLabel } from "./channel-lists.ts";
import { CHANNEL, ChannelCard, useSubject } from "./channel-parts.tsx";
import { SUBJECTS } from "./ideas.ts";
import { clampRows, onSame, type RowFocus, type RowLens, stepRows } from "./nav.ts";
import { factsOf, PAD, PAGE_W, type TabProps, TILE, useLibrary, useSeen, VideoTile } from "./parts.tsx";
import { INFO_Y, ROWS_Y } from "./tabs.tsx";

const LABEL_H = 46;
const GAP = 30;
/** A row's height under its label. */
const HEIGHT = { videos: TILE.all, subjects: TAB.h, ideas: CHANNEL.h, end: 60 } as const;

type Row = { key: string; label: string; n: number } & ({ kind: "videos"; videos: Video[] } | { kind: "subjects" | "end" } | { kind: "ideas"; channels: Channel[] });
/** The rows a profile's own come in; the ideas go under them. */
const OWN = ["going", "new", "later"];

export function YoutubeHome({ active, lib, api, play, menu, channel, channelMenu, search, back, up, app, news, feed }: TabProps & { news: readonly Video[]; feed: readonly FeedRow[] }) {
  const lang = useLanguage();
  const rev = useLibrary(lib, active);
  const seen = useSeen(lib, rev);
  const last = useMemo(() => lib.history()[0]?.video, [rev]);
  const [like, setLike] = useState<{ to: Video; videos: Video[] } | null>(null);
  useEffect(() => {
    if (!active || !last || like?.to.id === last.id) return;
    let live = true;
    void api.related(last.id).then((videos) => live && setLike({ to: last, videos }), () => {});
    return () => {
      live = false;
    };
  }, [active, last?.id]);

  const lastAt = useRef<Record<string, number>>({});
  const [picked, setPicked] = useState<RowFocus | null>(null);
  // Once offered they stay for this visit: a first channel followed must not take the others from under the remote.
  const [offered, setOffered] = useState(false);
  const bare = useMemo(() => !lib.channels().length, [rev]);
  useEffect(() => void (bare && setOffered(true)), [bare]);
  const offer = bare || offered;
  const subject = SUBJECTS[picked?.row === "subjects" ? picked.i : (lastAt.current.subjects ?? 0)].key;
  const ideas = useSubject(api.ideas, active && offer, offer ? subject : null);
  const toWatch = useSubject(api.ideaVideos, active && offer, offer ? subject : null);

  const rows = useMemo(() => {
    const videos = homeRows({ history: lib.history(), news, later: lib.later(), like, feed }).map((r): Row => ({ ...r, kind: "videos", n: r.videos.length }));
    const own = videos.filter((r) => OWN.includes(r.key));
    return [
      ...own,
      ...(offer ? [{ kind: "subjects", key: "subjects", label: tr("What do you like to watch?"), n: SUBJECTS.length } as Row] : []),
      ...(offer && (!ideas || ideas.length) && ideas !== null ? [{ kind: "ideas", key: "ideas", label: tr("Channels to follow"), n: ideas?.length ?? 0, channels: ideas ?? [] } as Row] : []),
      ...(offer && toWatch?.length ? [{ kind: "videos", key: "idea-videos", label: tr("To watch now"), n: Math.min(toWatch.length, 20), videos: toWatch.slice(0, 20) } as Row] : []),
      ...videos.filter((r) => !own.includes(r)),
      { kind: "end", key: "end", label: "", n: 2 } as Row,
    ];
  }, [rev, like, news, feed, lang, offer, ideas, toWatch]);

  const lens: RowLens = { rows, last: lastAt.current };
  const idsOf = (key: string): readonly { id: string }[] => {
    const r = rows.find((x) => x.key === key);
    return r?.kind === "videos" ? r.videos : r?.kind === "ideas" ? r.channels : [];
  };
  const focus = clampRows(picked ? onSame(picked, idsOf(picked.row)) : { row: rows[0].key, i: 0 }, lens);
  const pick = (f: RowFocus) => setPicked({ ...f, id: idsOf(f.row)[f.i]?.id });
  lastAt.current[focus.row] = focus.i;
  const at = rows.findIndex((r) => r.key === focus.row);
  const row = rows[at];
  const video = row.kind === "videos" ? row.videos[focus.i] : undefined;
  const idea = row.kind === "ideas" ? row.channels[focus.i] : undefined;

  useOkHold(active && !!(video ?? idea), () => (video ? play(video) : idea && channel(idea)), () => (video ? menu(video) : idea && channelMenu(idea)));
  useKeys(active, (key, e) => {
    if (key === "ChannelDown" || key === "Search") return search();
    if (key === "Back") return back();
    if (key === "PlayPause" || key === "Play") return video && play(video);
    if (key === "Enter") {
      if (video || idea || e.repeat) return;
      if (row.kind === "end") return focus.i === 0 ? pick({ row: rows[0].key, i: 0 }) : app();
      key = "Down";
    }
    if (key !== "Left" && key !== "Right" && key !== "Up" && key !== "Down") return false;
    const next = stepRows(focus, key, lens);
    if (next === "up") up();
    else pick(next);
  });

  // Each row's place: they are not all as high as one of videos.
  let y = 0;
  const places = rows.map((r) => {
    const here = y;
    y += (r.label ? LABEL_H : 0) + HEIGHT[r.kind] + GAP;
    return here;
  });
  // The subjects stay in view over the channels they bring.
  const from = row.kind === "ideas" ? at - 1 : at;
  const followed = useMemo(() => new Set(lib.channels().map((c) => c.id)), [rev]);
  const said = video
    ? { title: video.title, meta: [video.channel, ...factsOf(video)] }
    : idea
      ? { title: idea.name, meta: [followed.has(idea.id) ? tr("Followed") : "", idea.subscribers ?? "", idea.handle ?? ""] }
      : row.kind === "subjects" && bare
        ? { title: tr("No channels yet"), meta: ideas === null ? tr("YouTube is not answering") : tr("Follow some of these, or choose this profile's channels in the family manager.") }
        : { title: "YouTube" };
  return (
    <>
      <InfoPanel x={PAD} y={INFO_Y} w={PAGE_W} {...said} />
      <Scroller x={0} y={ROWS_Y} w={1920} h={1080 - ROWS_Y} axis="y" offset={places[from]}>
        {rows.map((r, k) => {
          if (k < from - 1 || k > from + 4) return null;
          const on = active && r.key === focus.row;
          const i = r.key === focus.row ? focus.i : Math.min(lastAt.current[r.key] ?? 0, r.n - 1);
          const [w, h, gap] = r.kind === "ideas" ? [CHANNEL.w, CHANNEL.h, CHANNEL.gap] : [TILE.w, TILE.all, TILE.gap];
          const { shift, from: a, to: b } = rowView(i, r.n, w + gap, w, PAGE_W, PAD);
          return (
            <div key={r.key} class="yt-row" style={{ left: `${PAD}px`, top: `${places[k]}px` }}>
              {r.label && <RowLabel x={0} y={0} label={r.label} />}
              {r.kind === "subjects" ? (
                <Tabs x={0} y={LABEL_H} w={PAGE_W} items={SUBJECTS.map((s) => groupLabel(s.key))} picked={i} focusIndex={on ? i : -1} />
              ) : r.kind === "end" ? (
                <ButtonRow items={[{ id: "top", label: tr("Back to top") }, { id: "app", label: tr("Open the YouTube app") }]} focusIndex={on ? i : -1} />
              ) : (
                <Scroller x={0} y={LABEL_H} w={PAGE_W} h={h} axis="x" offset={shift} pad={PAD}>
                  {r.kind === "ideas" && !r.n && [0, 1, 2].map((j) => <div key={j} class="yt-chan" style={{ left: `${j * (w + gap)}px`, top: "0px", width: `${w}px`, height: `${h}px` }} />)}
                  {r.kind === "ideas"
                    ? r.channels.slice(a, b).map((c, j) => (
                        <ChannelCard key={c.id} x={(a + j) * (w + gap)} y={0} name={c.name} face={c.avatar} lines={[c.subscribers ?? "", followed.has(c.id) ? `✓ ${tr("Followed")}` : ""]} focused={on && a + j === i} />
                      ))
                    : r.kind === "videos" && r.videos.slice(a, b).map((v, j) => <VideoTile key={v.id} v={v} x={(a + j) * (w + gap)} y={0} seen={seen.get(v.id)} focused={on && a + j === i} />)}
                </Scroller>
              )}
            </div>
          );
        })}
      </Scroller>
    </>
  );
}
