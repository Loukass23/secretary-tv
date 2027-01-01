import { isAndroid, mark, measure, tr, useKeys, useLanguage } from "@secretary/tv-kit";
import { ButtonRow, Glass, GlassRoot, Progress } from "@secretary/tv-kit/src/glass/index.ts";
import { LoadingScreen } from "./Loading.tsx";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { SkipSource, tryInOrder } from "../lib/autopick.ts";
import { backgroundUrl } from "../lib/cinemeta.ts";
import { episodeCode, episodeLabel, episodeName } from "../lib/episodes.ts";
import { addons, loadDebrid, playable } from "../lib/plugins.ts";
import { reportPlayback, saveProgress } from "../lib/resume.ts";
import { endsAtLabel, logoUrl, pauseFacts } from "../lib/pausepanel.ts";
import { setNowPlaying } from "./ControlCentre.tsx";
import { offerControls, playerChanged, type PlayerAct } from "../lib/playerremote.ts";
import { creditsStart, pillAt, type Segment, segmentKey } from "../lib/skip.ts";
import { atEnd, cardAt, type Countdown, countdownSec, durationWatch, prefetchAt, STABLE_MS, stepCard } from "../lib/upnext.ts";
import { waiting } from "../lib/waits.ts";
import { checkFailure, failureLabel, failureReason, worthProbing } from "../lib/failures.ts";
import { checkSource, createVerifier, safeToCheck } from "../lib/verify.ts";
import { sizeLabel } from "../lib/say.ts";
import { loadFor, tooHeavy } from "../lib/speed.ts";
import { parseStreamInfo, type Stream } from "../lib/streams.ts";
import type { CatalogType, Title, Video } from "../lib/types.ts";
import { createHtml5Player } from "../player/html5.ts";
import { consumePreload, deadLinks, makePlayer, skipFinder, sourcePrefs } from "../player/session.ts";
import type { PlayerEvents, TvPlayer } from "../player/types.ts";
import type { Phase } from "@secretary/party/src/protocol.ts";
import { type PartySession, ROOM_SOURCE } from "../lib/party.ts";
import { createFollower, type PartyPlayer } from "../lib/partyplay.ts";
import { PartyOverlay, partyLine, usePartyView } from "./PartyOverlay.tsx";
import { PlayerMenu } from "./PlayerMenu.tsx";
import { PAUSE_LIST_BOTTOM, PauseMenu, PauseSmoke } from "./PauseMenu.tsx";
import { BAR, buttonLeft, PlayerBar } from "./PlayerBar.tsx";
import { PlayerSources } from "./PlayerSources.tsx";
import { switchedStreams } from "../lib/playersources.ts";
import type { SheetOrder } from "./sheet.ts";
import { pauseMenuShown } from "../lib/pausemenu.ts";
import { BAR_MS, type BarAction, barActions, type BarFocus, BUTTONS_MS, ON_TIMELINE, seekStep, stepBar } from "../lib/playerbar.ts";
import { type MenuPage, type MenuRow, type PlayerRoom } from "../lib/playermenu.ts";
import { nightLines, pressMode, pressNight } from "../lib/nightswitch.ts";
import { pressSound, soundLines } from "../lib/soundswitch.ts";
import { setTvPicture, tvPictures } from "../lib/tvpicture.ts";
import { loadSettings } from "../lib/settings.ts";
import { kidsMode } from "../lib/profilemode.ts";
import type { Subtitle } from "../lib/addons.ts";
import { chosenSubLang, type Cue, cueAt, DELAY_STEP, delayLabel, groupSubtitles, loadCues, MAX_DELAY, rememberSubLang, SUB_SIZES } from "../lib/subtitles.ts";
import { ASPECT_LABEL, ASPECTS, chosenAudio, preferredAudio, rememberAudio, soundWish, trackLabel } from "../player/tracks.ts";
import { HeroLayers, lastArt, useBase, useHeroArt } from "./art.tsx";
import "./player.css";

const MAX_SOURCES = 4;
const SAVE_EVERY_MS = 15_000;
/** "Ends at" moves on while the film is paused. */
const ENDS_AT_MS = 10_000;
/** Watching together: rapid Left/Right presses become one seek command, sent once they settle. */
const PARTY_SEEK_SETTLE_MS = 400;
/** Until this TV has measured its own. */
const DEFAULT_START_MS = 800;
const DEFAULT_REOPEN_MS = 3000;

interface Props {
  type: CatalogType;
  title: Title;
  episode: Video | undefined;
  /** The episode after this one, when there is one: finishing moves on to it. */
  next: Video | null;
  streams: Stream[];
  startSec: number;
  /** The viewer picked the first source in the sheet (it is already remembered). */
  manualPick?: boolean;
  /** Settings › Playback "Remember my source". */
  remember?: boolean;
  /** Settings › Playback "Up next countdown" (lib/upnext.ts). */
  countdown?: Countdown;
  /** Settings › Playback "Skip intros and recaps by themselves" (lib/skip.ts). */
  autoSkip?: boolean;
  /** Settings › Playback "Pause panel" (ui/PauseMenu.tsx); off, a pause shows the bar alone. */
  pausePanel?: boolean;
  onExit(): void;
  /** The microphone key: Secretary's assistant opens over the film, which waits. Absent, the key does nothing here. */
  onVoice?(): void;
  /** The assistant is over the film and has the remote. */
  talking?: boolean;
  /** Called when playback pauses (false) or resumes (true) after it has started: the room's lights follow it. */
  onPlayState?(playing: boolean): void;
  /**
   * Called when the episode ends and `next` exists, with the source that played, so the next episode starts with the
   * same kind of release; resolves once its player view has been set up.
   */
  onNext(next: Video, playing: Stream | undefined): Promise<void>;
  /**
   * Called once, about 90 s before the Up next card (lib/upnext.ts prefetchAt), so the next episode's sources are found,
   * and fresh, when it shows; with the source that is playing, so the same release can be warmed.
   */
  onPrefetchNext(next: Video, playing: Stream | undefined): void;
  /**
   * Watching together (lib/party.ts): `streams` is the room's release only, from each debrid service here. The room
   * decides when it plays, pauses and seeks (lib/partyplay.ts), and the keys send commands. Skipping, the Up next card and the pause panel are off;
   * the end of an episode sends `next` from whoever may command.
   */
  party?: PartySession;
  /** Settings › Playback audio languages, Automatic already read as the TV's, most wanted first: the first a file has plays. */
  audioLangs?: string[];
  /** Settings › Playback subtitle languages: listed first in the subtitle menu. */
  subLangs?: string[];
  /** The room's lights and scenes, offered under More when Nest gave this app a grant. */
  room?: PlayerRoom;
  /** This title's or episode's sources, for the bar's Sources; without it (and onSwitchSource) there is none. */
  findSources?(): Promise<Stream[]>;
  /**
   * A source picked in the player's sheet: this player has saved its place and stopped; the app opens a new one on
   * `streams` (the pick first) at `startSec`.
   */
  onSwitchSource?(streams: Stream[], startSec: number): void;
  /** Settings › Playback "Sources sheet order" (ui/sheet.ts). */
  sheetOrder?: SheetOrder;
  /** Settings › General clock format, for the pause screen's "Ends at". */
  clockFormat?: "24h" | "12h";
}

/** The subtitles' state, and the first as the phone is told it. */
const [OFF, ON, PLAIN_OFF] = ["Off [subtitles]", "On [subtitles]", "Off"];

export function PlayerView({
  type,
  title,
  episode,
  next,
  streams,
  startSec,
  manualPick = false,
  remember = true,
  countdown = "5",
  autoSkip = false,
  pausePanel = true,
  onExit,
  onVoice,
  talking = false,
  onPlayState,
  onNext,
  onPrefetchNext,
  party,
  audioLangs = [],
  subLangs: settingsSubLangs,
  room,
  findSources,
  onSwitchSource,
  sheetOrder,
  clockFormat = "24h",
}: Props) {
  if (party) {
    autoSkip = false;
    pausePanel = false;
  }
  const lang = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<TvPlayer | null>(null);
  const cancelled = useRef(false);
  /** The source that is playing, for Next. */
  const playingSource = useRef<Stream | undefined>(undefined);
  // The Up next card (lib/upnext.ts): the duration must hold still first. Cancel (or Back) hides the card for this
  // episode and nothing plays by itself at its end; the card's focused button is Play now or Cancel.
  const durStable = useRef(durationWatch());
  const [cardHidden, setCardHidden] = useState(false);
  const nextCancelled = useRef(false);
  const [cardFocus, setCardFocus] = useState(0);
  /** Moving on to the next episode, by the card or by the end of this one: only once. */
  const movingOn = useRef(false);
  const goNextRef = useRef<() => void>(() => {});
  // Intro, recap and credits (lib/skip.ts), asked for once the duration holds still; a segment skipped once is not
  // skipped again after seeking back into it.
  const [segments, setSegments] = useState<Segment[]>([]);
  const askedSkip = useRef(false);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [, setPauseTick] = useState(0);
  const [logoReady, setLogoReady] = useState(false);
  const [status, setStatus] = useState(() => tr("Spreading wings…"));
  const [activeIdx, setActiveIdx] = useState(0);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState({ pos: 0, dur: 0 });
  const [playing, setPlaying] = useState(true);
  // The first value is the start, which the app has already handled; only a change after it is a pause or a resume.
  const playStateSeen = useRef(false);
  useEffect(() => {
    if (playStateSeen.current) onPlayState?.(playing);
    playStateSeen.current = true;
  }, [playing]);
  const [buffering, setBuffering] = useState(false);
  // The bar (ui/PlayerBar.tsx, lib/playerbar.ts): whether it shows over a film that plays, and where the remote is on it.
  const [controls, setControls] = useState(false);
  const controlsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [focus, setFocus] = useState<BarFocus>(ON_TIMELINE);
  /** Repeats of a held Left or Right: it goes further the longer it is held. */
  const held = useRef(0);
  const lastSecond = useRef(-1);
  // Watching together: the player as the room's follower sees it (lib/partyplay.ts).
  const partyView = usePartyView(party ?? null);
  /** In a live party; once it closes (ended, expired, left) this player plays on alone with the usual keys. */
  const together = Boolean(party && partyView && partyView.status !== "closed");
  const togetherNow = useRef(false);
  togetherNow.current = together;
  const [panelOpen, setPanelOpen] = useState(false);
  // The list over a button (ui/PlayerMenu.tsx); its rows are rebuilt from the player on every render.
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuStart, setMenuStart] = useState("subs");
  /** A Samsung TV's own picture modes, read as Picture opens: each reading holds the page for some 30 ms. */
  const [styles, setStyles] = useState<ReturnType<typeof tvPictures>>(null);
  const openMenu = (page: string) => {
    if (!isAndroid() && page === "picture") setStyles(kidsMode() ? null : tvPictures());
    setMenuStart(page);
    setMenuOpen(true);
  };
  /** Where the list stands: its button's left edge. */
  const [menuX, setMenuX] = useState(0);
  // The sources sheet (ui/PlayerSources.tsx), from the bar: the list, null while it is looked up.
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [sourceList, setSourceList] = useState<Stream[] | null | "error">(null);
  const [, setMenuTick] = useState(0);
  // Subtitles from addons, drawn by the page (lib/subtitles.ts): the list, the one showing, its cues, size and delay.
  const [subList, setSubList] = useState<Subtitle[] | null>(null);
  const [subPick, setSubPick] = useState<{ lang: string; key: string; n: number } | null>(null);
  const [subState, setSubState] = useState<"" | "loading" | "failed">("");
  const [cap, setCap] = useState("");
  const [subSize, setSubSize] = useState(1);
  const [subDelay, setSubDelay] = useState(0);
  const cues = useRef<Cue[]>([]);
  const delayNow = useRef(0);
  delayNow.current = subDelay;
  const loaded = useRef(false);
  const firstStart = useRef<(() => void) | null>(null);
  const starting = useRef(false);
  const bufferingNow = useRef(false);
  const ended = useRef(false);
  const failedNow = useRef(false);
  const startMs = useRef(DEFAULT_START_MS);
  const reopenMs = useRef(DEFAULT_REOPEN_MS);
  const seekAt = useRef<number | null>(null);
  const seekWanted = useRef<number | null>(null);
  const seekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const target = useRef<() => number>(() => 0);
  const base = useBase(type);
  // The starting screen shows the art of the page before it at once; it is only on screen until the first frame.
  const hero = useHeroArt(title.id, lastArt.get(title.id) ?? backgroundUrl(title), !started, true);
  const heading = episode ? `${title.name} · ${episodeLabel(episode)} ${episodeName(episode.name)}` : title.name;
  const activeStreamInfo = useMemo(
    () => (streams[activeIdx] ? parseStreamInfo(streams[activeIdx]) : null),
    [streams, activeIdx],
  );
  const badges = streams[activeIdx]?.name === ROOM_SOURCE ? [] : (activeStreamInfo?.badges ?? []);

  /** The bar goes, and the remote with it back to the timeline. */
  const hideBar = () => {
    if (controlsTimer.current) clearTimeout(controlsTimer.current);
    setControls(false);
    setFocus(ON_TIMELINE);
  };
  /** The bar shows, for as long as there is to read on it from now. */
  const showBar = (on: BarFocus = focus) => {
    setControls(true);
    setFocus(on);
    if (controlsTimer.current) clearTimeout(controlsTimer.current);
    controlsTimer.current = setTimeout(hideBar, on.area === "buttons" ? BUTTONS_MS : BAR_MS);
  };
  // A list or the sources over the bar hold it there; it starts its wait again once they close.
  useEffect(() => {
    if (menuOpen || sourcesOpen) {
      if (controlsTimer.current) clearTimeout(controlsTimer.current);
    } else if (controls) showBar();
  }, [menuOpen, sourcesOpen]);

  // Where playback last was, for the watch trackers (MDBList) when the player closes.
  const lastPlayed = useRef<{ pos: number; dur: number } | null>(null);
  /** `leaving`: the player closes. In the last tenth, or once the credits run, that is having watched it. */
  const persist = (leaving = false) => {
    const p = player.current;
    if (!p || !started) return;
    const pos = p.position();
    const dur = p.duration();
    const over = saveProgress(type, title, episode, pos, dur, next, { leaving, creditsSec: creditsStart(segments) });
    lastPlayed.current = { pos, dur };
    // Over, the trackers have heard it: playing on through the credits does not start it again.
    if (!over) reportPlayback(type, title, episode, pos, dur, p.isPlaying() ? "playing" : "paused");
  };
  // Closed from outside (the Home button) the place is kept too, not only on Back; 0 is a source that never played.
  const place = useRef(persist);
  place.current = persist;
  useEffect(
    () => () => {
      if (player.current && player.current.position() > 0) place.current(true);
      const l = lastPlayed.current;
      if (l) reportPlayback(type, title, episode, l.pos, l.dur, "stopped");
    },
    [],
  );

  useEffect(() => {
    cancelled.current = false;
    const root = document.documentElement;
    root.classList.add("avplay");

    const events: PlayerEvents = {
      onTime(pos, dur) {
        const sec = Math.floor(pos);
        if (sec === lastSecond.current) return;
        lastSecond.current = sec;
        setTime({ pos, dur });
      },
      onEnded() {
        ended.current = true;
        // Together, the end only moves the room on when this TV may command; the others wait for its `next`.
        if (party && togetherNow.current) return void (next && party.canControl() && goNextRef.current());
        if (atEnd({ hasNext: Boolean(next), cancelled: nextCancelled.current, countdown }) === "exit") {
          const dur = player.current?.duration() ?? 0;
          saveProgress(type, title, episode, dur, dur, next);
          return onExit();
        }
        goNextRef.current();
      },
      onBuffering(on) {
        bufferingNow.current = on;
        if (!on && seekAt.current != null) {
          reopenMs.current = performance.now() - seekAt.current;
          seekAt.current = null;
        }
        setBuffering(on);
      },
      onPlaying(on) {
        setPlaying(on);
      },
      onError(message) {
        failedNow.current = true;
        console.warn("[player] error during playback", message);
        setStatus(tr("Playback error"));
        setFailed(true);
      },
    };

    // Sources are checked before AVPlay gets them (lib/verify.ts): a bad one is skipped in a second, not 15.
    const verifier = createVerifier(streams, {
      check: (url) => checkSource(url, playable),
      safe: safeToCheck(Boolean(loadDebrid().torboxAhead)),
    });
    // In a party, why its one release does not play: the account's, until this TV's player has had the file.
    let whyNot = tr("This release is not available on your account.");
    const run = async () => {
      const winner = await tryInOrder(
        streams,
        async (s, i) => {
          // The first source is the viewer's pick, or autoplay's, which already avoids recent failures: it always
          // plays. After it, a source that failed in the last six hours (lib/deadlinks.ts) is passed over.
          const failedBefore = i > 0 ? deadLinks.get(s) : null;
          if (failedBefore) throw new SkipSource(`failed recently: ${failedBefore.reason}`);
          // A provider's message is only played when the viewer picked it.
          if (i > 0 && s.notice) throw new SkipSource("a provider notice");
          setActiveIdx(i);
          player.current?.stop(true);
          player.current = null;
          let p: TvPlayer | null = null;
          try {
            const pre = i === 0 ? consumePreload(s.url, startSec) : null;
            if (pre) {
              Object.assign(pre.events, events);
              p = pre.player;
              await pre.ready;
            } else {
              const checked = await verifier.get(i);
              if (checked.verdict !== "ok") throw new SkipSource(checkFailure(checked));
              p = makePlayer(events);
              if (!p) throw new Error("no TV player here");
              await p.load(checked.url, startSec, soundWish(title.id, audioLangs));
            }
            // Back while it loaded: it must not start playing behind the page.
            if (cancelled.current) throw new Error("cancelled");
            player.current = p;
            if (party) {
              // The room starts it (lib/partyplay.ts): prepared at the room's position, then play() at t0.
              const loadedP = p;
              await new Promise<void>((resolve, reject) => {
                firstStart.current = () => {
                  const t = performance.now();
                  starting.current = true;
                  loadedP.start().then(() => {
                    startMs.current = performance.now() - t;
                    starting.current = false;
                    resolve();
                  }, reject);
                };
                loaded.current = true;
              });
            } else await p.start();
          } catch (err) {
            // A source that failed releases the one AVPlay, or the next source cannot open it.
            if (p !== player.current) p?.stop(!cancelled.current);
            const raw = err instanceof Error ? err.message : String(err);
            if (p) whyNot = tr("This release does not play here: {why}", { why: failureLabel(failureReason(raw)) });
            if (!cancelled.current) {
              deadLinks.mark(s, failureReason(raw));
              // "The connection failed" does not say whose fault it was: one check of the link, in the background,
              // may (a refusal, an error page), and its reason then replaces the vague one.
              if (worthProbing(raw)) {
                void checkSource(s.url, playable).then((c) => {
                  if (c.verdict !== "ok") deadLinks.mark(s, failureReason(checkFailure(c)));
                });
              }
            }
            throw err;
          }
        },
        {
          max: MAX_SOURCES,
          cancelled: () => cancelled.current,
          onTry: (i, total) =>
            setStatus(i === 0 ? tr("Spreading wings…") : tr("Serpent stomped — striking source {n} of {all}…", { n: i + 1, all: total })),
        },
      );
      if (cancelled.current) return;
      if (winner != null) {
        deadLinks.clear(streams[winner]);
        playingSource.current = streams[winner];
        // An automatic pick that keeps playing for a few seconds becomes the series' source (lib/sourcepref.ts).
        // A party's release is the room's choice, not this viewer's.
        if (remember && !manualPick && !party && type !== "movie") {
          const playing = streams[winner];
          setTimeout(() => {
            if (!cancelled.current && player.current?.isPlaying()) sourcePrefs.remember("auto", title.id, playing);
          }, 3000);
        }
      }
      if (winner == null && party) {
        // Together, everyone plays the same file: no other release, no built-in player.
        failedNow.current = true;
        setStatus(whyNot);
        setFailed(true);
        return;
      }
      if (winner == null) {
        // Last resort: the TV's own <video>, which decodes some files AVPlay refuses.
        try {
          root.classList.remove("avplay");
          setStatus(tr("Trying the built-in player…"));
          const p = createHtml5Player(host.current!, events);
          player.current = p;
          await p.load(await playable(streams[0].url), startSec, soundWish(title.id, audioLangs));
          await p.start();
        } catch (err) {
          console.warn("[player] html5 fallback failed", err);
          if (!cancelled.current) {
            setStatus(tr("All sources refused to cooperate."));
            setFailed(true);
          }
          return;
        }
      }
      // Debug handle for the CDP scripts (isPlaying, position, seekBy).
      const dbg = globalThis as unknown as { __sectv?: Record<string, unknown> };
      dbg.__sectv ??= {};
      dbg.__sectv.player = player.current;
      mark("frame");
      if (!party) measure("ok-to-frame", "ok", "frame");
      setStarted(true);
      setPlaying(true);
    };
    void run();

    return () => {
      cancelled.current = true;
      if (controlsTimer.current) clearTimeout(controlsTimer.current);
      player.current?.stop();
      player.current = null;
      root.classList.remove("avplay");
    };
  }, []);

  useEffect(() => {
    if (!started) return;
    // The latest render's: the credits are only known some time after the start.
    const t = setInterval(() => place.current(), SAVE_EVERY_MS);
    return () => clearInterval(t);
  }, [started]);

  // The card's time, from the duration once it holds still, at the credits when a source placed them; films get none.
  const stableMs = durStable.current(time.dur);
  const cardSec = next
    ? cardAt({ durSec: time.dur, stableMs, isMovie: type === "movie", creditsSec: creditsStart(segments) })
    : null;

  useEffect(() => {
    if (askedSkip.current || !started || !episode || type === "movie" || stableMs < STABLE_MS || !(time.dur > 0)) return;
    askedSkip.current = true;
    void skipFinder
      .find({ id: episode.id, season: episode.season, episode: episode.episode, durSec: time.dur })
      .then((found) => {
        if (cancelled.current) return;
        console.info(`[skip] ${found.map((s) => `${s.type} ${Math.round(s.start)}-${Math.round(s.end)} (${s.source})`).join(", ") || "nothing known"}`);
        setSegments(found);
      });
  }, [started, stableMs >= STABLE_MS]);

  useEffect(() => {
    if (!started || playing || !pausePanel) return;
    const t = setInterval(() => setPauseTick((n) => n + 1), ENDS_AT_MS);
    return () => clearInterval(t);
  }, [started, playing, pausePanel]);
  // The pause menu (ui/PauseMenu.tsx) shows as soon as playback pauses, with the Pause panel on: the bar without its box.
  const pauseShown = pauseMenuShown({ enabled: pausePanel, started, playing, together });
  const actions: BarAction[] = barActions({
    next: Boolean(next),
    // A child's profile only follows night mode, and has the fit alone.
    picture: Boolean(player.current?.setAspect) || !kidsMode(),
    sources: Boolean(findSources && onSwitchSource),
    room: Boolean(room && (room.lights || room.scenes)),
    together,
  });
  // A pause and a resume, by whoever made them, start on the timeline: OK plays, and Left and Right move through the film.
  // In a party the room makes them, and the remote stays where it is.
  useEffect(() => {
    if (!together && !menuOpen) setFocus(ON_TIMELINE);
  }, [playing]);
  /** OK on the timeline, or the bar's first button. */
  const togglePlay = () => {
    const p = player.current;
    if (!p) return;
    p.toggle();
    setPlaying(p.isPlaying());
    if (p.isPlaying()) hideBar();
    else persist();
  };
  /** A button of the bar. Restart keeps a paused film paused, so nothing starts unasked. */
  const runButton = (a: BarAction | undefined) => {
    const p = player.current;
    if (!p || !a) return;
    if (a === "play") togglePlay();
    else if (a === "restart") {
      p.seekBy(-p.position());
      setTime((t) => ({ ...t, pos: 0 }));
      setFocus(ON_TIMELINE);
    } else if (a === "next") goNextRef.current();
    else if (a === "sources") openSources();
    else openMenu(a);
  };
  /** Too heavy for the connection, by the file's own length: this title's sources all run about as long. */
  const heavy = useMemo(() => {
    const load = loadFor(Math.round(time.dur / 60) || null, type !== "movie");
    return (s: Stream) => tooHeavy(s, load);
  }, [sourcesOpen]);
  /** Left and Right on the timeline, and the remote's own rewind keys. A held key goes further (lib/playerbar.ts). */
  const seekStepOf = (e?: KeyboardEvent) => seekStep((held.current = e?.repeat ? held.current + 1 : 0));
  // The list stands over its button, whose place is known once the bar has been drawn with it.
  useLayoutEffect(() => {
    if (menuOpen) setMenuX(buttonLeft(host.current, focus.i));
  }, [menuOpen]);
  /** Sources from the bar: the sheet opens at once and fills when the search answers (usually from its cache). */
  const openSources = () => {
    if (!findSources) return;
    mark("sources-open");
    setSourceList(null);
    setSourcesOpen(true);
    findSources().then(
      (found) => {
        if (cancelled.current) return;
        // The one playing stays listed even when the search no longer returns it.
        const now = playingSource.current;
        setSourceList(now && !found.some((s) => s.url === now.url) ? [now, ...found] : found);
        mark("sources-list");
        measure("sources-list", "sources-open", "sources-list");
      },
      (err) => {
        console.warn("[player] sources", err);
        if (!cancelled.current) setSourceList("error");
      },
    );
  };
  /**
   * A pick in the sheet: the place is saved, this player stops (one decoder), and the app reopens the player on the pick
   * at this second. The source playing now only closes the sheet.
   */
  const switchSource = (s: Stream) => {
    setSourcesOpen(false);
    const p = player.current;
    if (!p || !onSwitchSource || !Array.isArray(sourceList) || s.url === playingSource.current?.url) return;
    const at = p.position();
    persist();
    if (remember) sourcePrefs.remember("manual", title.id, s);
    console.info(`[player] switching source at ${Math.round(at)} s`);
    mark("ok");
    cancelled.current = true;
    p.stop(true);
    player.current = null;
    onSwitchSource(switchedStreams(s, sourceList), at);
  };
  // The logo is decoded before it shows, so the panel never paints a half-loaded image over the video.
  const logo = logoUrl(title.id);
  useEffect(() => {
    if (!pauseShown || !logo || logoReady) return;
    const img = new Image();
    img.src = logo;
    img.decode().then(() => setLogoReady(true), () => {});
  }, [pauseShown]);

  // Neither the pill nor the next episode's card while the film is paused: moving through it must not skip or end it.
  const pill = started && playing ? pillAt(segments, time.pos, skipped) : null;
  /** One seek to the segment's end: AVPlay's seekTo blocks the page until it re-buffers, so never a series of them. */
  const skip = (s: Segment) => {
    setSkipped((done) => new Set(done).add(segmentKey(s)));
    const p = player.current;
    if (p) p.seekBy(s.end - p.position());
    console.info(`[skip] ${s.type} to ${Math.round(s.end)} s`);
  };
  useEffect(() => {
    if (pill && autoSkip) skip(pill);
  }, [pill && segmentKey(pill), autoSkip]);
  const cardShown = Boolean(!party && started && playing && next && cardSec != null && time.pos >= cardSec && !cardHidden);
  const cardCount = countdownSec(countdown);

  /** The next episode now: this one counts as watched, its player is released first (one decoder), then onNext. */
  goNextRef.current = () => {
    if (!next || movingOn.current) return;
    movingOn.current = true;
    const dur = player.current?.duration() ?? time.dur;
    saveProgress(type, title, episode, dur, dur, next);
    player.current?.stop(true);
    player.current = null;
    setStarted(false);
    setStatus(tr("Up next: {name}", { name: `${episodeLabel(next)} ${episodeName(next.name)}` }));
    onNext(next, playingSource.current).catch(() => onExit());
  };

  // The next episode's sources, looked up late enough to still be fresh at the card (not at playback start, where a long
  // episode outlived the stream cache and the resolved link).
  const prefetched = useRef(false);
  const prefetchDue = Boolean(started && next && cardSec != null && time.pos >= prefetchAt(cardSec));
  useEffect(() => {
    if (!prefetchDue || prefetched.current || !next) return;
    prefetched.current = true;
    console.info(`[upnext] looking up ${episodeLabel(next)} at ${Math.round(time.pos)} s`);
    onPrefetchNext(next, playingSource.current);
  }, [prefetchDue]);

  // What is playing, for the control centre's "Now playing" line.
  useEffect(() => {
    if (!started) return;
    setNowPlaying({ title: heading, badges });
    return () => setNowPlaying(null);
  }, [started, heading, activeIdx]);

  useEffect(() => {
    if (cardShown) setCardFocus(0);
  }, [cardShown]);
  /** Cancel on the card: it goes, and the end of this episode goes back to the title page. */
  const cancelNext = () => {
    nextCancelled.current = true;
    setCardHidden(true);
    console.info("[upnext] cancelled");
  };

  // The countdown: when it runs out the next episode starts; hiding the card stops it.
  useEffect(() => {
    if (!cardShown || cardCount == null) return;
    const t = setTimeout(() => goNextRef.current(), cardCount * 1000);
    return () => clearTimeout(t);
  }, [cardShown, cardCount]);

  // Watching together: this player follows the room's timeline; timelines for other content are the app's to open.
  useEffect(() => {
    if (!party) return;
    if (!together) {
      // Alone now: a player still waiting for the room's start plays.
      const go = firstStart.current;
      firstStart.current = null;
      go?.();
      return;
    }
    const contentId = episode?.id ?? title.id;
    const adapter: PartyPlayer = {
      phase(): Phase {
        if (failedNow.current) return "error";
        if (!loaded.current) return "loading";
        if (firstStart.current) return "ready";
        if (starting.current) return "playing";
        if (ended.current) return "ended";
        if (bufferingNow.current) return "buffering";
        return player.current?.isPlaying() ? "playing" : "paused";
      },
      position: () => player.current?.position() ?? 0,
      play() {
        const go = firstStart.current;
        if (go) {
          firstStart.current = null;
          return go();
        }
        const p = player.current;
        if (p && !starting.current && !p.isPlaying()) {
          p.toggle();
          setPlaying(true);
        }
      },
      pause() {
        const p = player.current;
        if (p && !starting.current && p.isPlaying()) {
          p.toggle();
          setPlaying(false);
        }
      },
      seek(to) {
        const p = player.current;
        if (!p) return;
        seekAt.current = performance.now();
        ended.current = false;
        p.seekBy(to - p.position());
      },
      reopenMs: () => reopenMs.current,
      startMs: () => startMs.current,
    };
    const follower = createFollower({ player: adapter, serverNow: party.serverNow, rtt: party.rtt, send: party.send });
    target.current = follower.target;
    follower.start();
    party.follow((tl) => {
      if (tl.contentId === contentId) follower.timeline(tl);
    });
    return () => {
      party.follow(null);
      follower.stop();
      if (seekTimer.current) clearTimeout(seekTimer.current);
    };
  }, [party, together]);

  /** The keys of the bar's buttons, and the way to them; false when the key is not theirs. */
  const barKey = (key: string): boolean => {
    const step = stepBar(focus, key, actions.length, playing || together);
    if (!step) return false;
    if ("hide" in step) hideBar();
    else if ("run" in step) {
      showBar();
      runButton(actions[step.run]);
    } else showBar(step.focus);
    return true;
  };
  /** What plays, from its own key: the last button, with its list open. */
  const showInfo = () => {
    showBar({ area: "buttons", i: actions.length - 1 });
    openMenu("info");
  };

  /** Keys while together: playback keys are commands to the room, Up opens the party panel, Down the buttons. */
  const partyKey = (key: string, e?: KeyboardEvent): boolean | void => {
    if (!party || !together) return false;
    const tl = partyView?.tl;
    const onButtons = focus.area === "buttons";
    if (key === "Stop" || (key === "Back" && !onButtons)) {
      persist(true);
      party.leave();
      onExit();
      return;
    }
    if (key === "Blue" || (key === "Up" && !onButtons)) return void setPanelOpen(true);
    if (key === "Info" && started) return showInfo();
    if (started && barKey(key)) return;
    if (!tl) return false;
    showBar();
    const moving = tl.state === "playing" || tl.state === "waiting";
    if (key === "Enter" || key === "PlayPause" || key === "Play" || key === "Pause") {
      const pause = key === "Pause" || (key !== "Play" && moving);
      if (pause) party.command("pause", { pos: player.current?.position() });
      else if (!moving) party.command("play");
      return;
    }
    const way = key === "Left" || key === "Rewind" ? -1 : key === "Right" || key === "FastForward" ? 1 : 0;
    if (!way) return false;
    if (!party.canControl()) return void party.command("seek");
    seekWanted.current = Math.max(0, (seekWanted.current ?? target.current()) + way * seekStepOf(e));
    setTime((t) => ({ ...t, pos: seekWanted.current! }));
    if (seekTimer.current) clearTimeout(seekTimer.current);
    seekTimer.current = setTimeout(() => {
      seekTimer.current = null;
      const pos = seekWanted.current;
      seekWanted.current = null;
      if (pos != null) party.command("seek", { pos });
    }, PARTY_SEEK_SETTLE_MS);
  };

  const onKey = (key: string, e?: KeyboardEvent): boolean | void => {
    // One press of OK is one press, however long it is held.
    if (key === "Enter" && e?.repeat) return;
    if (together) return partyKey(key, e);
    const p = player.current;
    const onButtons = focus.area === "buttons";
    if (!onButtons) {
      // While the skip pill shows, OK skips the segment.
      if (pill && key === "Enter") return void skip(pill);
      // While the Up next card shows: Left and Right between Play now and Cancel, OK runs one, Back cancels.
      const card = cardShown ? stepCard(cardFocus, key) : null;
      if (card) {
        if ("at" in card) return void setCardFocus(card.at);
        return void (card.run === "play" ? goNextRef.current() : cancelNext());
      }
    }
    if (key === "Stop" || (key === "Back" && !onButtons)) {
      persist(true);
      onExit();
      return;
    }
    if (!started || !p) return false;
    if (key === "Info") return showInfo();
    if (barKey(key)) return;
    if (key === "Enter" || key === "PlayPause") return togglePlay();
    if (key === "Play" || key === "Pause") return void (p.isPlaying() !== (key === "Play") && togglePlay());
    const way = key === "Left" || key === "Rewind" ? -1 : key === "Right" || key === "FastForward" ? 1 : 0;
    if (!way) return false;
    showBar();
    p.seekBy(way * seekStepOf(e));
  };
  useKeys(!panelOpen && !menuOpen && !sourcesOpen && !talking, onKey);

  // The microphone key, from a list of the bar too. In a party it is nobody's: the film is not this viewer's to hold up.
  const waits = useMemo(waiting, []);
  useKeys(Boolean(onVoice) && !together && !talking, (key) => {
    const p = player.current;
    if (key !== "SearchVoice" || !started || !p) return false;
    setMenuOpen(false);
    setSourcesOpen(false);
    if (waits.hold(p.isPlaying())) togglePlay();
    onVoice?.();
  });
  // The assistant is closed: the film goes on, if it was playing.
  useEffect(() => {
    if (!talking && player.current && waits.release(player.current.isPlaying())) togglePlay();
  }, [talking]);

  // Audio: the kind of track the viewer picked for this title, then the best in the Settings languages, plays by itself once
  // there is a picture, where the player could not start with it (Samsung's); a file with one track, or none listed, keeps its own.
  useEffect(() => {
    const p = player.current;
    if (!started || !p?.audioTracks || !p.selectAudio) return;
    const tracks = p.audioTracks();
    if (tracks.length < 2) return;
    const wanted = preferredAudio(tracks, audioLangs, chosenAudio(title.id));
    if (wanted && wanted.index !== p.audioIndex?.()) p.selectAudio(wanted.index);
  }, [started]);

  // Subtitles: the list is asked for once there is a picture; a language the viewer chose last time comes back by itself.
  const groups = useMemo(() => groupSubtitles(subList ?? [], [...(chosenSubLang() ? [chosenSubLang()!] : []), ...(settingsSubLangs ?? [])]), [subList, lang]);
  useEffect(() => {
    if (!started) return;
    let live = true;
    addons
      .subtitles(type === "movie" ? "movie" : "series", episode?.id ?? title.id)
      .then((list) => live && setSubList(list), () => live && setSubList([]));
    return () => void (live = false);
  }, [started]);
  const showSub = (lang: string, key: string, n: number, list: Subtitle[]) => {
    const sub = list[n % list.length];
    setSubPick({ lang, key, n: n % list.length });
    setSubState("loading");
    player.current?.silentSubtitles?.(true);
    loadCues(sub.url).then(
      (c) => {
        if (cancelled.current) return;
        cues.current = c;
        setSubState("");
      },
      (err) => {
        console.warn("[subtitles]", err);
        if (cancelled.current) return;
        cues.current = [];
        setCap("");
        setSubState("failed");
      },
    );
  };
  const subsOff = () => {
    cues.current = [];
    setSubPick(null);
    setSubState("");
    setCap("");
    rememberSubLang(null);
  };
  useEffect(() => {
    const want = chosenSubLang();
    if (!want || subPick || !groups.length) return;
    const g = groups.find((x) => x.lang === want);
    if (g) showSub(g.lang, g.lang, 0, g.subs);
  }, [groups]);
  // The caption for the player's position, four times a second; it only draws when the line changes. The page reads the
  // player's position rather than the once-a-second time state, so a line comes and goes on time.
  useEffect(() => {
    if (!subPick) return;
    const t = setInterval(() => {
      const p = player.current;
      if (!p || !cues.current.length) return;
      const i = cueAt(cues.current, p.position() - delayNow.current);
      setCap(i >= 0 ? cues.current[i].text : "");
    }, 250);
    return () => clearInterval(t);
  }, [subPick]);

  const menuPage = (id: string): MenuPage | undefined => {
    const p = player.current;
    const tracks = (p?.audioTracks?.() ?? []).map((t) => ({ ...t, said: trackLabel(t) }));
    const current = p?.audioIndex?.() ?? -1;
    const aspect = p?.aspect?.();
    if (id === "picture") {
      const rows: MenuRow[] = [];
      if (aspect) rows.push({ id: "aspect", label: tr("Format"), cycles: true, value: tr(ASPECT_LABEL[aspect]) });
      // The whole TV's, and it stays after the film, as from the TV's own menu; in the TV's words.
      if (styles) rows.push({ id: "style", label: tr("Colour style"), cycles: true, value: styles.now });
      // Night mode, where a remote without CH+ has no control centre; a child's profile only follows it.
      if (!kidsMode()) rows.push(...nightLines(loadSettings().night, true).map((l) => ({ ...l, cycles: true, presses: l.meter != null })));
      return { id, title: tr("Picture"), rows };
    }
    if (id === "more") {
      const rows: MenuRow[] = [];
      if (room?.lights) rows.push({ id: "dark", label: tr("Lights off") }, { id: "soft", label: tr("Lights soft") });
      if (room?.scenes) rows.push({ id: "movie", label: tr("Movie scene") }, { id: "restore", label: tr("Back to normal") });
      rows.push({ id: "info", label: tr("Info"), go: "info" });
      return { id, title: tr("More [player]"), rows };
    }
    if (id === "audio") {
      return {
        id,
        title: tr("Sound"),
        // The voices and the loud scenes under them, where the player can do it; a child's profile only follows them.
        rows: [
          ...tracks.map((t) => ({ id: String(t.index), label: t.said, plain: t.label, checked: t.index === current })),
          ...(isAndroid() && p?.soundChanged && !kidsMode() ? soundLines() : []),
        ],
        empty: tr("This file lists no audio tracks to choose from."),
      };
    }
    if (id === "subs") {
      const rows: MenuRow[] = [{ id: "sub-off", label: tr(OFF), plain: PLAIN_OFF, checked: !subPick }];
      for (const g of groups) {
        const key = g.lang || g.label;
        const on = subPick?.key === key;
        rows.push({ id: `sub:${key}`, label: tr(g.label), plain: g.label, checked: on, value: g.subs.length > 1 ? tr("{n} of {all}", { n: on ? subPick!.n + 1 : 1, all: g.subs.length }) : "", cycles: g.subs.length > 1 });
      }
      if (subPick) {
        rows.push({ id: "sub-size", label: tr("Size"), cycles: true, value: tr("{n}%", { n: SUB_SIZES[subSize] }) });
        rows.push({ id: "sub-delay", label: tr("Delay"), cycles: true, value: delayLabel(subDelay) });
      }
      const empty = subList == null ? tr("Looking for subtitles…") : tr("No installed addon has subtitles for this title.");
      return { id, title: subState === "loading" ? tr("Subtitles · loading") : subState === "failed" ? tr("Subtitles · could not load") : tr("Subtitles"), rows: subList?.length || subPick ? rows : [], empty };
    }
    if (id === "info") {
      const s = streams[activeIdx];
      const rows: MenuRow[] = [{ id: "title", label: tr("Title"), value: heading }];
      // The file's name, never the link.
      if (s) rows.push({ id: "file", label: tr("File"), value: s.file ?? activeStreamInfo?.cleanTitle ?? "" });
      if (badges.length) rows.push({ id: "quality", label: tr("Quality"), value: badges.join(" · ") });
      if (activeStreamInfo?.size) rows.push({ id: "size", label: tr("Size"), value: sizeLabel(activeStreamInfo.size) });
      return { id, title: tr("Info"), rows };
    }
    return undefined;
  };

  const menuPick = (page: string, row: MenuRow, dir: -1 | 0 | 1) => {
    const p = player.current;
    if (isAndroid() && page === "audio" && pressSound(row.id, dir || 1)) p?.soundChanged?.();
    else if (page === "audio" && p?.selectAudio) {
      p.selectAudio(Number(row.id));
      rememberAudio(title.id, p.audioTracks?.().find((t) => t.index === Number(row.id)));
    } else if (page === "subs") {
      if (row.id === "sub-off") subsOff();
      else if (row.id === "sub-size") setSubSize((n) => (n + (dir || 1) + SUB_SIZES.length) % SUB_SIZES.length);
      else if (row.id === "sub-delay") setSubDelay((d) => Math.max(-MAX_DELAY, Math.min(MAX_DELAY, Math.round((d + (dir || 1) * DELAY_STEP) * 10) / 10)));
      else if (row.id.startsWith("sub:")) {
        const key = row.id.slice(4);
        const g = groups.find((x) => (x.lang || x.label) === key);
        if (g) {
          // OK on the one showing, or Left and Right, moves to that language's next file; OK on another language shows it.
          const same = subPick?.key === key;
          showSub(g.lang, key, same ? subPick!.n + (dir || 1) + g.subs.length : 0, g.subs);
          rememberSubLang(g.lang || null);
        }
      }
    } else if (page === "picture" && row.id === "aspect" && p?.setAspect) {
      const at = ASPECTS.indexOf(p.aspect?.() ?? "fit");
      p.setAspect(ASPECTS[(at + (dir || 1) + ASPECTS.length) % ASPECTS.length]);
    } else if (!isAndroid() && page === "picture" && row.id === "style" && styles) {
      setTvPicture(styles.all[(styles.all.indexOf(styles.now) + (dir || 1) + styles.all.length) % styles.all.length]);
      setStyles(tvPictures());
    } else if (page === "picture" && row.id === "night.level") pressNight(dir, true);
    else if (page === "picture" && row.id === "night.mode") pressMode(dir || 1, true);
    else if (page === "more" && room) {
      if (row.id === "dark") room.darkLights();
      else if (row.id === "soft") room.softLights();
      else if (row.id === "movie") room.movieScene();
      else if (row.id === "restore") room.restoreScene();
    }
    setMenuTick((n) => n + 1);
  };

  // The phone's controls (lib/playerremote.ts): what the keys and the bar's lists do, by name.
  const byPhone = (a: PlayerAct): boolean => {
    const p = player.current;
    if (a.act === "stop") return void onKey("Stop"), true;
    if (!started || !p) return false;
    if (a.act === "toggle") return void onKey("PlayPause"), true;
    if (a.act === "next") {
      if (!next || (together && !party?.canControl())) return false;
      return void goNextRef.current(), true;
    }
    if (a.act === "seek") {
      const to = Math.max(0, Math.min(time.dur > 0 ? time.dur - 1 : a.to, a.to));
      showBar();
      if (!together) p.seekBy(to - p.position());
      else if (!party?.canControl()) return false;
      else party.command("seek", { pos: to });
      setTime((t) => ({ ...t, pos: to }));
      return true;
    }
    if (a.act !== "audio" && a.act !== "subs") return false;
    const row = menuPage(a.act)?.rows.find((r) => r.id === a.id);
    if (!row) return false;
    // The one that plays is left alone: picking it again would go to that language's next file.
    if (!row.checked) menuPick(a.act, row, 0);
    playerChanged();
    return true;
  };
  // In English: the phone says them in its own language.
  const choices = (page: "audio" | "subs") => menuPage(page)?.rows.filter((r) => r.checked !== undefined).map((r) => ({ id: r.id, label: r.plain ?? r.label, on: r.checked === true }));
  const remote = useRef({ now: () => null as ReturnType<Parameters<typeof offerControls>[0]["now"]>, run: byPhone });
  remote.current = {
    now: () => ({
      title: title.name,
      ...(episode ? { sub: `${episodeCode(episode)} · ${episode.name}` } : title.year ? { sub: title.year } : {}),
      art: backgroundUrl(title),
      pos: player.current?.position() ?? time.pos,
      dur: time.dur,
      playing: started && playing,
      waiting: !failed && (!started || buffering),
      failed,
      ...(next ? { next: `${episodeCode(next)} · ${next.name}` } : {}),
      audio: started ? choices("audio") : [],
      subs: started ? choices("subs") : [],
      together,
    }),
    run: byPhone,
  };
  useEffect(() => offerControls({ now: () => remote.current.now(), run: (a) => remote.current.run(a) }), []);
  useEffect(playerChanged, [started, playing, buffering, failed, groups, subPick?.key, next?.id, together, time.dur]);
  // A jump, by whoever made it: the phone counts on from the place it was told.
  const lastPos = useRef(0);
  useEffect(() => {
    if (Math.abs(time.pos - lastPos.current) > 3) playerChanged();
    lastPos.current = time.pos;
  }, [time.pos]);

  /** The button whose list is open. */
  const listOf = menuOpen ? focus.i : -1;
  /** "Subtitles · English"; "On" for a file that does not say its language, whose name would push the last button out. */
  const values = { subs: tr(!subPick ? OFF : (subPick.lang && groups.find((g) => g.lang === subPick.lang)?.label) || ON) };
  const barShown = started && !pauseShown && !sourcesOpen && (controls || !playing || buffering);
  /** What stands over the bar makes room for its buttons; the subtitles for the pause menu's words as well. */
  const raised = barShown && focus.area === "buttons" ? " is-up" : "";
  return (
    <div class="player" ref={host}>
      {!started && (
        // While the stream prepares: the title's art and a frosted panel. The page is opaque until the first frame.
        <GlassRoot mode="fake" wallpaper={base.backdrop?.wallpaper} frost={hero.frost ?? base.backdrop?.frost} class="ply-start">
          <HeroLayers hero={hero} shade={base.shade} />
          <LoadingScreen
            calm
            heading={heading}
            status={
              together && partyView && !failed && loaded.current
                ? partyView.tl?.state === "paused" && party!.canControl()
                  ? tr("Ready for everyone")
                  : partyLine(partyView)
                : status
            }
            badges={badges}
            meta={activeStreamInfo?.size && sizeLabel(activeStreamInfo.size)}
            bar={failed ? "failed" : "loading"}
          />
        </GlassRoot>
      )}
      {pill && !autoSkip && (
        // A focused glass pill over the video: OK skips. Smoked, no frost, like the controls.
        <GlassRoot mode="flat" class={`ply-skip-root${raised}`}>
          <Glass x={1540} y={760} w={300} h={70} focused={focus.area === "timeline"} class="ply-skip">
            <span>{pill.type === "recap" ? tr("Skip recap") : tr("Skip intro")} ›</span>
          </Glass>
        </GlassRoot>
      )}
      {cardShown && next && (
        // Over the video, like the controls: smoked glass, no frost. The countdown bar moves by transform.
        <GlassRoot mode="flat" class={`ply-next-root${raised}`}>
          <Glass x={1060} y={500} w={780} h={310} class="ply-next">
            {next.thumbnail && <img class="ply-next-art" src={next.thumbnail} alt="" />}
            <div class="ply-next-text">
              <span class="ply-state">{tr("Up next")}</span>
              <span class="ply-title">{`${episodeLabel(next)} · ${episodeName(next.name)}`}</span>
              <span class="ply-dim">{cardCount != null ? tr("Starts in {n} s · Back cancels", { n: cardCount }) : tr("Back cancels")}</span>
              {cardCount != null && (
                <Progress at={1} barClass="ply-count" barStyle={{ animationDuration: `${cardCount}s` }} />
              )}
              <ButtonRow
                items={[
                  { id: "play", label: tr("Play now"), primary: true },
                  { id: "cancel", label: tr("Cancel") },
                ]}
                focusIndex={focus.area === "timeline" ? cardFocus : -1}
              />
            </div>
          </Glass>
        </GlassRoot>
      )}
      {started && pausePanel && !together && (
        <div class="ply-smoke-root">
          <PauseSmoke on={pauseShown && !sourcesOpen} />
        </div>
      )}
      {pauseShown && !sourcesOpen && (
        <PauseMenu
          logo={logo && logoReady ? logo : null}
          name={title.name}
          {...pauseFacts(title, episode, time.dur)}
          endsAt={endsAtLabel(time.pos, time.dur, new Date(), clockFormat === "12h")}
          pos={time.pos}
          dur={time.dur}
          actions={actions}
          focus={focus}
          open={listOf}
          noTitle={menuOpen && Boolean(cap)}
          values={values}
          badges={badges}
        />
      )}
      {barShown && (
        <PlayerBar
          heading={heading}
          state={party && partyView ? partyLine(partyView) : buffering ? tr("Buffering…") : playing ? tr("Playing") : tr("Paused")}
          pos={time.pos}
          dur={time.dur}
          badges={badges}
          actions={actions}
          focus={focus}
          away={cardShown}
          open={listOf}
          playing={playing}
          values={values}
        />
      )}
      {cap && !sourcesOpen && (
        // The line for this moment, drawn by the page over the video (lib/subtitles.ts): a flat plate, no shadow.
        <div class={`ply-cap${menuOpen ? " is-over-list" : pauseShown ? " is-over-pause" : raised}`} style={{ fontSize: `${Math.round(38 * SUB_SIZES[subSize] / 100)}px` }}>
          {cap}
        </div>
      )}
      {sourcesOpen && (
        <PlayerSources
          streams={sourceList}
          playing={Array.isArray(sourceList) ? sourceList.find((s) => s.url === playingSource.current?.url) : undefined}
          heading={episode ? `${episodeLabel(episode)} ${episodeName(episode.name)}` : title.name}
          order={sheetOrder}
          isLow={(s) => deadLinks.get(s) != null}
          heavy={heavy}
          onPick={switchSource}
          onClose={() => setSourcesOpen(false)}
        />
      )}
      {started && (
        <PlayerMenu open={menuOpen} start={menuStart} x={menuX} bottom={pauseShown ? PAUSE_LIST_BOTTOM : BAR.bottom - BAR.full - 16} pageOf={menuPage} onPick={menuPick} onClose={() => setMenuOpen(false)} />
      )}
      {party && partyView && together && (
        <PartyOverlay
          session={party}
          view={partyView}
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          onLeave={() => {
            persist(true);
            party.leave();
            onExit();
          }}
        />
      )}
    </div>
  );
}
