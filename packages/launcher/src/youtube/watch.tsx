// The video, with Secretary's controls over it. OK plays and pauses, Left and Right jump 10 s, Down goes to the buttons and
// on to more videos. The player itself outlives this screen (app.tsx): YouTube's script takes seconds to load.
import { LANG_NAME } from "@secretary/catalog-kit/src/lib/language.ts";
import { offerControls, playerChanged, type PlayerAct } from "@secretary/catalog-kit/src/lib/playerremote.ts";
import { currentLang, rowView, tr, useKeys, useLanguage } from "@secretary/tv-kit";
import { BirdLoader, ButtonRow, Progress, RowLabel, Scroller } from "@secretary/tv-kit/src/glass/index.ts";
import { type Segment, skipFrom, type Video } from "@secretary/youtube";
import { useEffect, useRef, useState } from "preact/hooks";
import { nextOf, resumeAt, SPEEDS, SUBTITLES } from "./library.ts";
import { stepWatch, type WatchFocus } from "./nav.ts";
import { CAPTION_H, clock, factsOf, PAD, PAGE_W, type ScreenProps, TILE, useLibrary, VideoTile } from "./parts.tsx";
import type { YoutubeEvents, YoutubeFailure, YoutubePlayer } from "./player.ts";

const HIDE_MS = 5_000;
/** Longer on the buttons and the videos under them: there is something to read. */
const READ_MS = 15_000;
const SAVE_MS = 15_000;
const JUMP_SEC = 10;
const MORE_W = 360;
const MORE_H = Math.round((MORE_W * 9) / 16);

export interface PlayerHandle {
  /** The player, made when there is none. */
  get(): YoutubePlayer;
  /** The player if there is one. Never `get` while drawing: its place on the page may not be there yet. */
  now(): YoutubePlayer | null;
  /** Who hears of it from now on; null for nobody. */
  listen(e: YoutubeEvents | null): void;
  /** Takes it away; the next `get` makes another. */
  drop(): void;
}

export function WatchScreen({ active, lib, api, play, channel, back, app, flash, video, player }: Omit<ScreenProps, "header"> & { video: Video; player: PlayerHandle; flash(m: string): void }) {
  useLanguage();
  useLibrary(lib, active);
  const [on, setOn] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [started, setStarted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState<YoutubeFailure | null>(null);
  const [tries, setTries] = useState(0);
  const [time, setTime] = useState({ pos: 0, dur: 0 });
  const [shown, setShown] = useState(true);
  const [focus, setFocus] = useState<WatchFocus>({ area: "video", i: 0 });
  const [more, setMore] = useState<Video[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [speed, setSpeed] = useState(() => lib.prefs().speed);
  const [subtitles, setSubtitles] = useState(() => lib.prefs().subtitles);
  /** What was just skipped, over the picture: the page's own message would cover the buttons. */
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 3000);
    return () => clearTimeout(t);
  }, [note]);
  const [skipping] = useState(() => lib.prefs().skip);

  const now = useRef({ pos: 0, dur: 0, saved: 0, jumping: false, skipped: new Set<Segment>(), segments: [] as Segment[], started: false });
  const save = () => {
    const n = now.current;
    if (!n.started) return;
    n.saved = Date.now();
    lib.watched(video, video.live ? 0 : n.pos, video.live ? 0 : n.dur);
  };

  // The video, from where it was left; again after a failure.
  useEffect(() => {
    const p = player.get();
    const n = now.current;
    n.started = false;
    setFailed(null);
    setEnded(false);
    setStarted(false);
    setWaiting(true);
    player.listen({
      onTime(pos, dur) {
        n.pos = pos;
        n.dur = dur;
        const whole = Math.floor(pos);
        setTime((t) => (t.pos === whole && t.dur === dur ? t : { pos: whole, dur }));
        if (!n.jumping && p.isPlaying()) {
          const s = skipFrom(n.segments, pos, n.skipped);
          if (s) {
            n.skipped.add(s);
            p.seekTo(s.end);
            setNote(s.kind === "sponsor" ? tr("Sponsor skipped · SponsorBlock") : tr("Promotion skipped · SponsorBlock"));
          }
        }
        if (n.started && Date.now() - n.saved > SAVE_MS) save();
      },
      onPlaying(playing) {
        setOn(playing);
        if (playing) {
          n.started = true;
          setStarted(true);
          setEnded(false);
        }
        save();
      },
      onBuffering: setWaiting,
      onEnded() {
        n.pos = n.dur;
        setTime({ pos: Math.floor(n.dur), dur: n.dur });
        save();
        // Another one to go on with is under the remote already.
        setEnded(true);
        setFocus({ area: "more", i: 0 });
      },
      onFailed(why) {
        // Its owner allows it on YouTube only: the app can still play it.
        if (why === "forbidden") {
          flash(tr("This video only plays in the YouTube app"));
          app(video.id);
          return back();
        }
        player.drop();
        setFailed(why);
        setFocus({ area: "buttons", i: 0 });
      },
    });
    p.setCaptions(subtitles);
    p.open(video.id, n.pos || Math.max(0, resumeAt(lib.history().find((s) => s.video.id === video.id)) - 3), { rate: speed, lang: currentLang() });
    return () => {
      save();
      player.listen(null);
      p.stop();
    };
  }, [tries]);

  // What follows it is asked for once the video plays: the first seconds are the player's.
  useEffect(() => {
    if (!started && !failed) return;
    let live = true;
    if (!more.length) void api.related(video.id).then((v) => live && setMore(v.slice(0, 20)), () => {});
    return () => {
      live = false;
    };
  }, [started, failed]);
  useEffect(() => {
    if (!skipping || video.live || !(time.dur > 0)) return;
    let live = true;
    void api.segments(video.id, time.dur).then((s) => {
      if (!live) return;
      now.current.segments = s;
      setSegments(s);
    });
    return () => {
      live = false;
    };
  }, [time.dur > 0]);

  // Another app over Secretary: the video waits.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      if (now.current.started) player.now()?.pause();
      save();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  const hide = useRef<ReturnType<typeof setTimeout>>();
  const show = () => {
    setShown(true);
    clearTimeout(hide.current);
    hide.current = setTimeout(
      () => {
        setShown(false);
        setFocus((f) => (f.area === "video" ? f : { area: "video", i: 0 }));
      },
      focus.area === "video" ? HIDE_MS : READ_MS,
    );
  };
  useEffect(() => {
    show();
    return () => clearTimeout(hide.current);
  }, [on, focus.area]);
  const over = shown || !on || ended || !!failed;

  const of = video.channelId ? { id: video.channelId, name: video.channel } : null;
  const canSub = player.now()?.state()?.captions !== undefined;
  const follows = !!of && lib.follows(of.id);
  const buttons: { id: string; label: string; run(): void }[] = failed
    ? [
        { id: "again", label: tr("Try again"), run: () => setTries((n) => n + 1) },
        { id: "app", label: tr("Open in the YouTube app"), run: () => app(video.id) },
      ]
    : [
        {
          id: "start",
          label: tr("From the start"),
          run() {
            const p = player.get();
            now.current.skipped.clear();
            p.seekTo(0);
            p.play();
            setFocus({ area: "video", i: 0 });
          },
        },
        {
          id: "speed",
          label: tr("Speed {n}×", { n: speed.toLocaleString(currentLang()) }),
          run() {
            const next = nextOf(SPEEDS, speed as (typeof SPEEDS)[number]);
            setSpeed(next);
            player.get().setRate(next);
          },
        },
        ...(canSub
          ? [
              {
                id: "subtitles",
                label: tr("Subtitles: {language}", { language: subtitles ? LANG_NAME[subtitles] : tr("Off") }),
                run() {
                  const next = nextOf(SUBTITLES, subtitles);
                  setSubtitles(next);
                  player.get().setCaptions(next);
                },
              },
            ]
          : []),
        { id: "later", label: lib.isLater(video.id) ? tr("Remove from Watch later") : tr("Watch later"), run: () => lib.setLater(video, !lib.isLater(video.id)) },
        ...(of
          ? [
              { id: "follow", label: follows ? tr("Unfollow") : tr("Follow"), run: () => lib.follow(of, !follows) },
              { id: "channel", label: tr("Channel"), run: () => channel(of) },
            ]
          : []),
      ];

  // The phone's controls (catalog-kit lib/playerremote.ts).
  const byPhone = (a: PlayerAct): boolean => {
    if (a.act === "stop") return back(), true;
    const p = failed ? null : player.now();
    if (!p) return false;
    show();
    if (a.act === "toggle") return p.toggle(), true;
    if (a.act !== "seek" || video.live) return false;
    now.current.jumping = true;
    p.seekTo(a.to);
    now.current.jumping = false;
    return true;
  };
  const remote = useRef({ now: () => null as ReturnType<Parameters<typeof offerControls>[0]["now"]>, run: byPhone });
  remote.current = {
    now: () => (failed || ended ? null : { title: video.title, sub: video.channel, art: video.thumb, pos: now.current.pos, dur: video.live ? 0 : now.current.dur, playing: on, waiting: waiting || !started }),
    run: byPhone,
  };
  useEffect(() => offerControls({ now: () => remote.current.now(), run: (a) => remote.current.run(a) }), []);
  useEffect(playerChanged, [on, waiting, started, ended, failed, time.dur]);
  const lastPos = useRef(0);
  useEffect(() => {
    if (Math.abs(time.pos - lastPos.current) > 3) playerChanged();
    lastPos.current = time.pos;
  }, [time.pos]);

  // Each key starts the wait again, and so does a move to another part (the effect above).
  useKeys(active, (key, e) => {
    show();
    const p = failed ? null : player.now();
    if (key === "Back") {
      if (focus.area === "video" || ended || failed) return back();
      return setFocus({ area: "video", i: 0 });
    }
    if (key === "Stop") return back();
    if (key === "PlayPause" || key === "Play" || key === "Pause") return key === "Play" ? p?.play() : key === "Pause" ? p?.pause() : p?.toggle();
    const jump = key === "Rewind" || (key === "Left" && focus.area === "video") ? -JUMP_SEC : key === "FastForward" || (key === "Right" && focus.area === "video") ? JUMP_SEC : 0;
    if (jump) {
      if (!p || video.live) return;
      // The place asked for is told at once, on the way through: nothing is skipped until the video is there.
      now.current.jumping = true;
      p.seekBy(jump);
      now.current.jumping = false;
      return;
    }
    if (key === "Enter") {
      if (e.repeat) return;
      if (focus.area === "video") return p?.toggle();
      if (focus.area === "buttons") return buttons[focus.i]?.run();
      return more[focus.i] && play(more[focus.i]);
    }
    if (key !== "Left" && key !== "Right" && key !== "Up" && key !== "Down") return false;
    const next = stepWatch(focus, key, buttons.length, more.length);
    // With no video running there is nothing over the buttons to go to.
    setFocus((ended || failed) && next.area === "video" ? { area: "buttons", i: Math.max(0, focus.i) } : next);
  });

  const withMore = more.length > 0 && (ended || focus.area === "more");
  const moreView = rowView(focus.area === "more" ? focus.i : 0, more.length, MORE_W + TILE.gap, MORE_W, PAGE_W, PAD);
  const pct = (sec: number) => (time.dur > 0 ? Math.min(100, (sec / time.dur) * 100) : 0);
  return (
    <>
      {(waiting || !started) && !failed && !ended && <BirdLoader />}
      {note && <span class="yt-note">{note}</span>}
      <i class={`yt-shade${ended || failed ? " is-on" : ""}`} />
      <div class={`yt-osd${over ? "" : " is-off"}${withMore ? " is-up" : ""}`}>
        <b class="yt-title">{failed ? (failed === "gone" ? tr("This video is no longer there") : failed === "offline" ? tr("YouTube is not answering") : tr("This video does not play here")) : video.title}</b>
        <small class="yt-by">{[failed ? video.title : video.channel, ...(failed ? [] : factsOf(video).slice(0, 2))].filter(Boolean).join(" · ")}</small>
        {!failed && !video.live && (
          <div class="yt-time">
            <span>{clock(time.pos)}</span>
            <Progress at={pct(time.pos) / 100}>
              {segments.map((s) => (
                <i key={s.start} class="yt-spot" style={{ left: `${pct(s.start)}%`, width: `${Math.max(0.3, pct(s.end) - pct(s.start))}%` }} />
              ))}
            </Progress>
            <span>{clock(time.dur)}</span>
          </div>
        )}
        <ButtonRow items={buttons} focusIndex={focus.area === "buttons" ? focus.i : -1} />
      </div>
      {withMore && (
        <div class="yt-more">
          <RowLabel x={PAD} y={20} label={ended ? tr("Watch next") : tr("More videos")} />
          <Scroller x={PAD} y={74} w={PAGE_W} h={MORE_H + CAPTION_H} axis="x" offset={moreView.shift} pad={PAD}>
            {more.slice(moreView.from, moreView.to).map((v, k) => (
              <VideoTile key={v.id} v={v} x={(moreView.from + k) * (MORE_W + TILE.gap)} y={0} w={MORE_W} focused={focus.area === "more" && focus.i === moreView.from + k} />
            ))}
          </Scroller>
        </div>
      )}
    </>
  );
}
