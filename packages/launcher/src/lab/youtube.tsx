// The proof that YouTube's own player works inside Secretary on this TV (docs/youtube.md, "The player page"): a video
// that starts by itself with sound, the remote staying with Secretary, the picture's quality and the page's frame times.
// Turn it on with ?yt=<video id> or localStorage "nest.yt". OK plays and pauses, Left and Right jump 10 s, Up changes the
// speed, Down opens the next test video, Back leaves. `__sectv.yt()` gives the numbers to the CDP scripts.
import { useKeys } from "@secretary/tv-kit";
import { useEffect, useRef, useState } from "preact/hooks";
import { YOUTUBE_PLAYER_URL } from "../config.ts";
import { createYoutubePlayer, linkFor, type YoutubePlayer } from "../youtube/player.ts";
import "./youtube.css";

const KEY = "nest.yt";
/** On a desktop, the page as packages/edge/scripts/pages.mjs serves it (.claude/launch.json, "edge"). */
const PAGE = YOUTUBE_PLAYER_URL || ((import.meta as { env?: { DEV?: boolean } }).env?.DEV ? "http://localhost:5181/player" : "");
/** A free film in up to 4K, then two music videos, which are likely to carry ads. */
const VIDEOS = ["aqz-KE-bpKQ", "9bZkp7q19f0", "dQw4w9WgXcQ"];
const RATES = [1, 1.5, 2];

/** The video to try, or null for the normal launcher. */
export function proofVideo(): string | null {
  try {
    const id = new URLSearchParams(location.search).get("yt") ?? localStorage.getItem(KEY);
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function YoutubeProof({ initial }: { initial: string }) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YoutubePlayer | null>(null);
  const [id, setId] = useState(initial);
  const [lines, setLines] = useState<string[]>([]);
  const facts = useRef({ keys: 0, lastKey: "", started: 0, opened: 0, ended: false, failed: "", buffering: 0, frames: 0, slow: 0, worst: 0 });
  const rate = useRef(0);

  useEffect(() => {
    const f = facts.current;
    if (!PAGE) {
      f.failed = "NEST_YOUTUBE_PLAYER_URL is not set";
      return;
    }
    document.documentElement.classList.add("yt-behind");
    const p = createYoutubePlayer(
      {
        onTime: () => {},
        onPlaying: (on) => on && !f.started && (f.started = Math.round(performance.now() - f.opened)),
        onBuffering: (on) => on && f.buffering++,
        onEnded: () => (f.ended = true),
        onFailed: (why) => (f.failed = why),
      },
      linkFor(host.current!, PAGE),
    );
    player.current = p;
    f.opened = performance.now();
    p.open(id);
    return () => {
      p.close();
      document.documentElement.classList.remove("yt-behind");
    };
  }, []);

  // Frame times of Secretary's page while the video plays.
  useEffect(() => {
    let last = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const f = facts.current;
      if (player.current?.isPlaying()) {
        const ms = now - last;
        f.frames++;
        if (ms > 50) f.slow++;
        f.worst = Math.max(f.worst, Math.round(ms));
      }
      last = now;
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const read = () => ({ id, ...facts.current, focus: document.activeElement?.tagName, page: player.current?.state() ?? null });
    const dbg = globalThis as unknown as { __sectv?: Record<string, unknown> };
    (dbg.__sectv ??= {}).yt = read;
    const timer = setInterval(() => {
      const r = read();
      const s = r.page;
      setLines([
        `${r.id} · ${r.failed ? `failed: ${r.failed}` : r.ended ? "ended" : player.current?.isPlaying() ? "playing" : "not playing"}`,
        s ? `${Math.round(s.pos)} / ${Math.round(s.dur)} s · ${s.quality || "?"} · ×${s.rate} · ${s.muted ? "muted" : "sound on"}` : "no answer yet",
        `first picture ${r.started || "…"} ms · buffering ${r.buffering}`,
        `keys ${r.keys} (${r.lastKey || "none"}) · focus ${r.focus}`,
        `frames ${r.frames} · over 50 ms ${r.slow} · worst ${r.worst} ms`,
      ]);
    }, 500);
    return () => clearInterval(timer);
  }, [id]);

  useKeys(true, (key) => {
    const f = facts.current;
    f.keys++;
    f.lastKey = key;
    const p = player.current;
    if (key === "Back") {
      p?.close();
      localStorage.removeItem(KEY);
      return void location.replace(location.pathname);
    }
    if (!p) return;
    if (key === "Enter" || key === "PlayPause") p.toggle();
    else if (key === "Left" || key === "Right") p.seekBy(key === "Left" ? -10 : 10);
    else if (key === "Up") p.setRate(RATES[(rate.current = (rate.current + 1) % RATES.length)]);
    else if (key === "Down") {
      const next = VIDEOS[(VIDEOS.indexOf(id) + 1) % VIDEOS.length];
      Object.assign(f, { started: 0, opened: performance.now(), ended: false, failed: "", buffering: 0, frames: 0, slow: 0, worst: 0 });
      setId(next);
      p.open(next);
    } else return false;
  });

  return (
    <div class="ytp">
      <div ref={host} class="ytp-host" />
      <div class="ytp-lines">{lines.map((l, i) => <div key={i}>{l}</div>)}</div>
    </div>
  );
}
