# Performance

Measured on the reference TV (Samsung GU43DU7199UXZG, Tizen 9, Chromium 120) over the inspector port with
`packages/tv-kit/scripts/cdp.mjs`.

## Results

| Measure | Result |
| --- | --- |
| Build output (`dist/`, unpacked) | 36 KB |
| JS shipped, gzip | 12.6 KB (13.8 KB for the series and anime apps) |
| First paint (empty shell) | 591 ms |
| First cards on screen, relaunch with cached home | about 1.0 s |
| Key walk (22 moves, 3 rows, posters on screen): median frame | 17 ms (60 fps) |
| Same walk, worst frame / frames over 50 ms | 67 ms / 2 of 629 |
| JS heap after the walk | 2.3 MB |
| OK to first frame, 4K HDR remux, no prepare-ahead | 5.1 s |
| OK to first frame, prepare-ahead on | 0.8 s (resumed at 0:40) |

The soak, cold start and suspend/restore checks are in the last section.

## Method

- `node ../tv-kit/scripts/tizen.mjs deploy`, then `node ../tv-kit/scripts/tizen.mjs debug` for the inspector port.
- `node ../tv-kit/scripts/cdp.mjs <port> walk 250` records `requestAnimationFrame` gaps during a fixed key walk and prints
  frame statistics plus `Runtime.getHeapUsage`.
- `window.__sectv.results` holds `first-cards` and `ok-to-frame`. `__sectv.openTitle("tt...")` opens a title.
- Every install wipes app data, so the first launch after `deploy` has no home cache. Measure the second launch
  for the cached number.

## What made the difference

- Flat fills only, transform-only movement, virtualised rows (focused card plus a margin), small posters.
- First frame from a localStorage snapshot of ids and names; artwork URLs derive from the id.
- Prepare-ahead: the detail page opens and prepares the top source after 1 s, so OK only calls `play()`.
  The decoder is held while the page is open and released on Back, on leaving for another view and on suspend.

## Budgets

`budget.json`: JS gzip 300 KB, whole `dist/` 5 MB. `scripts/check-budget.mjs` runs after every build.

## Series app

Same shared catalog-kit as movies (13.8 KB JS gzipped for either app), measured on the same TV with Game of Thrones.

| Measure | Result |
| --- | --- |
| OK to first frame, S1E1 from a season pack, prepare-ahead on | 0.26 s |
| Episode end to next episode's first frame, next sources and CDN link prefetched | 3.3 s |
| Same, before the CDN link was warmed | 6.9 s |
| S1E1 file picked from a 10-episode pack | 62 min, 2.27 GB (the right episode) |

The gap between episodes is open + prepare of the next file. A second AVPlay object (`avplaystore.getPlayer()`) can prepare the
next episode in 4.2 s and swap in at 0.27 s, but the playing one then stops advancing and never recovers, so that route is
closed on this TV (`lessons.md`). The 3 s gap is the floor.

## Soak, cold start, suspend/restore

All on the reference TV with the series app (the heaviest screen: episode thumbnails).

| Check | Result |
| --- | --- |
| Browsing soak, about 31 minutes, 110 cycles of home walk, open detail, browse seasons and episodes, Back | JS heap 1.41 MB at start, 1.76 MB from cycle 55 on and flat for the remaining 55+ cycles; DOM stayed at 82 nodes and 19 images |
| Real process restart, cached snapshot present (3 runs) | first cards at 0.85 to 0.93 s |
| Fresh install, no cache | first cards at about 1.1 s (network catalogs) |
| In-process reload, cache cleared / cached | 0.45 s / 0.23 s (the webview's HTTP cache is warm, so not a cold number) |
| Hide a playing episode for 70 s, bring it back | page kept alive; AVPlay was paused at the same second (0:15), one OK resumed |
| Hide a prepared (READY) player for 90 s | still READY on return; OK reached the first frame in 0.64 s |
| Hide a playing episode for 5 min | still alive and paused at 0:40; one OK resumed |

Method notes:

- The soak blocks `/resolve/` calls in the page and turns prepare-ahead off, so browsing never adds torrents to the TorBox
  account. Playback itself was tested separately above.
- The soak stopped at 24 minutes when the `sdb` link to the TV dropped (the app itself was fine: uptime 46 min, same 82 nodes).
  After `sdb connect` and `sdb forward` a 7-minute top-up continued from the same state.
- "Hidden" was done by starting the launcher with `tz run`, then starting the app again. That is the same
  visibility change and restore path as Home then Smart Hub, but the system Home key was not pressed. The real Home key was then checked by hand on the TV (reported by the maintainer): while an episode played, Home, then back
  into the app and OK, and the picture returned.
- Heap is read after `HeapProfiler.collectGarbage`. Run it with
  `node ../tv-kit/scripts/cdp.mjs <port> soak <minutes>`.

## Glass lab

(The lab screen was removed in December 2026: the design workbench, `design.md`, shows the same three modes. The numbers
stand.)

One home screen in a floating translucent "glass" style (clock, segmented pill, weather panel, two tiles, a scrolling date strip
and a scrolling list of 10 cards whose focused card turns white), rendered three ways to choose how the glass UI is built. It
answers whether the DOM is enough or a WebGL framework (Lightning.js) is needed.

- `flat`: translucent fill and hairline only, no blur.
- `live`: `backdrop-filter: blur(26px) saturate(1.4)` on every glass surface (the TV supports it).
- `fake`: the wallpaper is blurred once at boot into a 480x270 canvas; each surface shows it behind itself, scaled x4 by the
  compositor and placed at the surface's own page position. Moving surfaces counter-move it with the same transition.

Same TV, three walks per mode, each a 48-key path through every area, starting on the first card after a reload:

```bash
node ../tv-kit/scripts/cdp.mjs <port> walk 250 Down,Down,Down,Down,Down,Down,Up,Up,Up,Up,Up,Left,Left,Left,Left,Right,Right,Right,Right,Right,Right,Right,Up,Right,Right,Right,Right,Right,Left,Left,Left,Left,Left,Up,Left,Left,Left,Left,Down,Down,Right,Up,Up,Down,Right,Right,Right,Right
```

| Mode | Median frame | p95 | Worst | Frames over 50 ms (of ~810) |
| --- | --- | --- | --- | --- |
| flat | 17 ms | 17 ms | 50-67 ms | 1-2 |
| live | 67 ms | 84 ms | 100-133 ms | 178-179 (of ~205) |
| fake | 17 ms | 33 ms | 50-83 ms | 0-1 |

- A live blur drops the whole screen to about 15 fps; the fake blur costs nothing over a flat fill. So the DOM stays, and the
  Lightning comparison was not built: it could only have matched the fake glass, at the cost of a rewrite.
- Soft outer shadows (`box-shadow: 0 18px 40px`) on the glass surfaces were the other cost: with them, flat and fake had 16-20
  frames over 50 ms per walk. Without them, and with the moving cards, chips and focus sheets on their own layers
  (`will-change`), 0-2.

## Glass Nest (launcher home and search)

The launcher built from the glass components, on the reference TV with the server running (8 apps, 2 reminders, 3 Continue
Watching entries), three walks of 36 keys through every home area and two of 26 keys through the search keyboard and results:

| Screen | Median frame | p95 | Worst | Frames over 50 ms |
| --- | --- | --- | --- | --- |
| Home | 17 ms | 17 ms | 33-50 ms | 0 |
| Search ("dune", 24 results) | 17 ms | 17-33 ms | 50 ms | 0 |

The first walk after a launch had 5 long frames while artwork decoded the first time; later walks had none. JS 18.9 KB gzip.

### Ask Nest, glow and Daylight

The same home screen with the Ask Nest panel (the wave animating all the time), a row of 6+ poster results and the
artwork glow, server running, 36-key walks through the pill, chips, results, apps and reminders:

| Theme | Median frame | p95 | Worst | Frames over 50 ms |
| --- | --- | --- | --- | --- |
| Daylight (3 walks) | 17 ms | 33 ms | 33-34 ms | 0 |
| Night (3 walks) | 17 ms | 33 ms | 33 ms | 0 |

The first two walks after a launch had 3-4 frames over 50 ms while posters decoded and their colours were read the first
time; with the wave paused or the glow hidden those first walks had none, so neither costs anything once warm. The wave is
three SVG ribbons drawn once and moved by transform (translate and a flipping scaleY). JS 30 KB gzip.

### Room microphone (Ask Nest by voice)

The same home screen on the reference TV with a Jabra Speak 510 on USB (`docs/launcher.md`, "Room microphone"), default
`cdp.mjs walk` after a reload and one warm-up walk. "Mic open" means the mic key was pressed and the clip ended with
no speech, which leaves the stream open for the next ask (no Web Audio graph is running then):

| State (3 walks each) | Median frame | p95 | Worst | Frames over 50 ms |
| --- | --- | --- | --- | --- |
| Mic never opened | 17 ms | 17 ms | 33-50 ms | 0 |
| Mic open | 17 ms | 17-33 ms | 50-67 ms | 0-1 |

Keeping the microphone open costs nothing measurable. The first walk with eleven new poster results in the row had 7
frames over 50 ms while they decoded, as in the Ask Nest walks above.

### SmartThings polling

Nest's home with SmartThings straight from the TV (`docs/smartthings.md`): one `GET /devices?includeStatus=true` every
15 s (10 devices plus the phone, vacuum and light sensor), default `cdp.mjs walk` after a warm-up walk:

| State (3 walks) | Median frame | p95 | Worst | Frames over 50 ms |
| --- | --- | --- | --- | --- |
| Polling on | 17 ms | 17 ms | 17-34 ms | 0 |

## Glass catalog home (Cinema, Shows, Anime)

The catalog home in glass, "top shelf" style: the focused title's backdrop fills the page after focus rests 0.6 s, a
frosted info panel describes it, and poster rows scroll underneath. Cinema on the reference TV, with prepare-ahead off and
the default `cdp.mjs walk` path (22 keys through Continue Watching, the saga cards and a timeline row):

| Walk | Median frame | p95 | Frames over 50 ms |
| --- | --- | --- | --- |
| 250 ms per key (backdrop rarely changes) | 17 ms | 33 ms | 4-7 of ~355 after the first walk |
| 800 ms per key (backdrop changes nearly every key) | 17 ms | 17-33 ms | 6-9 of ~1040 after the first walk |
| Rest on a title (backdrop swap and frost arrive) | 17 ms | 17 ms | 0 |
| Same home with the backdrop hidden | 17 ms | 17 ms | 1-2 |

The first walk after a launch had 13-14 while posters and art loaded. What it took to get here, in order of effect:

- The backdrop as an image in the root layer was re-scaled on every repaint (16 frames over 50 ms). On its own layer,
  decoded before it is shown, with the faded-out copy removed: the numbers above.
- Swapping the frost re-rasterized every glass layer at page scale. It now waits until focus has rested 1.2 s after the
  backdrop swap, and the saga cards in the rows have no frost (they sit over the darkest part of the shade).
- The remaining 3-4 extra long frames per fast walk, against a home with no backdrop, are the cost of compositing a
  full-page image under moving rows. Cropping it to the top 700 px did not change that.

JS 35.6 KB gzip per catalog app (39.6 KB before: the Frame dashboard went to Secretary Nest).

## Glass detail page and saga timeline

Same rules as the home (`catalog-kit/src/ui/art.tsx`): the art on its own layer, decoded first, frost only once focus
rests; the sources sheet is smoked glass and its rows carry no frost. Cinema on the reference TV, prepare-ahead off,
arrow keys only:

| Screen and walk | Median frame | p95 | Frames over 50 ms |
| --- | --- | --- | --- |
| Series detail (Breaking Bad), 30 keys through actions, seasons and episodes, 250 ms | 17 ms | 17-33 ms | 0 after the first walk (5 while stills loaded) |
| Saga timeline (The Matrix), 24 keys through steps, actions and the order pill, 250 ms | 17 ms | 33 ms | 0-3 |
| Same, 800 ms per key (the backdrop follows every step) | 17 ms | 33 ms | 9 |

The slow timeline walk pays the same full-page art cost as the home's slow walk.

## Glass Hub (search and settings)

The in-app Hub in the same glass as Secretary Nest's search: a three-row keyboard, recent-search chips, poster rails
and settings rows. Cinema on the reference TV, arrow keys only:

| Walk | Median frame | p95 | Frames over 50 ms |
| --- | --- | --- | --- |
| Search keyboard and recent chips, 27 keys, 250 ms | 17 ms | 33 ms | 1 |
| "dune" results and Continue Watching rails, 18 keys, 250 ms | 17 ms | 33-50 ms | 0 on the first walk, 7 on the second while more posters loaded |
| Sources sheet with 109 real sources, 30 keys | 17 ms | 33 ms | 2 |

The sources sheet renders only the rows around the focused one (12 of 109 in the page); before that every row was its
own compositor layer. `catalog-kit/src/style.css` went from 1,890 to 181 lines, leaving only the player and the base
styles in the old look at that point. The player moved to glass next ("Glass player" below), and `style.css` now holds
only the base styles. JS 35.2 KB gzip per catalog app.

## Glass player

While the stream prepares: the title's art and a frosted panel (status, source badges, an accent bar). Over the video
the page is transparent, so the controls are smoked glass with no frost, and their progress bar moves by transform.
The Matrix resumed through debrid on the reference TV (cinema dimming and progress sync blocked for the test):

- Playing at 57:32; the home and detail pages hidden, the page background transparent, so the video shows.
- Controls up and fading with six seeks back, 13 s: median 17 ms, p95 17 ms, 7 frames over 50 ms. One of them was a
  16 s gap: `seekBy` calls AVPlay's synchronous `seekTo`, which blocks the page until a remote 4K stream has
  re-buffered (unchanged since the first commit). The controls themselves added no long frames.

## Player over the catalog (AVPlay object)

Every start showed the loading card, then the catalog again with the film's sound. `cdp.mjs layers` during playback on the
reference TV: only `.ply-osd`, `.player`, body and html at five points, all transparent, home `visibility: hidden`. The DOM
was not covering the video; the page had no `<object type="application/avplayer">`. With the object mounted at the app
root: Dune from the home (auto play) reached the first frame in 5.9 s with a resume seek, Nest and back left it paused at
the same spot and OK played on. Movies, Series and Anime redeployed. The maintainer confirmed by eye that the picture now shows.

## Play on partial results (slow test repository)

Only the slow test repository on (providers answering after 0.3, 4 and 12 s), Play pressed about 0.9 s after the
detail page opened, time from the press to the autoplay decision on the reference TV:

| Start playing after | Decided after Play | Source |
| --- | --- | --- |
| Instantly | 0.2 s | the 0.3 s provider's 1080p |
| 3 s | 2.4 s (3.2 s into the search) | the same 1080p, the best so far |
| 5 s, 10 s | 3.4 s (4.2 s into the search) | the 4 s provider's 4K: nothing later can beat it |
| Every provider | 11.5 s | the first 4K, once the 12 s provider answered |

The sources sheet open while results stream in: 17 ms median frame, no frame over 50 ms on the second walk.

## Sources sheet grouped by quality

The Matrix Resurrections, 28 sources, the grouped sheet open, three 30-key walks on the reference TV, after making the
detail page rank its sources once per change instead of once per key press:

| Walk | Median | Frames over 50 ms |
| --- | --- | --- |
| 1 | 17 ms | 7 |
| 2 | 17 ms | 3 |
| 3 | 17 ms | 2 |

Before that change, both the grouped list and the providers' flat order had 4 to 7 frames over 50 ms on every walk.
On each key press the page re-ranked every source, read the source memory from storage, and read the failure memory
once per source.

With the filter chips added (same title, sheet open, three walks): 17 ms median, and 4, 1 and 1 frames over 50 ms.

## Next episode with the lookup moved before the card

Better Call Saul S1E1 → S1E2 through the Up next countdown: 10.4 s to the next frame when the sources were looked up at
playback start (expired by the end), 4.4 s when they are looked up about 90 s before the card. The current player is
released first (one decoder), so the next one cannot be prepared ahead; the rest is open, prepare and start.

## The island, and Home now

Home walks on the reference TV (22 keys, 250 ms), two each:

| Home | Frames over 50 ms |
| --- | --- |
| Island mounted, no message | 6, 4 |
| Island hidden | 7, 6 |
| Three island messages playing | 12, 8 |

The island itself adds nothing at rest and about 3 to 5 slow frames per walk while its messages animate. Home is at 4
to 7 even without it, against 0 to 2 recorded earlier for the glass home.

Traced in the final checks: it is not a regression from the Legacy port. The same walk on the build before it (`827966a`)
gave 11, 3, 5 and 3 frames over 50 ms, against 16, 6 and 5 on the current build. Turning plugin searches off, or
removing the AVPlay object, did not change the current numbers (6, 4, 5 and 5, 6, 4). The earlier 0 to 2 was measured
with other home rows (no Collections & Timelines row) and on another day: Home's long frames come from what it draws,
which is for its own look. JS is 55.5 KB gzip per catalog app, up from about 35 KB before the Legacy port, inside the 300 KB budget.

## Seeking during playback (AVPlay)

Cinema on the reference TV, The Matrix resumed at 57:32 from debrid (4K DV/HDR WEB-DL MP4, cached), six Left presses
(10 s each) 900 ms apart, with `/domotics` and `/resume` blocked through the inspector's Fetch domain:

```bash
node ../tv-kit/scripts/cdp.mjs <port> walk 900 Left,Left,Left,Left,Left,Left
```

| Build | Median frame | Worst frame | Frames over 50 ms |
| --- | --- | --- | --- |
| Before: `seekTo(ms)` on the prepared stream | 17 ms | 16 s | not recorded |
| `seekTo(ms, ok, err)`, presses coalesced | 17 ms | 21 s | 5 of 251 |
| Reopen at the target (`seekTo` in IDLE, then `prepareAsync`) | 17 ms | 433 ms | 1 of 305 |

- Every way of seeking a prepared stream blocks the page for the whole re-buffer, not only the plain `seekTo(ms)`.
  Single 20-30 s seeks, timed inside the call: `seekTo(ms, ok, err)` 2-34 s, `jumpBackward(ms, ok, err)` 12 s, the same
  while paused 3-29 s, and with `PLAYER_BUFFER_FOR_RESUME` at 1 s instead of 5 s 3-26 s. The callbacks fire 0.1-3 s after
  the call has already returned.
- `seekTo` in IDLE returns in about 5 ms and `prepareAsync` then starts there, off the page thread (4.5-4.9 s to the next
  first frame). So a seek closes the source and reopens it at the target. The one long frame is the decoder teardown
  (`stop()` 350-420 ms, `close()` alone on a playing stream 320 ms; pausing first does not help).
- Presses are coalesced: the reopen starts 350 ms after the last press, presses during a reopen only move the target,
  and the shown time holds the target meanwhile. In the walk above playback came back at 56:41 for a 56:44 target (the
  previous keyframe), about 5 s after the last press.
- The resume point uses the same IDLE seek, so prepare-ahead prepares at the resume point: OK to first frame 0.38 s at
  57:28, with no seek after play.

## Live wave and the Nest relayout (2026-11-01)

The wave now follows the room microphone and spoken replies (`setWaveLevel`, docs/launcher.md "Ask Nest"): each
ribbon's `scaleY` is written straight to the DOM every frame while a voice is live, with no Preact render and no
transition. The home screen also gained the weather and clock header, a forecast sheet, a Recent row of glass cards and
answer posters on the right. Reference TV, Night theme, no server (Ask Nest answering on the TV), after one warm-up
walk. "Live" drives the wave like a voice: `__sectv.wave()` with a random level every 93 ms, the microphone's frame rate.

| Walk (3 each) | Median frame | p95 | Worst | Frames over 50 ms |
| --- | --- | --- | --- | --- |
| Default walk, wave idle | 17 ms | 17 ms | 33 ms | 0 |
| Default walk, wave live | 17 ms | 17 ms | 33-50 ms | 0-1 |
| 26 keys through the chips and 6 answer posters on the right | 17 ms | 17 ms | 33 ms | 0 |
| 20 keys through the Recent row (3 answer cards) | 17 ms | 17 ms | 33-50 ms | 0 |

**The ball that opens into bars** (January 2027) took the ribbons' place: one layer to each of 15 bars, and none while it is
closed. On an Nvidia Shield (Android 11, WebView 159), listening through the remote with a made-up voice on the bars, 5.3 s:
median and p95 17 ms, 2 of 319 frames over 50 ms (worst 167 ms; when they fell was not recorded). Not measured on a Samsung
TV or a Chromecast HD yet. What follows is about the ribbons.

The live wave costs nothing measurable: six ribbon layers, three of them at opacity 0, moved by transform. Ten walks in
a row with the wave live kept the heap at 3-4 MB and the page at 146 elements. The first walk after a launch had 3
frames over 50 ms (worst 117 ms) while the app icons decoded, as before. Asks on the TV took 0.3 s (weather, a
reminder), 0.6 s (a comedy, catalogs from the TV) and 1 s (a Gemini briefing, called from the TV). JS 47 KB gzip.

## Voice

The long frames from the spoken test in docs/launcher.md ("Checking a TV": 21 of about 11,000 over 50 ms, worst
333 ms), found by logging every frame over 50 ms next to what Nest was doing, on the reference TV. Spoken replies were
played from a 6 s test WAV through the real playback (`__sectv.play`), since the speech model's free quota had run out.

| Step | Before | After |
| --- | --- | --- |
| Start a recording | 67-133 ms each time (a new AudioContext) | 117 ms the first time only; the context is kept and suspended between clips |
| End a recording | 67 ms (closing the context) | none |
| Start a spoken reply | about 120 ms measured, plus the base64 round trip: Gemini's audio was encoded to a data: URL and decoded again (35 ms), the envelope (21 ms), an `<audio>` on a 300 KB data: URL (64 ms) | one 67 ms frame: the bytes go to a Blob URL, and a server's data: URL is decoded by `fetch()` |
| An answer appears | 83 + 83 ms on the first, 50-67 ms later | one 50-67 ms frame; the Recent row takes the new card once Nest is idle again (at most one 50 ms frame then) |

What is left is repainting the Ask panel's text when an answer lands and the one-off audio context. Neither shows
in a walk, where the screen holds still.

Gemini's free tier allows only a few spoken replies a minute, and the pro speech model none: both fallback models
answer 429 once that is used, so a reply has no voice (the text still shows). The flash speech model took 2.5 s for a
sentence when it answered.

## Concept layout: content cards (2026-11-02)

Nest's home relaid out after the concept: the assistant on the wallpaper, a row of content cards (a tall poster, two
stacked backdrops, a 3×2 grid of covers, the Home card, reminders, apps) and a quiet header. Reference TV, Night theme,
signed in to Nuvio (real Continue Watching), default `cdp.mjs walk` from the first card and a 27-key walk through the
grid, the Home buttons and the reminders, after a warm-up walk:

| Walk (2-3 each) | Median frame | p95 | Worst | Frames over 50 ms |
| --- | --- | --- | --- | --- |
| Default walk across the row | 17 ms | 17 ms | 17-33 ms | 0 |
| Grid, Home and Reminders | 17 ms | 17 ms | 33 ms | 0 |
| Same, glow hidden / artwork hidden / wave hidden | 17 ms | 17 ms | 17-33 ms | 0 |

The cards cost no more than the old dashboard: hiding the glow, the artwork or the wave changed nothing.

Not settled yet: opening the profile menu and the forecast for the first time showed 1-6 frames over 50 ms (worst
267 ms, likely the forecast's glyph masks rasterising and the new glass mounting), and walks with the wave live gave
p95 33 ms. Both came from a later stretch where every walk, the idle ones included, ran slower (about 280 frames
instead of 360 for the same walk) and Nest kept dropping to the background with nothing open. That looks like the TV
going idle after hours without a real remote press, so those runs need repeating in daytime use.

### Card focus and the resting orb (2026-11-02)

Left and Right now move between whole cards (a ring faded in on its own layer), OK goes inside, and the wave rests as an
orb that breathes by transform. Reference TV, 20-key walks across the cards and 25-key walks in and out of them:

| Walk (3 each) | Median frame | p95 | Worst | Frames over 50 ms |
| --- | --- | --- | --- | --- |
| Across the cards | 17 ms | 33 ms | 33-50 ms | 0 |
| In and out of the cards | 17 ms | 33 ms | 33-83 ms | 0-2 |
| Across, orb still | 17 ms | 33 ms | 33-50 ms | 0 |
| Across, hidden ribbons paused | 17 ms | 33 ms | 33-83 ms | 0-2 |

The orb costs nothing measurable: still or breathing, the same walk gave 288-325 frames from run to run, about 60 fps.
The ribbons, hidden at rest, now pause there too. p95 sat at 33 ms for every variant in this stretch, the orb still
included, so it is the TV's state that day rather than the cards; it is worth comparing against a fresh baseline.

The assistant now scrolls off with the row (one transform and opacity on its own layer, in step with the row) and all the
cards are drawn: the same 20-key walk across the cards gave 290-294 frames, nothing over 50 ms, as before.

### Sofa size, opening cards and card styles (2026-11-19)

Nest's home a quarter bigger (cards 540px tall, text 24-44px), media cards that open in place into a row of up to 8
titles (the cards after it slide by transform, the others fade to 35%, the titles rise in 30 ms apart), and the long-OK
style menu. Reference TV, real data (Nuvio profile, 8 films, server offline), three walks each at 300-400 ms a key:

| Walk | Median frame | p95 | Worst | Frames over 50 ms |
| --- | --- | --- | --- | --- |
| Home row, default 22-key path | 17 ms | 33 ms | 34-83 ms | 0-2 (of ~350) |
| Open Cinema, all 8 + Open, fold; open Shows and Anime, fold (23 keys) | 17 ms | 33 ms | 67-100 ms | 1-4 (of ~430) |

The few long frames in the second walk are most likely the opens decoding the titles' art the first time (not traced
frame by frame); the medians match the home row's. The page is 1920x1080 at devicePixelRatio 1 on this TV.

Same day, after the opened card's titles grew to 280x420 with a three-line synopsis under the focused one: the open/fold
walk (24 keys, two runs) gave 17 ms median, 33 ms p95, 83 ms worst and 4-6 frames over 50 ms of ~490.

### Defocusing the cards for the assistant (2026-11-20)

Focusing Ask Assistant dims the cards to 40 % and blurs them (`filter: blur(14px)` on one 1920x1080 layer, switched on
once; only the opacity transitions), while the line rises to the middle by transform. Frame gaps measured with
requestAnimationFrame on the reference TV over Down and Back, three cycles: 2-3 frames over 50 ms in each direction and
83-106 ms worst (the very first switch after launch showed 561 ms, the blur's first raster). Opacity alone had no
frame over 50 ms; blur radii of 3 and 6 px cost as many slow frames as 14 px, so the radius is not the lever. If the
switch ever reads as a stutter, drop the `filter` line in `.nest-stage.is-away` and keep the dim.

## Metallic sheen (Nest, `cdp.mjs walk`, 2026-11-20)

Three transform-only bands sliding under the glass (`sheen.tsx`), plus the brushed-metal bitmap and the poster-colour crossfade (2.6 s).
Default Nest walk, two runs each (the first run after a launch also loads art):

| Shimmer | frames | median | p95 | max | over 50 ms |
| --- | --- | --- | --- | --- | --- |
| on | 380 / 420 | 17 / 17 | 33 / 17 | 117 / 50 | 7 / 2 |
| off | 399 / 406 | 17 / 17 | 33 / 17 | 100 / 50 | 1 / 0 |

Within the +2 long frames per walk allowed in the plan; the bands pause while keys are pressed. Not yet measured: a long idle soak with the bands running.

### Poster colour, second pass (Nest, 2026-11-20)

First version redrew the wallpaper and its frost for every poster colour and set the focus colour on the page root. Both were slow:
the wallpaper redraw re-rasterizes every glass layer (flicker), and **a custom property changed on the root restyled all ~310
elements, about 55 ms on the TV, against about 8 ms for one element**. Now the wallpaper is drawn once per theme, the poster's colour is a
small picture of corner lights crossfaded over it (`tint.tsx`, opacity only), the focus colour is set on the focused elements only
(`ring.ts`), and the sheen bands are pre-leaned sprites that slide by translate alone and never restart.

Default walk, over-50 ms frames per run (3-4 runs, first includes art loading):

| Build | over 50 ms |
| --- | --- |
| Poster colour off, shimmer off | 3 / 1 / 0 |
| First version, poster colour on | 14 / 6 / 5 |
| Second pass, poster colour on | 8 / 1 / 3 |
| Second pass, poster colour and shimmer on | 20 / 9 / 7 / 3 |

Shimmer still costs a few long frames at the start of a walk; it is a switch in the Lights panel.

## Continue watching and Detail (2026-11-20)

Cinema on the Samsung TV after the synopsis fallback, Continue text and Back-to-Home changes. Warm walks gave 17 ms
median, 33 ms p95 and 5-7 frames over 50 ms of ~400, the same as the earlier catalog walks. A walk right after a
cold start was slower (p95 67 ms, 19 over 50 ms, with first cards at 5.5 s), so measure the second walk. A resumed
Heat showed its synopsis, runtime, genres and resume bar inside the Detail panel. On Home the info panel cuts the
synopsis at two lines with an explicit `max-height`: the TV's engine draws a sliver of a third line when `-webkit-line-clamp`
sits in a flex item that is taller than the clamp.

> Sections before 2026-11-20 measured the separate Cinema, Shows and Anime apps, retired since. Their numbers stay as
> history; compare new work inside Secretary, against `main` deployed the same way.

## Player options menu and captions (2026-11-24)

On the reference TV (Shows app, a 55 min HEVC episode): Up opens the menu over playing video, Audio lists the file's
tracks, Picture cycles Fit, Fill and Stretch without interrupting playback, Info shows the file name. Page-drawn captions
from a 400-cue file: 250 ms ticks held steady (max 252 ms, no long task) over 30 s, and 396 ms with 2 long tasks while a
+120 s seek reopened the source. Frame gaps from `cdp.mjs walk` with the menu open are not recorded yet. Bundle: Shows'
JS gzip went from 107.6 KB to 109.5 KB with the menu and the subtitle reader (limit 300 KB).

### Options menu geometry, measured on the TV (2026-11-24, `cdp.mjs eval`, Shows)

- **A rows-run-off-the-panel bug.** `.sg-glass > :not(.sg-frost)` (glass.css) sets every child of a glass surface to
  `position: relative`, which beat the menu's lone `.pm-head` / `.pm-row` classes. The head and rows then stacked in flow
  with their `top` offsets added on, so the pitch was 128 px instead of 68: on the Subtitles page row 5 sat at y 748 and
  row 8 at y 1132, off a 1080 px screen and 460 px below the panel's own bottom. The selectors now name the parent
  (`.pm > .pm-row`); after the fix 8 rows run y 164 to 700 inside a 672 px panel, and the head is 560 px wide as designed.
- Still open from the read-through: `.pm-label` is `display: flex`, so a long label is cut without an ellipsis (a 837 px
  label in a 536 px box); the Info page's File value shows 276 of 634 px. A 26-character title (`Subtitles · could not load`)
  fits one line at 40 px, so the wrapping feared for it does not happen.
- **Frames.** `cdp.mjs walk` with the Subtitles list open (32 Down/Up presses, 250 ms apart): median 17 ms, p95 17 ms,
  max 17 ms, 0 frames over 50 ms; an idle 8 s baseline is the same. Moving the focus row's background costs nothing
  measurable here.
- **Playback speed.** `webapis.avplay.setSpeed(2)` plays at 2.00x on a progressive HEVC file with no re-buffering;
  `setSpeed(0.5)` is accepted without an error but plays at 1.00x, so only whole multiples are available.

## Smooth rows, a single Detail reveal and fading art (Secretary, 2026-11-24)

Measured in Secretary (`packages/launcher`, catalog embedded) on the Samsung TV, against `main` deployed the same way
in a worktree. The walk is Nest's opened Cinema card: `cdp.mjs walk 250
Right,Right,Right,Right,Down,Right,Right,Right,Down,Left,Left,Left,Up,Left,Left,Up,Right,Right,Right,Down,Left,Left`, four
times in a row.

| Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- |
| `main` | 33 ms | 83-150 ms | 50, 61, 54, 23 | 5-7 MB |
| this change | 33 ms | 83-150 ms | 53, 58, 47, 32 | 8-12 MB |

The same within noise: the tile art fading in (`img.sg-fade`, its own layer), the frost cross-fade and the rows that no
longer rise again cost nothing measurable there. The heap is a few MB higher; watch it in the next soak.

- **Catalog Home inside Secretary** (Browse all on a card's end bar): warm walks gave 17-33 ms median, p95 50-67 ms,
  7-26 frames over 50 ms. The row above the focused one now stays mounted (four rows, not three) and each row keeps
  the column it was left at (`tv-kit` `rowColumn`). The figures drift with how long the TV has been browsing, so
  compare builds side by side, not with older sections.
- **Detail reveal**: opening a show, the page mounted at 0.84 s (after its details), the art's frost was in at 1.05 s,
  and the veil lifted at 1.96 s and was gone at 2.6 s. There was no frost swap after the veil, and the page opened on
  the up-next episode with its watched episodes ticked from the Nuvio history.
- **Nest's opened card** ends on its own bar, and rows under the picks no longer replay `nestRise` when they mount.

## Screen review round: one header, restyled catalog screens, one search, Settings (Secretary, 2026-11-25)

PRs #16 to #23 (anime rule, shared header and glass pieces, catalog home, lights, title pages, opened cards, one
search, Settings), measured together on the Samsung TV inside Secretary at `9bbf610`, against `2093685` (`main` before
the round) deployed the same way from a worktree. Same walk as the section above: Nest's opened Cinema card, `cdp.mjs
walk 250 Right,Right,Right,Right,Down,Right,Right,Right,Down,Left,Left,Left,Up,Left,Left,Up,Right,Right,Right,Down,Left,Left`,
four times in a row right after opening the card.

| Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- |
| `2093685` | 33 ms | 117-150 ms | 64, 63, 53, 34 | 4-10 MB |
| `9bbf610` | 33 ms | 83-117 ms | 47, 51, 41, 33 | 5-6 MB |

No regression: slightly fewer long frames and a steadier heap, within the run-to-run spread noted above. The opened card
now draws fewer slivers and a shorter peek of the next row, which likely accounts for part of it.

- **Budget**: Secretary's JS grew from 155.2 KB to 162.5 KB gzip over the round (shared header, one search with the
  phone keyboard, Recommend me, Settings categories and switches). `budget.json` was raised from 160 KB to 168 KB.
- **Settings** (header settings button from a title page, then Left and Right across the categories and Down and Up
  through Apps): `cdp.mjs walk 250
  Left,Left,Left,Right,Right,Right,Down,Down,Down,Down,Down,Down,Up,Up,Up,Up,Up,Up,Right,Left,Left,Right`, three runs:
  17 ms median, 33 ms p95, 0-2 frames over 50 ms of ~390, heap 6-11 MB. The windowed list and the tabs cost nothing
  measurable.
- **Title page header**: on a film page only the clock shows; Up from the buttons brings back the full header and the
  remote moves along it to Settings.

### Type, accent and the one header (wave 1 A, 2026-11-25, not yet measured)

Not deployed: measured at integration. What changed for frames:

- **The poster-tinted focus ring is gone** (`ring.ts`, `useFocusRing`): it set three custom properties on every focused
  element after every render. Focus now takes the one accent from `:root`, set only when the setting changes. Expect the
  same or slightly fewer long frames on the opened-card walk. (Brought back the same day, below: it was not meant to go.)
- **The header clock no longer moves**: collapsing fades the person and buttons only (opacity), with no transform on the
  clock.
- **A bundled font** (Space Grotesk, 22 KB woff2, `font-display: swap`): check the first frame and that the boot splash
  does not wait on it.
- **Larger type** everywhere (eight steps, `--sg-t-*`): more glyph raster on text changes. Walk the opened Cinema card,
  Settings and a title page, and compare with `main` as above. Also walk once with `data-sg-text="large"` and
  `data-sg-type="bold"` on `<html>` (`cdp.mjs eval`).

### Title pages and the catalog home hero (wave 2 E, 2026-11-25, not yet measured)

Not deployed: measured at integration. What changed for frames:

- **No frosted panel on title pages.** The caption (logo, lines, buttons) sits straight on the art, so the page has
  one glass surface fewer to re-rasterize when its frost lands.
- **The readable copy replaces the shade.** Each backdrop layer (`art.tsx` `HeroLayers`) now holds the art and, over
  it, a 480x270 darkened, softened copy of that art (`lib/hero.ts` `readableFor`, painted once per backdrop) or the
  shade. That is one full-page layer per backdrop instead of the art plus a separate shade layer. The copy is made
  before the swap, so a backdrop swap costs one extra small canvas paint and PNG encode (catalog home: after the
  0.6 s dwell, while nothing moves).
- **Logos** (`useLogo`): decoded before they are shown; on the catalog home looked up after the dwell, then faded in
  (opacity, own layer). A title page waits for its logo under the veil (capped at 0.9 s like the art).
- **Spoilers**: Blur shows each synopsis as a small pre-blurred PNG (`ui/stillblur.ts` `blurredText`, cached per text),
  never a CSS filter; Hide shows no still at all.

Walk inside Secretary, against `main` deployed the same way:

- A show page (Shows card, OK on a title): `cdp.mjs walk 250 Right,Right,Right,Right,Left,Left,Up,Right,Left,Down,Right,Right,Up,Up,Down,Down`
  (episodes, seasons, actions), once with spoilers Off, once on Blur.
- A film page with "More like this": `cdp.mjs walk 250 Right,Right,Right,Left,Left,Left,Down,Right,Right,Right,Up`.
- The catalog home (See all on the Cinema card): the opened-card walk above, at 250 ms and at 800 ms per key (the slow
  walk swaps the backdrop and its readable copy on nearly every key). Watch the heap: 8 readable copies are kept.

### Settings with previews, and Lights (wave 3 G, 2026-11-25, not yet measured)

Not deployed: measured at integration. What changed for frames:

- **Settings is a `PreviewList`.** The full-width rows (1760 px, one surface each, the windowed list moving by
  transform) became a 760 px list of compact lines and one fixed preview panel. Both panels are fixed, so their frost
  never swaps; the lines have no frost. The preview re-renders on every key (a few dozen nodes of flat fills, no
  images). The type style and text size previews set the type tokens on their own columns, so they restyle only
  inside the preview.
- **Animated previews**: Reduce motion (four cards pushing in by `transform`, their ring by `opacity`), the boot
  animation (transform and opacity) and the Lights effect previews (lamps by opacity, the shimmer band by transform),
  all on their own layers (`will-change`), looping while the line is focused. None moves under Reduce motion. Watch
  for long frames while one of them is on screen and nothing else moves.
- **Lights** has no outer panel any more: the effects `PreviewList` (two fixed surfaces) and one fixed surface for the
  routines and rooms, whose cards have no frost (they scroll). Before, the routine and light cards each carried a
  frost piece.
- JS 164.8 KB gzip of 168 KB (162.3 KB before).

Walk inside Secretary, against `main` deployed the same way:

- Settings (header settings button): `cdp.mjs walk 250
  Down,Down,Down,Down,Down,Down,Up,Up,Up,Up,Up,Up,Right,Right,Right,Right,Down,Down,Down,Down,Right,Left,Up,Up,Up,Up`
  (Watching's lines, then Appearance down to Reduce motion, flipping it on and off), once with Reduce motion off,
  once on, and once with `data-sg-text="large"`.
- Settings, Sources (many lines): `cdp.mjs walk 250 Right,Down,Down,Down,Down,Down,Down,Down,Down,Down,Down,Up,Up,Up,Up,Up`.
- Lights (header lights button): `cdp.mjs walk 250 Down,Down,Down,Down,Down,Right,Right,Right,Down,Down,Down,Down,Left,Left,Up,Up,Up,Up`
  (the effects, then routines and rooms). Then `soak` on the Lights panel with the Shimmer preview showing.


### Integration: the 25 Nov round measured on the TV (2026-11-25)

PRs #26 to #31 (search on the TV, artwork and metadata, type/accent/header, home immersion and opened cards, title
pages, Settings with previews and Lights) measured together on the Samsung TV inside Secretary at `c9b11d4`, against
`fdf6b92` (`main` before the round) deployed the same way from a worktree, one right after the other. Each walk at
250 ms per key, run right after reaching the screen.

| Walk | Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- | --- |
| Home cards (`Right,Right,Right,Left,Left,Left` twice, from the Assistant card), 3 runs | `fdf6b92` | 17 ms | 33-83 ms | 13, 3, 2 | 4-5 MB |
| | `c9b11d4` | 17-33 ms | 50-67 ms | 16, 6, 10 | 4 MB |
| Opened Cinema card (the walk in the sections above), 4 runs | `fdf6b92` | 17 ms | 50-83 ms | 41, 26, 29, 10 | 4-6 MB |
| | `c9b11d4` | 17 ms | 50-83 ms | 40, 31, 19, 16 | 5-7 MB |
| Show page (Shows card, OK on Continue watching; `Right,Right,Right,Right,Left,Left,Up,Right,Left,Down,Right,Right,Up,Up,Down,Down`), 3 runs | `fdf6b92` | 17 ms | 50-83 ms | 32, 6, 11 | 7-8 MB |
| | `c9b11d4` | 17 ms | 33-83 ms | 31, 7, 10 | 7-9 MB |
| Settings (header button; `Down`x6, `Up`x6, `Right,Right,Left,Left,Down,Down,Up,Up`), 3 runs | `fdf6b92` | 17 ms | 33 ms | 1, 1, 0 | 7 MB |
| | `c9b11d4` | 17 ms | 33 ms | 3, 3, 3 | 7 MB |

- **No regression on the opened card or the title page**: the same long frames within the run-to-run spread. The
  title page without its frosted panel costs the same as before.
- **Home**: the focus push-in adds a few long frames per walk (6-16 against 2-13), and the first walk after launch is
  the worst on both builds. One frame of 1033 ms in the third run on `c9b11d4`, not seen again; watch it on the next
  walk.
- **Settings**: 3 long frames per walk against 0-1, from the preview re-rendering on each key. Small, but steady.
  `Down` from the tabs does move focus into the list (corrected 26 Nov: an earlier note here said it did not), so
  this walk covers the list lines as well as the tabs.
- **Soak**: `cdp.mjs soak` presses header buttons (picture mode, sound), so a safer loop was used: from the Assistant
  card open Cinema, walk its rows, Back; open Shows, OK on a Continue watching tile, move on the title page, Back,
  Back; heap after a forced GC every 3 cycles, 12 minutes each.

| Build | heap after GC, start | after 12 min (27-30 cycles) | DOM at home |
| --- | --- | --- | --- |
| `fdf6b92` | 2.8 MB | 12.7 MB | 287 nodes, 23 images |
| `c9b11d4` | 6.5 MB | 12.6 MB | 285 nodes, 25 images |

  The cached artwork adds nothing measurable: both builds end at the same heap and the DOM stays flat. Both still creep
  up by about 0.1 MB per cycle at the end of 12 minutes; that was there before this round. A 30-minute soak should
  say whether it levels off.
- **Size**: the build deployed to the TV carries the owner's keys from `.env` and `.env.tizen`, which keeps code a
  build without keys drops (assistant, debrid, SmartThings) and adds the key strings. With keys Secretary's JS is
  **168.7 KB gzip**, over the 168 KB budget; without keys, as every PR of the round measured it, 164.8 KB. Before the
  round the deploy build was 162.5 KB. `budget.json` was raised from 168 KB to 172 KB for it.

### The poster-tinted focus ring, back (Secretary, 2026-11-25)

Wave 1 A removed `useFocusRing` along with the hard-coded accents, but the review only asked for one accent instead of
the violet, red and pink: the poster tint was meant to stay. It is back as it was (`glass/ring.ts`, focused elements
only, night with Poster colour on), and it now also tints the picked card's ring (`.nest-col-ring.is-on`), which it
never did before. Daylight, Poster colour off or no poster: the theme accent.

Measured on the Samsung TV inside Secretary at `ed32e55` (`main`) and this change, deployed the same way one right after
the other, 250 ms per key, 3 runs each.

| Walk | Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- | --- |
| Home cards (`Right,Right,Right,Left,Left,Left` twice, from the Assistant card) | `ed32e55` | 33 ms | 83 ms | 31, 24, 21 | 4-5 MB |
| | this change | 33 ms | 83-100 ms | 27, 29, 24 | 4-6 MB |
| Opened Cinema card (the walk in the sections above) | `ed32e55` | 17-33 ms | 67-133 ms | 26, 51, 44 | 5 MB |
| | this change | 17-33 ms | 83-150 ms | 23, 54, 46 | 5-7 MB |

The same within the run-to-run spread. One 350 ms frame in the second Cinema run, not seen in the others.

## The 26 Nov screen review (Secretary, 2026-11-26)

Measured on the Samsung TV inside Secretary, each change against `main` (`89fd594`) deployed the same way from a
worktree, one right after the other, 60 s after launch, 250 ms per key, 3 runs each.

### Home cards: covers that change, the logo once (A)

The folded media cards pick their covers on a turn (`card-covers.ts`) that moves on at launch, on return from the
catalog and every five minutes while no media card has focus, so nothing changes under the remote. The tiles' episode
line sits on a flat pill; the art is the Fanart.tv thumb (logo painted in) on 16:9 tiles or the textless backdrop
with the logo on other shapes, so no tile loads more than one picture.

| Walk | Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- | --- |
| Home cards (`Right,Right,Right,Left,Left,Left` twice, from the Assistant card) | `main` | 33 ms | 83 ms | 19, 22, 26 | 5-7 MB |
| | this change | 33 ms | 83-100 ms | 27, 25, 31, then 28, 23, 19 | 4-6 MB |

A few more long frames on the first walks, inside the spread the earlier sections show for this walk (the same
`main` gave 6-15 an hour before, and 21-31 on 25 Nov). The covers differ between the builds, so the pictures decoded
differ too; no setting or effect was changed. One 1.1 s frame in the sixth run, not seen in the other five.
### Title pages (B)

No frosted panel was added: the About panel is one smoked surface like the sources sheet, shown only while open. The
episode stills get a darkened copy under their titles (`stillblur.ts` `readableStill`, 480 x 270 JPEG, made once per
still and cached like the spoiler blur); the tile shows the plain still until it is made. The catalog home now shows
its first backdrop at once (from the decoded art when it was shown before), which also brings it back at once after
the search.

| Walk | Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- | --- |
| Show page (Shows card, OK on a pick; `Right,Right,Right,Right,Left,Left,Up,Right,Left,Down,Right,Right,Up,Up,Down,Down`) | `main` | 17 ms | 33-50 ms | 6, 10, 5 | 7-8 MB |
| | this change | 17 ms | 33-67 ms | 8, 15, 6 | 8-9 MB |
| Film page (Cinema card, OK on a pick; `Right,Right,Right,Left,Left,Left,Down,Right,Right,Right,Up`) | this change | 17 ms | 17-33 ms | 1, 1, 0 | 7-10 MB |

The show page is the same within the spread (spoilers were on Blur on this TV, so its unwatched episodes showed the
blurred still, not the readable copy). `main` was not walked on a film page tonight.


### Sources on intent (C)

A title page searched for sources as soon as it opened, and again for each episode focus rested on for 0.4 s: each
search starts a Worker per provider, with its fetches and parsing, and a search kept running in its Workers after the
page or episode was left (the page only stopped listening). Now (`ui/Detail.tsx`, `lib/streams.ts`, plugins
`runner.ts`):

- No search while browsing. Play, Restart, Watch together, Sources and OK on an episode ask for that title or episode.
- What Play would start (resume or up next) is searched once the page has rested 2 s, so Play stays instant. This
  follows prepare-ahead (`sectv.prepareAhead`), the one switch for work done before the viewer asks: off, nothing is
  searched until Play or Sources and no decoder is prepared.
- Finished searches are kept per episode for the visit (and in the stream client's cache).
- A search nobody waits for any more is stopped: its Workers are terminated and the providers not yet started never
  start. A search the player asked for (failover) runs to the end.

Measured inside Secretary on the TV with prepare-ahead off (as this TV is set), the build before this change (B) and
after, deployed one right after the other. A show page opened from Shows › Tonight's picks; Workers counted by wrapping
`window.Worker` over the inspector (one per provider call).

| | Build | Workers started | median | p95 | frames over 50 ms | heap |
| --- | --- | --- | --- | --- | --- | --- |
| Opening the page, then 10 s | before | 3 | | | | |
| | after | 0 | | | | |
| Episodes at 800 ms per key (`Right`x5, `Left`x5) | before | 15 | 17 ms | 67 ms | 30 | 11 MB |
| | after | 0 | 17 ms | 33 ms | 2 | 6 MB |
| Page walk at 250 ms (the show page walk above), 3 runs | before | 0 | 17 ms | 33 ms | 5, 5, 6 | 9-11 MB |
| | after | 0 | 17 ms | 33 ms | 1, 0, 1 | 6-8 MB |
| Sources pressed | after | 3 | | | | |

The slow episode walk is where the old way cost most: five searches, 30 long frames. The 2 s rest search was not
measured on the TV, since it needs prepare-ahead on, which also prepares the decoder with a real link.
### Mood and Settings › SmartThings (D)

The Lights panel's right side (routine and light cards over one fixed surface) is gone. Mood is one `PreviewList`
(two fixed surfaces, no frost swaps) whose preview is the effects' little room (opacity and transform only, still
under Reduce motion). Settings › SmartThings is Settings' own windowed list, its preview drawn by Secretary.

| Walk | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- |
| Mood (`Down`x4, `Up`x4, `Down,Down,Up,Up`), 3 runs | 17 ms | 17-33 ms | 1, 0, 0 | 4 MB |
| Settings › SmartThings (`Down`x10, `Up`x10), 3 runs | 17 ms | 33 ms | 3, 1, 0 | 5-6 MB |

No mood or light was switched on the TV while measuring (they act on the room). JS 169.0 KB gzip (the old panel and
its navigation are gone).
### The pause menu (review 26 Nov, E)

Paused, the player shows one flat smoked surface along the bottom (`ui/PauseMenu.tsx`, `GlassRoot mode="flat"`, no
frost, as the controls it replaces) with a row of tv-kit buttons that show focus by opacity and transform. It draws
only while paused, so playback frames are unchanged.

Measured on the Samsung TV with `main` at `d352c07` (all five groups of the review), a 21 min 1080p HEVC episode
resumed at 11:40 and paused with OK:

- **Layers** (`cdp.mjs layers`, AVPlay `PAUSED`): at every sampled point only `.ply-pause-root` (transparent) and, along
  the bottom, `.ply-pm` lie over the video plane; the page, `body` and `html.avplay` are transparent.
- **Walk** along the buttons with the menu up (`cdp.mjs walk 250 Right,Right,Right,Right,Right,Left,Left,Left,Left,Left`),
  3 runs: median 17 ms, p95 17 ms, max 17 ms, **0 frames over 50 ms**, heap 8 MB.
- The menu read `11:47 / 21:29 · 10 min left` with the release's badges; Next episode showed (a show with one after).
- **Subtitles** opened the options menu on its page and Back came back to the pause menu. **Audio** listed the file's
  one track. **Picture** stepped Fit, Fill, Stretch and back to Fit while paused. **Play** resumed (AVPlay `PLAYING`,
  the menu gone) and Back left the player cleanly (AVPlay `NONE`, back on the title page).
- The Subtitles page said "No installed addon has subtitles for this title", correctly: the one addon installed on this
  TV that lists the subtitles resource answers every request with an empty list (checked for this episode and for two
  well-known films and a show). Captions need an addon that actually serves subtitle files; the menu and the page-drawn
  captions then work as before.

Budget: the restored options menu and the pause menu bring the deploy build to 174.1 KB gzip; `budget.json` was raised
from 172 KB to 178 KB for it.

Budget, 27 Nov sprint: `main` reached 179.1 KB gzip, over the 178 KB limit, so every deploy stopped at
`check-budget.mjs`. `budget.json` was raised from 178 KB to 190 KB, to leave room for this sprint's fonts, image cache
and player work. Each sprint PR states how much it adds.

## Collection cards, art cache, skeletons and spoiler bands (sprint C, 2026-11-27)

Measured on the Samsung TV inside Secretary, this branch against `main` (`eeaa7c2`) deployed the same way from a
worktree, one right after the other, 50 s after launch, 250 ms per key, 3 runs each. The home's cards on this TV:
Assistant, Shows, Anime, Cinema, YouTube, Weather, one Nuvio collection (22 folders), Home, Reminders, Apps.

| Walk | Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- | --- |
| Home cards (`Right,Right,Right,Left,Left,Left` twice, from the Assistant card) | `main` | 33 ms | 83-100 ms | 28, 25, 24 | 4-5 MB |
| | this branch | 17-33 ms | 83-100 ms | 25, 28, 26 | 6-8 MB |
| Opened Shows card (`Right,Right,Right,Right,Down,Right,Right,Down,Left,Left,Up,Up,Right,Left`) | `main` | 33-50 ms | 117-167 ms | 44, 39, 37 | 4-6 MB |
| | this branch | 50 ms | 133-167 ms | 49, 48, 45 | 6-7 MB |
| | this branch, skeleton pulse off | 33 ms | 117-167 ms | 39, 45, 35 | 10-12 MB |
| | this branch, pulse on again | 33-50 ms | 117-133 ms | 44, 39, 40 | 10-15 MB |
| Show page (Shows card, OK on Continue watching; the walk in the sections above) | `main` | 17 ms | 33-50 ms | 8, 3, 3 | 7-12 MB |
| | this branch | 17 ms | 33-133 ms | 24, 3, 1 | 8-9 MB |
| Collection card opened (`Enter,Right,Right,Down,Right,Right,Down,Right,Left,Up,Up,Left`) | `main` (OK opens the catalog's folder page: not the same screen) | 33 ms | 100 ms | 25 | 7 MB |
| | this branch | 33-50 ms | 150-200 ms | 41, 36, 35 | 9-15 MB |

- **Home and the show page**: the same within the run-to-run spread. The show page's first run after launch is the
  worst on both builds (24 against 8 here); runs 2 and 3 match.
- **Opened Shows card**: a few more long frames on the first runs (45-49 against 37-44). It is not the skeleton: with
  its pulse switched off in the page the same walk gave 35-45, and with it back on 39-44, both inside `main`'s spread.
- **Collection card**: as heavy as an opened media card with landscape art (35-41 long frames). The first time a card
  is picked in a visit loads the catalog's chunk for the folder titles (`lib/folder-titles.ts`); that run is the worst
  (41) and holds the heap peak (14.6 MB), the next two settle at 9.5 MB.
- **First-load image timing** (from navigation to every folded tile's art in, `img.is-ready`, polled at 16 ms): `main`
  3.3 s at launch, 1.4-2.1 s on reloads; this branch 3.5 s at launch, 1.6-2.0 s on reloads. The same: the folded
  collection card shows more tiles (a 3×2 grid against 2×2).

### Art cache: measured, not wired in

`tv-kit/src/art-cache.ts` keeps the home's pictures as IndexedDB blobs (LRU 150, unit tested). Wired into Secretary it
was measured three ways and never beat `main`, because the TV's own HTTP cache already serves the home's pictures on a
second start:

| Variant | warm read at start | folded tiles from blobs | every folded tile in, reloads | `main`, reloads |
| --- | --- | --- | --- | --- |
| Full-size pictures (73 blobs, 5.9 MB), render after the read | 730-1120 ms | 8-13 of 13 | (floor of the poll) | 1.4-2.1 s |
| Shrunk to 480 px (99 blobs, 2.4 MB), 40 read, render after | 320-350 ms | 2-5 of 13 (the covers turn each start) | 1.9-2.2 s | |
| The same, 120 read, render after | 700-1150 ms | 9-14 of 14 | 2.3-3.1 s | |
| 40 read alongside the render, never awaited | 2.0-2.7 s (competes with the render) | 0 | 1.6-3.0 s | |

In the page, once Secretary is idle, IndexedDB is fast (open 3 ms, 80 reads 51 ms), so the cost is reading at start
while the bundle and the first render run; a timer cap does not help, the main thread is busy (`docs/lessons.md`,
timer starvation). Secretary therefore does not use it: `MediaTile` loads its art as before. The module stays for a
host where the HTTP cache does not hold (offline starts, an evicted cache). The Tizen filesystem was not tried: the
read was not the slow part.

- **Size**: this branch adds 1.5 KB gzip to Secretary's JS (184.1 KB on `main` without keys, 185.6 KB here); the
  deploy build with keys is 189.6 KB of the 190 KB budget. Wired in, the art cache cost another 1.2 KB.
### The mood strip and the picture mode (sprint 27 Nov, D)

OK on the header's lights button now opens a small strip of mood icons under it (`launcher/src/mood-strip.tsx`): one
frosted panel with the icons as their own unfrosted `IconButton`s beside it (no glass inside glass), focus by the
glass's own sheet (opacity), drawn only while open. The picture mode is read on the TV (`webapis.settings`, about 16 ms
a call), only on load, on `visibilitychange`/`focus`, every 30 s with the clock and at a press, never per frame.

Measured on the Samsung TV inside Secretary, `main` at `eeaa7c2` and this branch deployed the same way one after the
other, 250 ms per key, 3 runs each, from the home row:

| Walk | Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- | --- |
| Header (`Up`, `Right`x6, `Left`x6, `Down`) | `main` | 17 ms | 33-50 ms | 3, 3, 4 | 4-5 MB |
| | branch | 17 ms | 33-50 ms | 5, 5, 4 | 6-7 MB |
| Mood strip (`Up,Right,Right,Enter`, `Right`x4, `Left`x4, `Back,Down`) | branch | 17 ms | 33 ms | 5, 4, 4 | 4-5 MB |

The strip costs about what the header walk does; no mood was set while measuring (they act on the room).

Budget: the branch adds 3.3 KB gzip (187.7 KB on `main` at `eeaa7c2`, 191.0 KB with it, deploy build with the owner's
keys), 1 KB over the 190 KB `budget.json`, which this branch leaves for the sprint's integration to settle.
### Look and type, 27 Nov sprint B (2026-11-27)

Plumage accents, the Font setting (Oswald and Outfit beside Space Grotesk), tabs sized to their labels, list lines and
preview captions that fit at Large, the home's push-in in the Reduce motion preview, and Settings keeping its preview
between keys that do not change it (`HubOverlay` memoises `SettingPreview` on the line and the settings). Measured on
the Samsung TV inside Secretary, `207b41e` against `main` at `eeaa7c2` deployed the same way, at 250 ms per key. The
TV's own settings were in use: text size Large, the saved accent (Raptor Orange, which the branch maps to Burnt Orange).

| Walk | Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- | --- |
| Settings, Watching (header button; `Down`x6, `Up`x6, `Right,Right,Left,Left,Down,Down,Up,Up`), 3 runs | `main` | 17 ms | 33 ms | 5, 5, 2 | 5-8 MB |
| | branch | 17 ms | 33-50 ms | 10, 1, 4 | 6-7 MB |
| Settings, tabs only (`Right`x5 to Appearance, `Left`x5), 4 runs on main, 6 on the branch | `main` | 17 ms | 50-67 ms | 13, 3, 5, 6 | 5-8 MB |
| | branch | 17 ms | 50 ms | 6, 5, 9, 8, 6, 6 | 6 MB |
| Settings, Appearance (`Right`x5, `Down,Down,Up,Up`, `Left`x5), 4 runs each | `main` | 17 ms | 50 ms | 7, 6, 6, 6 | 5 MB |
| | branch | 17 ms | 50-67 ms | 12, 6, 8, 8 | 6-7 MB |
| Home cards from the Assistant card (`Right,Right,Right,Left,Left,Left` twice) | `main`, 3 runs | 33 ms | 83-100 ms | 24, 24, 25 | 6-8 MB |
| | branch, 7 runs | 33 ms | 83-150 ms | 31, 29, 19, 25, 28, 24, 23 | 6-9 MB |

- **Settings**: about one or two long frames more per walk on the branch, inside the spread between runs of the same
  build (main's Appearance walk gave 3-5 in an earlier set of runs the same afternoon). Every change of tab redraws the
  list and its preview on both builds; that is where these frames come from, not the tab row. Turning off the tabs'
  clip (`.sg-tab` `overflow: hidden`, live on the TV) changed nothing (5-9). The tabs measure their labels once per
  set of labels and type, never on a key.
- **Preview memo**: on `main` the 25 Nov integration measured 3 long frames per Watching walk from the preview
  redrawing on every key; here the branch gives 1 and 4 after the first walk. Not a clear win at this walk's size.
- **Home**: the same within the spread (median 25 against 24). One frame of 1050 ms in one branch run, as the 25 Nov
  integration saw once on its build; not seen again in the next four runs.
- **Fonts**: only the face in use is fetched; with Grotesk, the default, nothing new loads. Not measured with
  Condensed or Geometric picked.
- Not measured: Reduce motion on, the Reduce motion preview looping by itself, Normal text size.

Budget: +0.8 KB JS gzip (vite build 184.1 → 184.9 KB; deploy build with the keys 188.1 → 189.0 KB of 190 KB) and
+65 KB in the package (the two woff2 files).
### Player and sources (27 Nov sprint, A)

The pause menu is now the whole screen: no box, a smoke layer of five flat bands at stepped opacities (no gradient),
the logo large at the top left, and the episode, facts, a short synopsis, the bar with "Ends at" and the buttons at the
bottom left (`ui/PauseMenu.tsx`). The pause menu's new Sources opens a sheet inside the player (`ui/PlayerSources.tsx`,
the title page's lines and chips on the player's smoked glass, only the rows around focus rendered).

Measured on the Samsung TV inside Secretary, `main` at `eeaa7c2` against this branch deployed the same way, a 21 min
1080p episode resumed from Continue watching and paused with OK, 3 runs each:

| Walk | `main` | branch |
| --- | --- | --- |
| Pause menu buttons (`walk 250 Right×5,Left×5`) | median 17 ms, p95 17 ms, 0 over 50 ms | median 17 ms, p95 17 ms, 0 over 50 ms |
| Pause and resume (`walk 700 Enter×6`, three pauses a walk), smoke mounted on pause | 0, 0, 0 over 50 ms (max 33 ms) | 2, 1, 2 over 50 ms (max 67 ms) |
| The same, smoke kept mounted while playing, faded in by opacity (what ships) | | 1, 1, 0 over 50 ms (max 67 ms) |
| Playback, 6 s recorded while playing (the invisible smoke layer above the video) | | 17 ms median, 0 over 50 ms, 2 runs |
| Sources sheet, 37 sources (`walk 250 Down×8,Up×8`) | | median 17 ms, p95 33 ms, 2, 0, 0 over 50 ms |

- Mounting a full-screen layer at the moment of the pause cost about one long frame per pause. The smoke is now
  mounted with the player's first frame at opacity 0 and only fades in, which halves that; the rest is the menu's own
  text appearing. Heap 7-10 MB throughout.
- The sheet's list came back in 1.6 s (`[perf] sources-list`, from the stream cache's search). Picking another source
  saved the place, stopped AVPlay and reopened the player on the pick at the same second (283 s); OK to first frame
  9.2 s for that source.
- Up next with a 15 s countdown: Cancel (Right, OK) hid the card, playback ran to the end, and Secretary went back to
  the title page with the next episode offered; nothing played by itself (`[upnext] cancelled`).
- A first run landed on another show whose remembered source was AV1 and failed to decode (`PIPELINE_ERROR_DECODE`):
  the same on `main`, unrelated to this branch.

Budget: the branch builds to 190.4 KB gzip against 187.7 KB for `main` at `eeaa7c2`, so it adds 2.7 KB and is 0.4 KB
over the 190 KB limit; the TV builds above were deployed with the limit raised locally, not committed.

Budget, 28 Nov assistant & conversation rework: after PR #43 (multi-turn follow-ups, Gemini JSON routing, library intents,
spoiler-safe title Q&A, taste recommendations, routines, due reminders and weather horizons) plus the full-screen
`ConversationOverlay` with inline recommendation tiles, page-tailored `AssistantDock`, Bluetooth hot-plug detection and
SmartThings TV sound routing (plus PRs #44-#49 merged from `main`), the deploy build is 206.8 KB gzip (`dist` 747.4 KB); `budget.json` was raised to 208 KB (`212992` bytes).

Budget, 28 Nov watched marks: the merge of that rework left `budget.json` at 205 KB (`209920`), under the 208 KB its note
gives, so `main` fails its own check. With caught-up ticks and season marking (well under 1 KB) the deploy build is
207.7 KB. The limit is now 215 KB (`220160`), which also leaves room for wave 2's profile page and friends; French
strings are to load only when French is chosen.


### Assistant dock and full-screen conversation (28 Nov 2026, GU43DU7199UXZG)

Measured on the Samsung TV (`GU43DU7199UXZG`, Tizen 9) with `main` (`eeaa7c2`) and this branch deployed in place one
right after the other (`cdp.mjs walk` at 250 ms per key, 3 runs each):

| Walk | Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- | --- |
| Home default walk (`cdp.mjs walk`), 3 runs | `main` | 33 ms | 83-100 ms | 39, 40, 33 | 6.7-8.1 MB |
| | this change | 17-33 ms | 83 ms | 40, 48, 42 | 4.4-4.7 MB |
| Full-screen `ConversationOverlay` (`Right`x2, `Left`x2, `Down`, `Right`x2, `Left`, `Down`, `Right`, `Left`, `Up`x2 across inline posters, chips and controls), 3 runs | this change | 33 ms | 50-67 ms | 29, 9, 20 | 5.0-5.9 MB |

Boot ready time (`[boot] ready`) was 1.57-2.24 s (against 2.25 s on `main`), and `.nest-stage.is-away` dims by opacity
only (the old `filter: blur(14px)` is gone). Auto-listen waits 180 ms of focus rest before opening Web Audio so walking
across the dock never opens the microphone mid-walk.

## Secretary as the home (2026-12-24, Chromecast HD)

A home screen is up all day and answers every press, so it was measured for both. Chromecast HD (Android 14, 1.4 GB,
WebView 159), a profile with 22 cards, 250 ms per key, `Right` x3, `Left` x3, twice.

| | `main` (`a52e323`) | this change |
| --- | --- | --- |
| Page frames (`cdp.mjs walk`): median / p95 | 17-33 ms / 34-50 ms | 17 ms / 17 ms |
| Page frames over 50 ms, per walk | 7, 14, 7 | 2, 0 |
| Screen (`dumpsys gfxinfo`): frames per walk, missed refreshes | not measured | 234-289, 0-1 |
| JavaScript per key (`cdp.mjs profile`) | 88 ms | 24 ms |
| CPU at rest, nobody at the remote | 235 % of a core, before the "At rest" changes below | 5 % |
| Home to Secretary, still in memory / started anew | - | 0.09 s / about 3.5 s |

What it was, in the order of what it brought:

- **Every key built and drew every card.** `app.tsx` holds the focus, and the row was built in its render. It is built in a
  `useMemo` now, from data only; what a card does goes through `act`, the latest render's functions, so a card built a while
  ago never acts on old state. `RowCard` draws again only when it is itself another or its own state changed: two cards a
  press. Cards more than half a screen away are left out.
- **Two full-page layers of light.** Measured by hiding them live: without the sheen 46 fps, without the poster's tint as
  well 60. The tint is now part of the page's own background once it has faded in (`tint.tsx`), and the sheen hides while
  keys are pressed (`sheen.tsx`); standing still was not enough.
- **At rest.** The sliding sheen drew the whole screen 60 times a second for ever, 170 % of a core. It stands still on a
  device under 2 GB, and elsewhere a minute after the last key. The assistant's orb breathed behind the shelf, unseen. And
  the profile's picture was an animated one: 25 redraws a second for a 76 px disc (`still.ts` shows its first frame until
  the remote is on it).

**How to measure.** `cdp.mjs walk` times the page's thread, `cdp.mjs frames` the screen, by tracing; over Wi-Fi the
tracing itself costs frames, so on Android `adb shell dumpsys gfxinfo tv.secretary.app` (with `reset` before) is the better
word on the screen. `android.mjs deploy --readable` keeps function names for `cdp.mjs profile`.

**On a Samsung TV** (TU50CU7025, 2023, Tizen 8, 2 GB), the same walk, `main` and this change installed one right after the
other, three runs each. The reference TV was off that day.

| Build | median | p95 | frames over 50 ms, per walk | heap |
| --- | --- | --- | --- | --- |
| `main` (`a52e323`) | 33 ms | 117-133 ms | 26, 25, 23 | 7-11 MB |
| this change | 17 ms | 33-50 ms | 5, 1, 3 | 6-7 MB |

**Size:** Secretary's JS went from 219.1 to 226.6 KB gzip for Tizen (224.2 for Android) with the shelf, the way back on
Home, dimming and the titles of other apps; `budget.json` was 221 KB and is 232 KB (`237568`).

### With the new lists and MDBList (2026-12-25)

The same device, a profile with 20 cards and a long history from MDBList (some 17,000 episodes). This change together with
`claude/ui-harmony`, against that branch alone an hour before: `cdp.mjs walk 250`, once to warm up, then three times. Page frames
over 50 ms, and the screen's janky frames (`dumpsys gfxinfo`).

| Walk | | `claude/ui-harmony` | with this change |
| --- | --- | --- | --- |
| The first four cards (`Right` x3, `Left` x3, twice) | page | 3, 0, 0 and 2, 0, 0 | 1, 0, 0 |
| | janky | 17, 16, 19 and 18, 13, 18 | 12, 41, 16 |
| Along the row (`Right` x10, `Left` x10) | page | 3, 3, 3 | 1, 3, 4 |
| | janky | 24, 21, 25 | 23, 18, 21 |
| The opened Cinema card | page | 1, 2, 1 and 0, 2, 3 | 1, 2, 1 |
| | janky | 25, 31, 31 and 21, 26, 33 | 21, 18, 15 |

Reading the episode marks (119 KB) took 13 ms each time; they are now read again only when they change (`resume.ts`).

## YouTube screens (2026-12-25)

A channel's page on a TU50CU7025 (Tizen 8), four tiles across with YouTube's own pictures: Down five times (2 s, new pictures and
the next page of videos), then up and down over the same rows (2.8 s), a key every 330 ms.

| Tiles | New rows: over 34 / over 50 ms | Same rows again: over 34 / over 50 ms |
| --- | --- | --- |
| The kit's `MediaTile`: a layer each for the tile, the picture's fade and the skeleton | 15 / 8 | 17 / 6 |
| The same, the picture without its layer | 8 / 4 | 5 / 2 |
| The same, no layer for the tile either | 17 / 13 | 15 / 13 |
| A tile of one layer (`youtube/parts.tsx`, `VideoTile`), a row less drawn | 5 to 16 / 2 to 8 | 3 to 5 / 1 to 2 |

- Of 4.5 s of work only 81 ms were script: the rest is layers and drawing. **One layer to a tile:** a picture that fades on a layer
  of its own costs more than it gives, and a page painted as one layer costs most.
- Pictures of 320 px in place of 480 made no difference that shows.
- The YouTube home's rows: 1 frame over 34 ms in 3.6 s, with the old tiles.
- The same page on a Chromecast HD, with the tile of one layer: 0 to 3 frames over 50 ms on new rows, none on the same rows again. During
  a video 297 frames in 5 s, one over 34 ms.

## One layer to a tile, everywhere (2026-12-25, Chromecast HD)

What the YouTube screens showed above, applied to the home, the catalog, search and the player: a tile that takes focus is
one layer (its picture no longer fades on one of its own, its ring and its placeholder have none), and a folded card's tiles, which
never take focus, are drawn in the card's. The card's step back is an opacity on that one layer, not on a group. The assistant's
wave and buttons are hidden while they do not show, not only clear. Opening a card is one fade and slide in place of a zoom with
every title rising in it. The home row now moves at almost every press, as the picked card stays in the middle.

Layers asked for, counted in the workbench (`docs/design.md`), before and after:

| Screen | Before | After |
| --- | --- | --- |
| Home, on the first card | 109 | 28 (before the rings had their layers back) |
| Home, on Reminders | 146 | 30 |
| Home, a row of 22 cards | 169 | 28 |
| Home, a card opened, on its second row | 144 | 54 |
| A child's home | 55 | 11 |
| Catalog home, along a row | 113 | 42 |
| Search with results | 128 | 55 |
| Settings | 37 | 8 |
| The conversation | 121 | 66 |

It says what the screens ask for, not what a TV does with it.

**On the Chromecast HD** (Android 14, WebView, a profile with 20 cards), `main` (`8c295a2`) and this change installed one after the
other, 250 ms a key, each walk once to warm up and then three times. Page frames over 50 ms (`cdp.mjs walk`'s way of counting) and the
screen's janky frames and missed refreshes (`dumpsys gfxinfo`), per walk:

| Walk | | `main` | this change |
| --- | --- | --- | --- |
| The first four cards (`Right` x3, `Left` x3, twice) | page, over 50 ms | 2, 0, 0 | 3, 0, 0 and 2, 0, 0 |
| | screen, janky | 20, 13, 16 | 17, 16, 19 and 18, 13, 18 |
| Along the row (`Right` x10, `Left` x10) | page, over 50 ms | 8, 5, 2 | 3, 3, 3 |
| | screen, janky | 47, 46, 77 | 24, 21, 25 |
| The opened Cinema card (the walk of the sections above) | page, over 50 ms | 10, 7, 11 | 1, 2, 1 and 0, 2, 3 |
| | screen, janky | 43, 50, 45 | 25, 31, 31 and 21, 26, 33 |
| The catalog home (17 keys over three rows) | page, over 50 ms | 7, 10, 8 | 2, 1, 1, then 7, 12, 2, then 3, 6, 0 |
| | screen, janky | 52, 80, 70 | 13, 16, 16, then 23, 35, 28, then 15, 17, 12 |
| | screen, missed refreshes | 9, 14, 11 | 0, 0, 0, then 1, 4, 0, then 0, 0, 0 |

- **The opened card and the catalog gain most**: about a fifth of the long frames on the card, and less than half the janky ones in the catalog.
  The first four cards were smooth already and are the same, although the row now moves at almost every press.
- The second set of catalog walks was taken two minutes after an install, over a slow connection (a walk of 4 s took up to 12), and
  shows it; it is kept here for that. `main` was walked once, on a version installed a few minutes before.
- **At rest:** 0 % of a core for the page and for the app, a minute after the last key. The first build of this change took 33 to 44 %: the
  assistant's orb, now under `visibility: hidden`, went on breathing there. **An animation does not stop because its element is hidden: pause it.**
  The workbench has a rule for it.
- **With what came after** (the apps in a card, the assistant as a ball, the rings on their own layers; `a815ff5`, built together with
  `claude/mdblist` at `fb907a3`, 21 cards), same walks, page frames over 50 ms: the first four cards 0, 0, 0; along the row 0, 3, 1; the opened
  Cinema card 1, 3, 1; the catalog home 7, 0, 6. Janky on the screen: 12, 10, 10; 22, 22, 20; 24, 24, 14; 18, 15, 18. At rest, 0 to 1 % of a core.
- **Not measured there:** YouTube's screens (the profile on this Chromecast follows no channel), and what the Samsung TV led to, below.

**On a Samsung TV** (TU50CU7025, 2023, Tizen 8, Chromium 108, 2 GB), signed in to a profile of 18 cards full of pictures, the same walks,
each version installed in place. Page frames over 50 ms, three runs each after one to warm up:

| Walk | `main` (`8c295a2`) | first try (`ae9cde7`) | now (`33624a5`) |
| --- | --- | --- | --- |
| The first four cards | 6, 4, 6 | 22, 24, 16 | 1, 3, 7 |
| Along the row | 44, 39, 44 | 46, 43, 48 | 20, 13, 13 |
| The opened Cinema card | 37, 35, 33 | 24, 22, 12 | 28, 24, 27 |
| The catalog home | 14, 8, 10 | 8, 18, 9 | 7, 7, 11 |

- **The first try made the home worse here**, though not on the Chromecast. Each change was then tried live, as a style put in over the
  inspector, on the first four cards: as it was 17 and 18; the picked card's ring on a layer of its own 10 and 11; no fade in the labels 19 and 17;
  the row's marks on a layer 16 and 13; all three 4 and 3.
- **A ring needs its own layer over pictures.** It has one while it fades and none after, so fading in the card's layer has the card,
  pictures and all, painted again twice a press. The same holds for the ring of a tile in an opened card (7 and 7 without its layer, 1 and 1 with it);
  in the catalog it made no difference that shows. So: one layer to what takes focus, one to its ring, none to the picture or its placeholder.
- **Compare signed in with signed in.** A first set of walks was thrown away: `main` had started with nothing in its `localStorage`, signed out,
  after `tizen.mjs debug` closed the app and opened it again, and showed fewer cards. The next start had everything. Look at who is signed in before
  measuring; why it happens is not known.
- The version now also has the TV's apps in a card and the assistant as a ball, which `main` has not.

**Size:** 253.4 KB of the 256 KB for Tizen, with the owner's keys.

## Starting an update's page on Samsung (2026-12-25)

An update on a Samsung TV is a page kept in `localStorage` and started from there (`docs/releases.md`, "Samsung"). Does that cost
time at the start? On a TU50CU7025 (2023, Tizen 8, Chromium 108, 2 GB), signed in, the same code in the package and
as an update. Cold starts: the app killed, then opened with the inspector. In ms since the page began:

| Started | first request of the app | first screen (`[boot] ready`) |
| --- | --- | --- |
| The version before updates (`9f1b064`) | not read | 3148, 4234, 3519, 3481 |
| The package | 2049, 1722, 1701, 2427, 2284 | 3272, 2319, 2493, 3256, 4723; earlier 3907, 3740, 3800, 2248, 2214, 4016 |
| The same page as an update | 2006, 1944, 2279, 2046, 1857, 1931 | 3276, 2529, 4429, 4088, 4040, 2829 |

- **No difference that shows.** The first screen waits for the network and swings by two seconds either way; the first request, which only
  needs the code to run, is the one to compare.
- **Room:** the page is 925,589 characters, beside 970,156 the app had there already.
- **A page that does not start** (an error in its first line) gave way after 5 s, and the packaged one had its first screen 6.8 s after the
  restart. The next cold start went straight to the package.
- **GitHub answers this app**: `fetch` follows the redirect of a release's file, though GitHub sends no CORS headers. A page served over http
  could not.
- Sign-ins, lists and the keys of the TV's own build were there after the install, the update, going back and the broken page.
- **Not measured:** a TV with Tizen 9.

## Music under Secretary, and Shorts (2026-12-25)

A trial before building either: on a Chromecast HD, in a test app beside Secretary, signed out, with the published player page driven over
the inspector. The TU50CU7025 is still to do. "Long" is over 34 ms.

**A song in the player page while the remote walks over the home** (nine cards there and back, frames a second):

| | frames a second | long |
| --- | --- | --- |
| No song | 58 | 4 |
| A song, YouTube's player at its full size, unseen | 47 and 51 | 26 and 16 |
| The player 256x144 and hidden, in the first seconds of a song | 49 and 52 | 20 and 17 |
| The same, once the song has loaded | 52 and 56 | 12 and 7 |
| The same, paused | 58 and 58 | 3 and 4 |

- So the unseen player has to be small and hidden. Made large again in the middle of a song, it held the page to 5 frames a second for some
  seconds: the cover is Secretary's to draw.
- With the player made ahead, a song sounds after 1.0 to 1.7 s. Memory available: 369 MB before, 280 to 320 MB with a song.

**From one Short to the next**, from the press to a moving picture:

| | ms | YouTube's title and pause sign |
| --- | --- | --- |
| One player | 1299 to 1910 | about 4 s |
| Two, the next Short paused at its first picture | 310 to 837, 15 of them | about 4 s |
| Two, the next one running muted at a quarter of its speed, put back to its start | 259 to 494 | about 4 s |
| Two, the same without going back | 109 to 430 | none on four of six, under a second on two |

- **YouTube's signs come with a load and with a jump**, not with a change of speed, of sound or of what is seen, and stay 4 s. Asking for the
  page as a computer does changes nothing. The last line waits them out unseen, and starts each Short about 1 s in.
- Skipped faster than the next one can load (five in a row): up to 2.6 s.
- Lost frames of the Short on the screen while the next one loads: 0 to 3 of 70 to 180. Memory available: 293 MB, 225 at the lowest over
  twenty Shorts.
- This device leaves the video out of its screenshots: how the pictures look was not seen.

## 894 channels (2026-12-25)

YouTube's tabs and the Channels screen on a Chromecast HD, in a test app beside Secretary, signed out, following 894 public channels found by searching.
Keys through Android, as the remote's.

| What | Result |
| --- | --- |
| YouTube's home, from the card | 0.5 s (1.2 s the first time) |
| No channel followed: channels to pick from, then videos of a subject | 1.3 s, then 1.0 s |
| The Channels tab | 0.6 s |
| Walking down and up the 894 channels, 9 s | 58 frames a second, 3 over 34 ms, worst 50 ms |
| Secretary's home while 60 feeds are read, about 8 s of it | 54 to 58 frames a second, worst 83 ms; 55 to 60 otherwise |
| The first 60 feeds, from a cold start | there after 12 s |
| A search; a channel's page; its video running | 1.9 s; 1.6 s; 6.3 s |
| Memory available, with a video running | 265 MB |
| Kept on the TV | follows 75 KB, pictures 136 KB, videos of 540 channels 168 KB |
| The code for a Google account | 1.5 s |

**Not measured:** a Samsung TV, and the 1.2 MB list of a real Google account on a TV.

## The phone's line (2026-12-25)

**Size:** 271.4 KB of JS gzip for Tizen without keys, against 263.9 for `main` at `b6ba875`. Of the 7.5 KB, 2.8 are a chunk that
loads once a phone was paired, and 0.5 are French texts. `main` was 0.1 KB under its limit, so `budget.json` went from 264 to 276 KB
(`282624`). With the long OK's menus from `main` merged in: 272.9 KB.

**On a Chromecast HD** (Android 14, signed in, the 22-key walk of `cdp.mjs walk 250`), median, p95 and frames over 50 ms:

| Home | Walks |
| --- | --- |
| The version before the phone | 17, 50, 19 · 17, 83, 20 · 17, 33, 15 |
| With the phone's code, none paired | 17, 50, 22 · 17, 17, 7 · 17, 33, 12 |
| A phone connected, 3 minutes later | 17, 17, 0 · 17, 17, 0 · 17, 17, 1 |
| The same, the phone gone | 17, 17, 1 |

- **A connected phone costs nothing that shows:** compare the last two rows, measured one after the other. The first two rows vary as
  much from walk to walk as from each other, and were walked at other moments, so they only show that the new code is not slower.
- **Typing:** a letter was in the TV's field and answered in 92 to 246 ms, over the internet and back, from a stand-in phone on a
  computer.

**On a TU50CU7025** (Tizen 8, signed in, 2026-12-28, the same walk):

| Home | Walks |
| --- | --- |
| The version before the phone | 17, 133, 26 · 17, 133, 25 · 17, 83, 21 |
| 0.2.0, none paired | 17, 117, 29 · 17, 83, 19 · 17, 67, 18 |
| A phone connected, 3 minutes later | 17, 33, 2 · 17, 33, 0 · 17, 33, 0 |
| The same, the phone gone | 17, 33, 1 · 17, 33, 0 · 17, 33, 0 |

- The same here: the last two rows, one after the other, do not differ. A letter took 70 to 90 ms.

**The remote, who's watching and YouTube for the phone** (2026-12-28): 283.4 KB of JS gzip for Tizen without keys, with the
Continue watching card and without the home server's parts, so `budget.json` went from 282 to 285 KB. The part that loads with a phone grew from 2.8 to 3.2 KB, and
what answers about YouTube loads at the first question.

On a Chromecast HD, within ten minutes, the same profile and the 22-key walk; in the last row the keys came from a phone over the
internet, one every 250 ms, along the same cards:

| Home | Walks |
| --- | --- |
| The version before, with the Continue watching card | 17, 33, 5 · 17, 33, 11 · 17, 33, 13 |
| With the remote, no phone open | 17, 17, 3 · 17, 33, 6 · 17, 33, 8 |
| The keys sent by a phone | 17, 33, 7 · 17, 17, 4 · 17, 33, 5 |

- **A key from the phone** is answered in 75 to 235 ms, pressed one by one, and in 142 to 183 ms (median) in the walk; none was lost.
- **Another profile** is there in 0.4 s, a search on YouTube in 0.8 s.
- **A video** plays 9 s after it was asked for, with YouTube not open before. The TV's own keys need the same 9.3 s. One in the
  place of another took 12 s.

## The Continue watching card (2026-12-28, Chromecast HD)

`cdp.mjs walk 250` and `dumpsys gfxinfo`, the same profile and walks, before and after installing. Before is the version of
25 December (0.2.0), so later work on YouTube and the phone's branch is in the second column too, not this card alone. The row
is one card longer after. The first run of each walk is the one that draws the cards for the first time.

| Walk | | before | with the card |
| --- | --- | --- | --- |
| The first four cards (`Right` x3, `Left` x3, twice) | page frames over 50 ms | 6, 1, 1 | 1, 0, 0 |
| | janky | 17, 11, 13 | 21, 17, 16 |
| Along the row (`Right` x10, `Left` x10) | page frames over 50 ms | 37, 2, 4 | 22, 1, 1 |
| | janky | 35, 42, 25 | 31, 23, 20 |
| The opened card, three of its four titles videos | page frames over 50 ms | | 2, 1, 1 |
| | janky | | 16, 22, 24 |
| The opened Anime card, to compare | page frames over 50 ms | | 1, 2, 0 |
| | janky | | 29, 21, 22 |

The median is 17 ms everywhere. YouTube's player was made while the remote rested on a video of the card, and dropped as it
left it: the longest frame was 400 ms, in the first walk only. `cdp.mjs` then finds two pages and talks to the first, the player's: pick the one at `file:`.

### With its tabs (2026-12-28, later)

The same device and profile, `cdp.mjs walk 250`, page frames over 50 ms in each run. YouTube's player was made and dropped as
the remote went from a video to an episode and back; then it was made once and stayed until the card closed, as with the
YouTube card. Both builds within ten minutes, the same titles.

| Walk | Player made for each video | One player while the card is open |
| --- | --- | --- |
| The titles under All, videos and an episode | 2, 6, 1, 8, 7 | 6, 0, 1, 1, 0 |
| the longest frame of each | 150, 367, 84, 134, 384 ms | 217, 33, 50, 50, 17 ms |
| The tabs: All, Shows, YouTube and back, three times | 3, 0, 0 | 6, 0, 2, then 3, 0, 2, 0 |
| The titles under Shows, no video | 2, 0 | |
| The first four cards of the home | 1, 0, 0 | |

The tabs cost the same with the player there as without it: 7.5 to 10 % janky frames against 7 to 7.5 % just before it was made.
A video from the card is at its place within a second when the player is ready.

**French for the home, weather, search and menus** (2026-12-28): 291.8 KB of JS gzip for Tizen without keys (Android 288.9, the one-file
page of a release 286.7), from 283.2, so `budget.json` went from 285 to 294 KB. The French texts went from 10.4 to 18.2 KB, a chunk of
their own that loads only where French is spoken (in the one-file page they are inside); the rest grew by 0.8 KB.

On a Chromecast HD, within ten minutes, the same profile in English and the 22-key walk (median, p95 and frames over 50 ms):

| Home | Walks |
| --- | --- |
| 0.3.0 | 17, 33, 6 · 17, 17, 0 · 17, 17, 2 · 17, 17, 1 |
| With the French texts | 17, 33, 11 · 17, 33, 2 · 17, 17, 3 · 17, 17, 1 · 17, 17, 1 |

The first walk of each loads the pictures. Started in French, the first cards seen were in French already (2.3 s).

On a TU50CU7025 (Tizen 8), within ten minutes, the same profile (0.3.0 with its home in English, then in French), the same walk:

| Home | Walks |
| --- | --- |
| 0.3.0 | 17, 67, 18 · 17, 33, 2 · 17, 33, 2 · 17, 33, 0 |
| With the French texts | 17, 83, 22 · 17, 33, 0 · 17, 33, 0 · 17, 33, 0 · 17, 33, 0 |

**French for the title pages, the player and the catalog** (2026-12-28): 302.6 KB of JS gzip for Tizen without keys (Android 299.7, the
one-file page of a release 297.4), so `budget.json` went from 294 to 305 KB. The French texts went from 18.2 to 27.8 KB, about half
of the new ones being the app's own sagas; the rest grew by 1.2 KB.

On a Chromecast HD, within fifteen minutes, the same show in English on the build before (a4d957c), then in French (66e1ede). The walk of
the title page has 24 keys over episodes, seasons and buttons; the player's has 20, over its options and its pause menu:

| Screen | Before | With the French texts |
| --- | --- | --- |
| Title page | 17, 17, 11 · 17, 17, 2 · 17, 17, 2 · 17, 17, 2 · 17, 17, 1 | 17, 50, 26 · 17, 17, 2 · 17, 17, 0 · 17, 17, 1 · 17, 17, 3 |
| Player | 17, 17, 3 · 17, 17, 0 · 17, 17, 0 · 17, 17, 1 | 17, 17, 0 · 17, 17, 0 · 17, 17, 0 · 17, 17, 0 |

The first walk of a title page loads the pictures of its seasons. The television was off for the first column and on for the second; the
Chromecast draws either way.

On a TU50CU7025 (Tizen 8), within ten minutes, the same show and walks, over 37b7751:

| Screen | Before | With the French texts |
| --- | --- | --- |
| Title page | 17, 50, 19 · 17, 33, 4 · 17, 33, 5 · 17, 33, 4 · 17, 33, 2 | 17, 67, 27 · 17, 33, 3 · 17, 33, 6 · 17, 33, 4 · 17, 33, 3 |
| Player | 17, 17, 3 · 17, 17, 0 · 17, 17, 0 · 17, 17, 0 | 17, 17, 4 · 17, 17, 0 · 17, 17, 1 · 17, 17, 0 |

**French for the assistant** (2026-12-29): 315.7 KB of JS gzip for Tizen without keys (Android 312.8, the one-file page of a release 310.5),
from 302.8, so `budget.json` went from 305 to 318 KB. The French chunk, which now holds the words the assistant understands beside the texts,
went from 27.7 to 38.0 KB; the rest grew by 2.5 KB. Not measured on a TV yet.

**Settings in eight tabs, with Picture and sound** (2026-12-29): 318.5 KB of JS gzip for Tizen without keys (Android 315.6), from 315.7, so
`budget.json` went from 318 to 320 KB: 2.3 KB for everyone, 0.6 KB of French. Not measured on a TV yet.

**Night mode** (2026-12-29): 321.7 KB gzip for Samsung (318.7 for Android), from 318.4, so `budget.json` went from 320 to 323 KB: 2.8 KB for
everyone, 0.5 KB of French. One flat layer, hidden while it is off.

On the Chromecast HD (Android 14, 2026-12-29), at 40% with the strong tint, against the same build with it off:

| What | On | Off |
| --- | --- | --- |
| Home, 22-key walk at 250 ms, twice | median 17 ms, p95 17 ms, 6 and 1 frames over 50 ms | median 17 ms, p95 17 ms, 3 and 1 |
| A 1080p film at 24 per second, 16 s (`dumpsys SurfaceFlinger --latency`) | 371 frames, 23.99 per second, none late | 373, 23.99, none late |

The device's display hardware still puts the film and the page together by itself (both layers `DEVICE` in `dumpsys SurfaceFlinger`), so the
layer costs it nothing.

On a Samsung TV (TU50CU7025, 2023, Tizen 8, the same day), at 80% with the light tint:

| What | On | Off |
| --- | --- | --- |
| Home, the same walk, four times | median 17 ms, p95 33 to 50 ms, 6 to 10 frames over 50 ms, 368 frames | median 17 ms, p95 33 ms, 5 to 10, 375 frames |
| A 4K HDR10+ film (HEVC, 3840x1606), 14 s, at 60% | its clock keeps the TV's to the millisecond, no standstill | the same |

About 2% fewer frames and one more long one per walk. The TV gives a page no count of film frames, so whether the film itself is as smooth is for
the eye to say.

**The player's one bar, with the pause, track and source choices** (2027-01-01): 323.4 KB gzip for Samsung (320.9 for Android), so `budget.json`
went from 323 to 325 KB. The player's sound and picture settings, still to be merged, bring it to 323.9 KB. Not measured on a TV yet.
