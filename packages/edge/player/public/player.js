// Runs YouTube's IFrame player and nothing else: Secretary sends it commands and reads its state (docs/youtube.md, "The
// player page"). On a Samsung TV Secretary holds this page in an iframe and both sides use postMessage. On Android the
// page is alone in a WebView, and the shell calls `secretaryCommand` and reads `secretaryState`.
(() => {
  const TICK_MS = 250;
  const VIDEO_ID = /^[\w-]{11}$/;
  const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
  const num = (v, or) => (typeof v === "number" && Number.isFinite(v) ? v : or);

  let player = null;
  let ready = false;
  /** The video asked for before the player could take it. */
  let waiting = null;
  let error = 0;
  /** Names the video each state belongs to, so a late one of the video before is not taken for this one's. */
  let token = 0;
  /** The language of the subtitles, "" for none. */
  let captions = "";
  /** The video they were last set for, and how often YouTube has been asked again for them since. */
  let captioned = 0;
  let again = 0;

  const call = (name, or, ...args) => {
    try {
      return ready && typeof player[name] === "function" ? player[name](...args) : or;
    } catch {
      return or;
    }
  };

  const snapshot = () => ({
    yt: 1,
    token,
    ready,
    /** YouTube's own numbers: -1 not started, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued. */
    state: num(call("getPlayerState", -1), -1),
    pos: num(call("getCurrentTime", 0), 0),
    dur: num(call("getDuration", 0), 0),
    rate: num(call("getPlaybackRate", 1), 1),
    quality: String(call("getPlaybackQuality", "") ?? ""),
    muted: call("isMuted", false) === true,
    error,
    captions,
    /** Whether the TV's own interfaces reach this page. They must not: it shows pages that are not Secretary's. */
    device: typeof window.tizen !== "undefined" || typeof window.webapis !== "undefined" || typeof window.SecretaryAndroid !== "undefined",
  });

  const tell = () => {
    const s = snapshot();
    window.secretaryState = s;
    // Nothing in it is private, and an app's page has no address to name here.
    if (window.parent !== window) window.parent.postMessage(s, "*");
  };

  /** Both ways of taking them off: on a Samsung TV putting the part away did not do. */
  const noCaptions = () => {
    call("setOption", undefined, "captions", "track", {});
    call("unloadModule", undefined, "captions");
  };
  const showing = () => call("getOption", null, "captions", "track")?.languageCode ?? "";
  /** Subtitles that show though nobody asked for them: YouTube's player brings them by itself on a TV, at a moment of its own. */
  const watchCaptions = () => {
    if (!captions && call("getPlayerState", -1) === 1 && showing()) noCaptions();
  };

  /** The subtitles are a part the player reads when it needs it; it says so (onApiChange), and then takes the language. */
  const caption = () => {
    again = 0;
    if (!captions) return noCaptions();
    call("loadModule", undefined, "captions");
    call("setOption", undefined, "captions", "track", { languageCode: captions });
  };

  const start = (v) => {
    error = 0;
    player.loadVideoById({ videoId: v.id, startSeconds: v.at });
    // The player keeps the speed of the video before.
    player.setPlaybackRate(v.rate);
  };

  /** The player, with its first video, or with none yet: it takes seconds to be ready on a TV, and a video then plays at once. */
  const make = (v, lang) => {
    player = new window.YT.Player("player", {
      width: "100%",
      height: "100%",
      ...(v && { videoId: v.id }),
      playerVars: {
        autoplay: v ? 1 : 0, controls: 0, disablekb: 1, fs: 0, playsinline: 1, rel: 0, iv_load_policy: 3,
        ...(v && { start: Math.floor(v.at) }), hl: lang, cc_lang_pref: lang, origin: window.location.origin,
      },
      events: {
        onReady: () => {
          ready = true;
          const next = waiting;
          waiting = null;
          if (next && next.id !== v?.id) start(next);
          else if (v) {
            if ((next ?? v).rate !== 1) player.setPlaybackRate((next ?? v).rate);
            player.playVideo();
          }
          tell();
        },
        onStateChange: (e) => {
          // Each video starts with the player's own idea of them.
          if (e?.data === 1 && captioned !== token) {
            captioned = token;
            caption();
          }
          tell();
        },
        // The part for them has come, or something of it changed: the language can be told now. Each telling can bring one
        // more of these, for a video without that language for ever.
        onApiChange: () => {
          if (!captions) watchCaptions();
          else if (showing() !== captions && again++ < 5) call("setOption", undefined, "captions", "track", { languageCode: captions });
        },
        onError: (e) => {
          // Without a video there is nothing to play, which is no failure.
          if (!token) return;
          error = num(e.data, -1);
          tell();
        },
      },
    });
  };

  let api = null;
  const loadApi = () =>
    (api ??= new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = resolve;
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.onerror = () => reject(new Error("YouTube did not answer"));
      document.head.appendChild(s);
    }));

  const langOf = (m) => (typeof m.lang === "string" && LANG.test(m.lang) ? m.lang : "en");

  const open = (m) => {
    if (typeof m.id !== "string" || !VIDEO_ID.test(m.id)) return;
    const v = { id: m.id, at: Math.max(0, num(m.at, 0)), rate: num(m.rate, 1), lang: langOf(m) };
    token = num(m.token, 0);
    error = 0;
    if (ready) return start(v);
    const first = waiting === null && player === null;
    waiting = v;
    if (first) {
      loadApi().then(
        () => make(waiting, waiting.lang),
        () => {
          // The next open tries again.
          api = null;
          waiting = null;
          error = -1;
          tell();
        },
      );
    }
  };

  const command = (m) => {
    if (!m || typeof m !== "object" || m.yt !== 1) return;
    if (m.op === "open") open(m);
    else if (m.op === "play") call("playVideo");
    else if (m.op === "pause") call("pauseVideo");
    else if (m.op === "seek") call("seekTo", undefined, Math.max(0, num(m.to, 0)), true);
    else if (m.op === "rate") call("setPlaybackRate", undefined, num(m.rate, 1));
    else if (m.op === "warm") {
      const lang = langOf(m);
      loadApi().then(
        () => player || waiting || make(null, lang),
        () => (api = null),
      );
    }
    else if (m.op === "captions") {
      captions = typeof m.lang === "string" && LANG.test(m.lang) ? m.lang : "";
      caption();
    } else if (m.op === "stop") {
      waiting = null;
      call("stopVideo");
    } else return;
    tell();
  };

  window.secretaryCommand = command;
  window.addEventListener("message", (e) => {
    // Only the page that holds this one. YouTube's player posts here as well.
    if (window.parent !== window && e.source === window.parent) command(e.data);
  });
  setInterval(tell, TICK_MS);
  setInterval(watchCaptions, 4 * TICK_MS);
  tell();
})();
