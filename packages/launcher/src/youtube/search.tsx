// Search on YouTube, on Secretary's own keyboard: the channels that match first, then the videos.
import { tr, trn, useKeys, useLanguage, useOkHold } from "@secretary/tv-kit";
import { InfoPanel, ListCard } from "@secretary/tv-kit/src/glass/index.ts";
import type { Channel, Video } from "@secretary/youtube";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { PANEL, SearchKeyboard, useTyping } from "../keyboard.tsx";
import { liveSearch, type LiveSearchState } from "@secretary/assistant/src/live-search.ts";
import { recentSearches } from "@secretary/catalog-kit/src/lib/recent-searches.ts";
import { clamp, keyAt, type SearchFocus, type SearchLens, START, step, typeKey } from "../search-nav.ts";
import { CAPTION_H, factsOf, Grid, PAD, type TabProps, useLibrary, useSeen, VideoTile } from "./parts.tsx";
import { INFO_Y, ROWS_Y } from "./tabs.tsx";

const COLS = 3;
const GAP = 26;
const GRID_W = PANEL.x - PAD - 60;
const W = Math.floor((GRID_W - (COLS - 1) * GAP) / COLS);
const H = Math.round((W * 9) / 16);
const STRIDE = H + CAPTION_H + GAP;
const RECENT = { y: ROWS_Y, w: 680, h: 80, stride: 94 } as const;
/** A whole row of channels at most: most searches are for a video. */
const CHANNELS = COLS;
const recents = recentSearches("nest.youtube.recent");

type Hit = { channel: Channel; video?: undefined } | { video: Video; channel?: undefined };
const NOTHING: LiveSearchState<Hit> = { query: "", results: [], answered: "", searching: false, failed: false };

export function YoutubeSearch({ active, lib, api, play, menu, channel, channelMenu, back, up, initial = "", voice = 0 }: TabProps & { initial?: string; /** Counts the presses of the microphone key on other parts: each one listens here. */ voice?: number }) {
  useLanguage();
  const seen = useSeen(lib, useLibrary(lib, active));
  const toResults = useRef(() => {});
  // All said: on to what was found, once it is there.
  const [going, setGoing] = useState(false);
  const { text, setText, ime, mic, speak } = useTyping(initial, "Search YouTube", active, () => toResults.current(), { said: () => setGoing(true) });
  useEffect(() => void (voice && speak()), [voice]);
  const [found, setFound] = useState(NOTHING);
  const [focus, setFocus] = useState<SearchFocus>(START);
  const [recent, setRecent] = useState(recents.load);
  const lastKey = useRef({ row: 0, col: 0 });
  const lastResult = useRef(0);
  if (focus.area === "keys") lastKey.current = { row: focus.row, col: focus.col };
  if (focus.area === "results") lastResult.current = focus.i;

  // Two answers of 150 KB for each search: asked less often than Secretary's own.
  const live = useMemo(
    () =>
      liveSearch<Hit>({
        wait: 700,
        find: async (q, signal) => {
          const [channels, videos] = await Promise.all([api.channels(q, signal).catch(() => []), api.videos(q, signal)]);
          return [...channels.slice(0, CHANNELS).map((c) => ({ channel: c })), ...videos.map((v) => ({ video: v }))];
        },
        onChange: setFound,
      }),
    [],
  );
  useEffect(() => () => live.dispose(), []);
  useEffect(() => live.set(text), [text]);

  const q = text.trim();
  const hits = q ? found.results : [];
  const showRecent = !q && recent.length > 0;
  toResults.current = () => hits.length > 0 && setFocus({ area: "results", i: 0 });
  useEffect(() => {
    if (!going || found.searching || found.answered !== q) return;
    setGoing(false);
    toResults.current();
  }, [going, found, q]);
  const lens: SearchLens = { results: hits.length, cols: COLS, recent: showRecent ? recent.length + 1 : 0, buttons: 0, home: 0, lastKey: lastKey.current, lastResult: lastResult.current };
  useEffect(() => setFocus((f) => clamp(f, lens)), [lens.results, lens.recent]);

  const hit = focus.area === "results" ? hits[focus.i] : undefined;
  const video = hit?.video;
  const remember = () => setRecent((l) => recents.add(l, q));
  const toKeys = () => setFocus({ area: "keys", ...lastKey.current });
  const start = () => {
    if (!hit) return;
    remember();
    if (hit.video) play(hit.video);
    else channel(hit.channel);
  };
  useOkHold(active && !!hit, start, () => (hit?.video ? menu(hit.video) : hit?.channel && channelMenu(hit.channel)));
  useKeys(active, (key, e) => {
    setGoing(false);
    if (key === "Back" || key === "ChannelUp") return back();
    if (key === "ChannelDown" || key === "Search") return toKeys();
    if (key === "SearchVoice") return speak();
    if (key === "PlayPause" || key === "Play") return video && start();
    if (key === "Enter") {
      const k = keyAt(focus);
      if (k) return setText((t) => typeKey(t, k));
      if (hit || e.repeat || focus.area !== "recent") return;
      if (focus.i < recent.length) {
        setText(recent[focus.i]);
        return toKeys();
      }
      setRecent(recents.clear());
      return setFocus(START);
    }
    if (key !== "Left" && key !== "Right" && key !== "Up" && key !== "Down") return false;
    const next = step(focus, key, lens);
    if (next.area === "header") up();
    else setFocus(next);
  });

  const said = !q
    ? { title: tr("Search videos and channels"), meta: showRecent ? tr("Recent searches") : undefined }
    : q.length < 2
      ? { title: tr("Keep typing…") }
      : hits.length
        ? { title: tr("Results for “{query}”", { query: found.answered }), meta: found.searching ? tr("Searching…") : trn(hits.length, "{n} result", "{n} results") }
        : found.searching
          ? { title: `“${q}”`, meta: tr("Searching…") }
          : found.failed
            ? { title: tr("YouTube is not answering"), meta: tr("Check the TV's internet connection, then type again") }
            : { title: tr("Nothing found for “{query}”", { query: q }) };
  const at = focus.area === "results" ? focus.i : Math.min(lastResult.current, Math.max(0, hits.length - 1));
  return (
    <>
      {video ? (
        <InfoPanel x={PAD} y={INFO_Y} w={GRID_W} title={video.title} meta={[video.channel, ...factsOf(video)]} />
      ) : hit?.channel ? (
        <InfoPanel x={PAD} y={INFO_Y} w={GRID_W} title={hit.channel.name} meta={[tr("Channel"), hit.channel.handle ?? "", hit.channel.subscribers ?? ""]} />
      ) : (
        <InfoPanel x={PAD} y={INFO_Y} w={GRID_W} {...said} />
      )}
      {showRecent &&
        [...recent, tr("Clear recent searches")].map((term, i) => (
          <ListCard key={`${i}:${term}`} x={PAD} y={RECENT.y + i * RECENT.stride} w={RECENT.w} h={RECENT.h} frost={false} title={term} class={i === recent.length ? "nest-recent-clear" : undefined} focused={active && focus.area === "recent" && focus.i === i} />
        ))}
      {hits.length > 0 && (
        <Grid
          x={PAD}
          y={ROWS_Y}
          w={GRID_W}
          n={hits.length}
          cols={COLS}
          stride={STRIDE}
          at={at}
          tile={(i) => {
            const h = hits[i];
            const box = { x: (i % COLS) * (W + GAP), y: Math.floor(i / COLS) * STRIDE, focused: active && focus.area === "results" && focus.i === i };
            return h.video ? <VideoTile key={h.video.id} v={h.video} w={W} seen={seen.get(h.video.id)} {...box} /> : <ChannelTile key={h.channel.id} c={h.channel} {...box} />;
          }}
        />
      )}
      <SearchKeyboard text={text} ime={ime} mic={mic} hint={tr("Search YouTube")} focus={active ? focus : { area: "header", i: 0 }} />
    </>
  );
}

function ChannelTile({ c, x, y, focused }: { c: Channel; x: number; y: number; focused: boolean }) {
  return (
    <div class={`sg-tile yt-channel${focused ? " is-focus" : ""}`} style={{ left: `${x}px`, top: `${y}px`, width: `${W}px`, height: `${H}px` }}>
      <span class="yt-face">{c.avatar ? <img src={c.avatar} alt="" decoding="async" /> : c.name.slice(0, 1)}</span>
      <b>{c.name}</b>
    </div>
  );
}
