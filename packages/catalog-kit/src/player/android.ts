import { type AndroidEvent, onAndroid, postAndroid } from "@secretary/tv-kit";
import { VOICES } from "../lib/picture.ts";
import { loadSettings } from "../lib/settings.ts";
import { noteSpeed } from "../lib/speed.ts";
import { PREPARE_ADAPTIVE_TIMEOUT_MS, PREPARE_TIMEOUT_MS } from "./avplay.ts";
import { type AspectMode, audioTracks, preferredAudio, type SoundWish } from "./tracks.ts";
import type { PlayerEvents, TvPlayer } from "./types.ts";

const FIRST_FRAME_TIMEOUT_MS = 10_000;
/** Rapid Left/Right presses within this window become one seek to the last target. */
export const ANDROID_SEEK_SETTLE_MS = 250;

/** An audio track as the shell lists it (Player.kt): only those the device plays on the output in use. */
interface ShellTrack {
  index: number;
  /** BCP 47, "" when the file does not say. */
  language: string;
  /** The track's name in the file, "" when it has none. */
  label?: string;
  channels: number;
  /** A mime type. */
  codec: string;
  on: boolean;
}

/** Android's mime types to the names tracks.ts reads. */
const FOURCC: Record<string, string> = {
  "audio/ac3": "ac3", "audio/eac3": "eac3", "audio/eac3-joc": "eac3", "audio/vnd.dts": "dtsc", "audio/vnd.dts.hd": "dtsh",
  "audio/true-hd": "truehd", "audio/mp4a-latm": "mp4a", "audio/opus": "opus", "audio/mpeg": "mp3", "audio/flac": "flac",
};

/** The shell has one player: each source opened gets its own number, and events of another number are not ours. */
let lastToken = 0;

/**
 * ExoPlayer, in the Android shell, behind TvPlayer. It draws behind the page as AVPlay does. Unlike AVPlay it seeks a
 * prepared stream without blocking the page, so a seek does not reopen the source.
 */
export function createAndroidPlayer(events: PlayerEvents): TvPlayer {
  let token = 0;
  let ready = false;
  let started = false;
  let playing = false;
  let pos = 0;
  let dur = 0;
  let tracks: ShellTrack[] = [];
  let pick: number | null = null;
  let wish: SoundWish | undefined;
  let aspect: AspectMode = "fit";
  let failed: string | null = null;
  let loading: { ok(): void; no(e: Error): void } | null = null;
  let starting: { ok(): void; no(e: Error): void; later(ms: number): void } | null = null;
  let settle: ReturnType<typeof setTimeout> | null = null;

  const op = (name: string, fields: Record<string, unknown> = {}) => postAndroid("player", { op: name, token, ...fields });

  /** A promise the shell's events settle, or the clock. */
  const waiting = (ms: number, late: string, set: (w: { ok(): void; no(e: Error): void; later(ms: number): void } | null) => void) =>
    new Promise<void>((resolve, reject) => {
      const over = () => end(() => reject(new Error(late)));
      let timer = setTimeout(over, ms);
      const end = (then: () => void) => {
        clearTimeout(timer);
        set(null);
        then();
      };
      const later = (more: number) => {
        clearTimeout(timer);
        timer = setTimeout(over, ms + more);
      };
      set({ ok: () => end(resolve), no: (e) => end(() => reject(e)), later });
    });

  const fail = (message: string) => {
    failed = message;
    playing = false;
    if (loading) loading.no(new Error(`prepare failed: ${message}`));
    else if (starting) starting.no(new Error(`play failed: ${message}`));
    else if (started) events.onError(message);
  };

  const tell = () => events.onTime(pos, dur);

  const listed = () =>
    audioTracks(
      tracks.map((t) => ({
        index: t.index,
        type: "AUDIO",
        extra_info: JSON.stringify({ language: t.language, label: t.label ?? "", fourCC: FOURCC[t.codec] ?? "", channels: t.channels }),
      })),
    );
  const select = (index: number) => {
    pick = index;
    op("audio", { index });
  };

  const onEvent = (e: AndroidEvent) => {
    if (e.token !== token || !token) return;
    if (typeof e.dur === "number" && e.dur > 0) dur = e.dur / 1000;
    // Until a seek has gone out, the shown position is the viewer's target.
    if (typeof e.pos === "number" && settle == null) pos = e.pos / 1000;
    switch (e.e) {
      case "ready": {
        ready = true;
        tracks = e.audio as ShellTrack[];
        // The same rule as AVPlay's: a picture whose sound cannot play is a failed source, so the next one runs.
        if (!tracks.length) return loading?.no(new Error("no playable audio track"));
        // The shell took one in the language asked for; which of them is for tracks.ts to say. Now, as nothing plays yet.
        const best = wish && preferredAudio(listed(), wish.langs, wish.chosen);
        if (best && !tracks.find((t) => t.index === best.index)?.on) select(best.index);
        return loading?.ok();
      }
      case "audio":
        tracks = e.audio as ShellTrack[];
        return;
      case "playing":
        starting?.ok();
        return tell();
      case "hold":
        // The screen changes to the film's rate first (ScreenRate.kt), and that is no fault of the source.
        return starting?.later(Number(e.ms));
      case "time":
        return tell();
      case "speed":
        return noteSpeed(token, Number(e.mbps));
      case "buffering":
        if (started) events.onBuffering(e.on === true);
        return;
      case "wanted":
        // Also Android's own doing: earphones gone, another app with the sound, or Secretary left for another app.
        if (playing !== (e.on === true)) {
          playing = e.on === true;
          if (started) events.onPlaying?.(playing);
        }
        return;
      case "ended":
        playing = false;
        events.onEnded();
        return;
      case "error":
        return fail(String(e.message));
    }
  };
  let off = onAndroid("player", onEvent);

  /** What the viewer wants of the sound, for the shell to do (Voices.kt). */
  const wanted = () => {
    const { voices, softer } = loadSettings().picture;
    return { voices: VOICES.indexOf(voices), softer };
  };

  const setPlaying = (on: boolean) => {
    playing = on;
    // The shell gives the screen the film's rate as it starts, unless Settings › Picture and sound says not to.
    op(on ? "play" : "pause", on && !loadSettings().picture.matchFrameRate ? { match: false } : {});
  };

  return {
    load(url, startSec, sound) {
      off();
      off = onAndroid("player", onEvent);
      if (settle) clearTimeout(settle);
      settle = null;
      loading?.no(new Error("superseded"));
      starting?.no(new Error("superseded"));
      token = ++lastToken;
      ready = started = playing = false;
      failed = null;
      tracks = [];
      pick = null;
      wish = sound;
      pos = startSec;
      dur = 0;
      const adaptive = /\.(m3u8|mpd)$/i.test(url.split("?")[0]);
      const done = waiting(adaptive ? PREPARE_ADAPTIVE_TIMEOUT_MS : PREPARE_TIMEOUT_MS, "prepare timed out", (w) => (loading = w));
      const langs = sound && [...new Set([...(sound.chosen ? [sound.chosen.lang] : []), ...sound.langs])];
      op("open", { url, at: Math.round(startSec * 1000), ...(langs?.length ? { langs } : {}), ...wanted() });
      return done;
    },
    async start() {
      if (failed) throw new Error(`play failed: ${failed}`);
      if (!ready) throw new Error("not prepared");
      const done = waiting(FIRST_FRAME_TIMEOUT_MS, "no first frame", (w) => (starting = w));
      setPlaying(true);
      await done;
      started = true;
    },
    toggle() {
      if (ready) setPlaying(!playing);
    },
    isPlaying: () => playing,
    seekBy(sec) {
      if (!ready) return;
      pos = Math.min(Math.max(0, pos + sec), dur > 0 ? dur - 1 : Number.MAX_SAFE_INTEGER);
      if (settle) clearTimeout(settle);
      settle = setTimeout(() => {
        settle = null;
        op("seek", { at: Math.round(pos * 1000) });
      }, ANDROID_SEEK_SETTLE_MS);
      tell();
    },
    position: () => pos,
    duration: () => dur,
    audioTracks: listed,
    // The shell's own word first: with other earphones the track picked may not be the one that plays.
    audioIndex: () => tracks.find((t) => t.on)?.index ?? pick ?? tracks[0]?.index ?? -1,
    selectAudio: select,
    soundChanged: () => op("sound", wanted()),
    aspect: () => aspect,
    setAspect(mode) {
      aspect = mode;
      op("aspect", { mode });
    },
    stop(next = false) {
      off();
      if (settle) clearTimeout(settle);
      settle = null;
      if (token) op("close", next ? { next } : {});
      token = 0;
      ready = started = playing = false;
      loading?.no(new Error("superseded"));
      starting?.no(new Error("superseded"));
    },
  };
}
