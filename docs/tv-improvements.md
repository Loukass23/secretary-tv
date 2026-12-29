# Secretary TV improvements, session by session

## Context

You asked for six kinds of improvement, spread over several sessions. Reading the code (`origin/main`, dad3479) showed:

- **Continue watching** is split over the Cinema, Shows, Anime and YouTube cards. No card shows everything.
- **French** covers only Settings, YouTube and a few menus. The home, weather, search, title pages, player and assistant have almost none, and "Automatic" is held at English until every screen is done (`AUTOMATIC_FRENCH`).
- **HDR / Dolby Vision**: the TV's abilities are detected (`device.ts`, `Device.kt`) and passed to providers, but there is no setting, and automatic source choice (`rules.ts`) ignores HDR.
- **Dim** already exists in four levels, but is switched off during films on purpose (`style.css`, `.nest-dim`).
- **Automation** calls SmartThings directly from many files. There is no common layer.

**Your choices:** one Continue watching card for everything; automation over several systems with SmartThings kept as one of them; night mode that also darkens films; plus a French assistant, sleep timer, upcoming episodes and removal of the old home server.

## Order

Almost every session touches `launcher/src/app.tsx`, so they run **one after another**, each on its own branch from an up-to-date `main`, with one PR each.

| # | Session | Size |
| --- | --- | --- |
| 1 | Continue watching card (on a Chromecast HD since 28 December, tabs included) | M |
| 2 | Remove the old home server (done) | M |
| 3 | French: home, weather, search, menus (done) | M |
| 4 | French: title pages, player, the rest (done) | L |
| 5 | French assistant; Automatic turned on (done, not on a TV yet) | M |
| 6 | Settings reorganised, Picture and sound (done, not on a TV yet) | L |
| 7 | Night mode | M |
| 8 | Sleep timer | S |
| 9 | Automation: engine and systems | L |
| 10 | Automation: rules in Settings | M |
| 11 | Upcoming episodes | M |

The server goes second so that its texts and light code are not translated or generalised first.

**Before session 1:** local `main` is 17 commits behind. `claude/phone-collections` (1 commit, not on GitHub) also changes `app.tsx`, `home-prefs.ts` and `nuvio/src/settings.ts`; merge it first, or session 1 will conflict with it.

**Session 1 also** saves this plan as `docs/tv-improvements.md`. Later sessions start with "Do session N of docs/tv-improvements.md" and tick it off.

## Rules for every session

- Design in the workbench first (`pnpm design`), and you approve it before any TV. Ask before each TV install.
- A child's profile gets nothing new on screen.
- New texts use `tr()` with French in `tv-kit/src/texts/fr.ts`.
- Code only some screens need is loaded on demand (`budget.json`: 282 KB gzipped).
  Session 1 raised that to 284 KB, with the Samsung build at 282.5 KB; session 2 brought the build to 280.6 KB and the limit back.
  The phone's remote then took it to 285 KB, session 3 to 294 KB, session 4 to 305 KB and session 5 to 318 KB for their French texts, session 6 to 320 KB,
  session 7 to 323 KB.
- No sources named, no keys in code or builds.

## Sessions

### 1. Continue watching card
- New media card `continue`, right after the Assistant. Films, shows, anime, YouTube and other apps mixed, last watched first. OK opens it as one row of large stills; Play resumes the first title; long OK gives each item's existing menu.
- New pure `launcher/src/continue-card.ts` merges the three lists. Reuse `mergeGoing` (`other-apps.ts`), `continueWatching` (`going.ts`), `isGoing`/`resumeAt` (`youtube/library.ts`) and the tile code in `app.tsx`, moved into a shared helper.
- With this card on the home, the **folded** Cinema, Shows, Anime and YouTube cards stop showing titles in progress. Their opened Continue watching row stays. Taking the card off brings back today's covers.
- Add the key to `ELEMENTS` (`home-cards.ts`), `HOME_CARDS` (`nuvio/src/settings.ts`), and the manager's and phone's card lists. Existing saved orders place it after the Assistant. No card when nothing is in progress.
- **Tried on a Chromecast HD, 28 December:** its place in a saved order, a video resumed where it was left, the right episode
  opened, smooth.
- **Changed after that, and tried there the same day:** a video's title was drawn over its thumbnail, which often has words of its own; it
  is under the picture now, and on a solid strip on the closed card. And back from a title, which has moved to the front of its
  row, the remote kept its place and so rested on another one; it goes with the title now, on every opened card. The opened
  card has tabs, at the user's wish: All, Movies, Shows, YouTube.
- **And after that:** YouTube's player is made once while the card is open, not anew for each video the remote comes to, which
  held the page up (`performance.md`, "With its tabs"). On the Chromecast HD since the same day.
- **Not tried yet:** a film left halfway, another app's title, the Play key, a Samsung TV.

### 2. Remove the old home server
- Follow `docs/history/server-retirement.md`: rows 3 to 9, 11, 12 and 15, then row 10 (resume sync), then 13 and 16.
- **Gate:** before row 10, check that a fresh TV signed in to Nuvio fills Continue watching. Before row 13, compare on a TV what plays with and without the server. If either fails, stop there and report.
- `packages/server` itself is deleted only after you confirm.
- **Done, 28 December:** the TV asks the server for nothing any more (rows 3 to 13 and 15, and the TV's side of 16), each gate checked first: Continue watching on an Android TV emulator, playing on a Chromecast HD. The Samsung build went from 282.5 to 280.6 KB. `packages/server` was deleted the same day, at your word.

### 3 and 4. French everywhere
- **3:** `home.tsx`, `cards.tsx`, the card labels and notices in `app.tsx`, `home-cards.ts`, weather and calendar cards, `search.tsx`, `shelf.tsx`, `profile.tsx`, `mood*.tsx`, `moods.ts`, accounts and SmartThings settings.
- **4:** `Detail.tsx`, `PlayerView.tsx`, player and pause menus, `Home.tsx`, `NuvioFolder.tsx`, `SagaTimeline.tsx`, party and loading screens.
- Weather words are kept as English text today (`describeWeather`). Translate them when drawn, from the code or glyph, so a saved forecast follows the language.
- Dates, hours and numbers use `localeTag()`.
- The current test only checks texts already in `tr()`. Add one that finds visible text **without** it, with a list of known gaps that must be empty at the end of 4.
- **Session 3 done, 28 December:** no English is left on its screens in French, checked in the workbench in Night and Daylight, Normal and Large. Added to the list as they show there: the friends' notices, the notices from SmartThings, the screen a new profile waits on, the hold pill and the names of the genre rows. English is as it was.
- **Size:** the Samsung build went from 283.2 to 291.8 KB. The French texts are 7.8 KB of that, and they load only where French is spoken; what everyone loads grew by 0.8 KB. At your wish the limit counts them still, and went from 285 to 294 KB.
- **Tried on a Chromecast HD, 28 December:** installed over 0.3.0, the sign-in and the settings stayed. The switch to French in Settings, a start in French, the home, the weather, the search, the menus, the profile page, the picker, Accounts and Recommend me, on a profile of its own: one line was too long, the theme in the profile's menu, and is shorter since. The home moves as before (`performance.md`).
- **Tried on the 50-inch Samsung, 28 December:** `main` over 0.3.0. The sign-ins stayed, nothing was cut off, and the home moves as before (`performance.md`).
- **Not tried yet:** the moods, the lights card and Settings › SmartThings on any TV, as neither of those two has SmartThings.
- **Session 4 done, 28 December:** the title pages with their sources, the player with its menus, Watch together, the catalog's home and folders and the app's own sagas are in French, checked in the workbench in Night and Daylight, Normal and Large. English is as it was, compared with `main` screen by screen. The app's sagas have the French titles of their films and shows.
- **Mended on the way:** the Watch together card of a title page cut its buttons off, and the count over the sources ran under the filters, in both languages. A Samsung TV's own name for its settings no longer wins in All apps.
- **Size:** the Samsung build went from 291.8 to 302.6 KB. The French texts are 9.6 KB of that, and what everyone loads grew by 1.2 KB. The limit went from 294 to 305 KB.
- **Tried on a Chromecast HD, 29 December:** `main` over session 3's build, the sign-in stayed and Automatic is still English. In French, on a profile of its own: a show page with its sources, a source's details and an episode's menu, the player with its pause menu, options, sound, subtitles and sources, a film page with About, a saga and the catalog's home. Nothing was cut off, and the title page and the player move as before (`performance.md`).
- **Tried on the 50-inch Samsung, 29 December:** over `main` as session 3 left it, the accounts and settings stayed. In French: a show page with its sources, the player with its pause menu, options and subtitles, a film page, a saga, the catalog's home, and All apps, which says "Réglages de la TV" now. One line of the source list was too long in the TV's own face; it is shorter since, not seen there again. It moves as before (`performance.md`).
- **Watch together tried between those two TVs, 29 December:** in French on the Samsung, everything was said right and nothing was cut off. It could not start with ready-made links, and the Samsung (Tizen 8) played the wrong episode of a season pack: both are mended and tried again (`watch-party.md`, "Tried on two TVs").
- **Not tried yet, session 4:** the 43-inch Samsung.
- The test and its list are in `launcher/test/french.test.ts` (`GAPS`; `docs/language.md` says how). The assistant's files are on it too, so it is empty at the end of 5, not 4.
- **For 5:** a reminder's time is kept as it was typed ("tomorrow at 8"), so the Reminders card shows it in English until it is drawn from `dueAt`. The dock and the chat are still English. Then set `AUTOMATIC_FRENCH = true`, with its check in `launcher/test/language.test.ts`: at your wish it waits for the assistant, so that no profile on Automatic turns half French.

### 5. French assistant
- Understand French as well as English in `packages/assistant`: weather, reminders ("rappelle-moi demain à 8 h"), lights, routines, watch requests, My List, title questions, follow-ups. One word table per language beside each parser, not a translation step.
- Answers, suggestion chips, Gemini prompts and spoken replies follow the profile's language. Speech recognition is given that language.
- Double the offline test set (`eval-prompts.ts`) with French prompts and near misses.
- **Done, 29 December:** all of the above, how it works is in `launcher.md` ("In French"). A list of 88 French prompts goes with the 85
  English ones, and every suggestion is tried in both. But for reminders, below, English is as it was: some 1.5 MB of its answers, suggestions and requests to
  Gemini were the same as `main`'s, byte for byte. No text is left without its French, so the list of gaps is gone.
- **Automatic** now follows the manager's language for the profile, else the TV's, the child's profile included.
- **Mended on the way:** a reminder's time stands under its text on the home's card. Beside it, "tomorrow at 8" left the text three letters, in
  English too. And English lost a time said before the task ("Remind me at 20:00 to check the oven", one of its own suggestions), or took the
  wrong day ("tomorrow to call mum at 8" was this evening).
- **Size:** the Samsung build went from 302.8 to 315.7 KB. The French texts and words are 10.3 KB of that, and what everyone loads grew by 2.5 KB.
  The limit went from 305 to 318 KB.
- **On the Chromecast HD, 29 December:** the weather and a reminder, typed in French, are understood and answered.
- **Not tried yet:** the voice, both ways; Gemini's own French; lights by name, as no TV here has SmartThings connected.

### 6. Settings reorganised, Picture and sound
Eleven or so tabs become eight:

| Tab | Holds |
| --- | --- |
| Playback | Resume, intros, next episode, spoilers, audio and subtitle languages |
| **Picture and sound** (new) | Below |
| Sources | As now, plus the autoplay patterns from Advanced |
| Home screen | Features, apps, Home button |
| Appearance | Language first, then colours, fonts, clock, collections, night mode |
| Automation | SmartThings now; rules after session 10 |
| Accounts | Nuvio, MDBList, YouTube, Simkl, AniList, phones |
| System | Updates, what this TV supports, restore defaults |

Picture and sound, kept **per TV** (as `domotics` is, `DEVICE_SETTINGS_KEY`):
- **This TV supports**: 4K, HDR10, HDR10+, Dolby Vision, Atmos, DTS, as detected.
- **HDR**: Automatic, Prefer, Avoid.
- **Dolby Vision**: Automatic, Avoid. Automatic puts Dolby Vision-only sources last where it is not supported. Samsung TVs never support it, so the line says so there.
- **Highest quality**: Automatic, 4K, 1080p.
- **Sound**: Automatic, Prefer surround, Prefer stereo.
- **Match the film's frame rate** (Android): on or off, noting that Android's own setting must be "Always".

These reorder sources and never hide them. Work goes in `settings.ts`, `rules.ts`, `device.ts`, `HubOverlay.tsx` and `Player.kt`, reusing `parsed.hdr` from `streams.ts`. Setting ids stay the same, so saved choices survive.
- **Done, 29 December:** eight tabs with headings between groups, in place of eleven; every line from before is there with its id, so saved
  choices stay. `launcher.md`, "Settings", says what is where and what each choice of Picture and sound does.
- **As it turned out:** Prefer HDR counts among sources of one resolution, Avoid before resolution. Without SmartThings, Movie lights says it
  needs it. A setting's explanation may take two lines: several were cut at Large, "Dim" and "Come back after an app" at Normal too.
- **The next episode** is picked by the same rules as Play. Before, unless it had the same release as the one before it, it took the providers' first.
- **Size:** the Samsung build went from 315.7 to 318.5 KB, the limit from 318 to 320 KB.
- **On the Chromecast HD, 29 December:** the tabs work. The values stood 28 px to the right of their names there, a rule meant for the moods list
  that the workbench does not show; mended. Matching the frame rate says "Off in Android's settings", which is so on that TV.
- **On a Samsung TV (TU50CU7025), 29 December:** the tabs work, and it names 4K, HDR10, HDR10+ and Dolby Atmos, not Dolby Vision, which is so.
- **Not tried yet:** the frame rate switch at work, which takes Android's own setting on "Always".

### 7. Night mode
- `dim` becomes a brightness from 100% to 20% in steps of 10, a warm tint, "Also during films" and a schedule: off, by hours, or by the room's light sensor. Old Low, Medium and High carry over. Kept per TV.
- Quick access: a moon button in the header opens a slider; in the player, a Brightness line in the options menu, which works on remotes without CH+. Also in the control centre.
- Extends `dim.ts` and `.nest-dim`: two flat layers, opacity only, and no longer hidden under `html.avplay` when films are included.
- It darkens the picture, not the backlight. **Measure first** on a Samsung with 4K HDR and on the Chromecast HD; if frames drop, the film part is off by default on that TV.
- A child's profile follows the TV's schedule but has no button.
- **Done, 29 December**, in the workbench: `launcher.md`, "Night mode", says what it does.
- **As it turned out:** one layer rather than two, worked out to look the same, so the TV blends once. No panel under the moon: OK goes through off,
  on and automatic, held it opens night mode's settings, and the slider is there and in the player. A tint can only add colour, so it lifts black a little: it is light by default, and can be off.
- **Size:** the Samsung build went from 318.4 to 321.7 KB, the limit from 320 to 323 KB.
- **On the Chromecast HD, 29 December:** the moon, its long press, the slider and the player's lines work with the remote, and no film frame is
  lost under the layer (`performance.md`). Dim was a profile's: the first profile with it on now makes it the TV's at once, or the next to save
  anything would have put it off.
- **On a Samsung TV (TU50CU7025), 29 December:** the same, and the control centre's lines. A 4K HDR10+ film keeps time under the layer; the home loses
  about 2% of its frames. "During films and videos" stays on by default.
- **Still open:** how smooth and how dark a film looks to the eye, as neither TV's screenshots show it.

### 8. Sleep timer
- In the player's options, beside night mode's lines (the moon has no panel): end of this episode, 30, 60 or 90 minutes. A notice one minute before, where OK adds 30 minutes.
- At the end: fade with the night layer, pause, save the position, stop the next episode, return home. Works for YouTube too.
- It can switch the TV off only through an automation rule (session 10).

### 9. Automation: engine and systems
- New `packages/automation`, pure and tested:
  - `System`: devices, scenes, command, run scene, and what it can do.
  - Three systems: **SmartThings** (wraps `packages/smartthings`), **Home Assistant** (its web API, address and token), **web address** (method, address, body).
  - `Rule`: when, only if, then.
- Move `home-control.ts`, `moods.ts`, `mood.tsx`, `light-count.ts`, `catalog-kit/src/lib/home.ts` and the assistant's by-name commands onto it. Sound and picture-mode workarounds stay in the SmartThings system.
- Behaviour with SmartThings alone must not change: its tests pass untouched.
- Addresses and tokens are entered from the phone app or TV keyboard and stay on the TV: never in a build, a log or Nuvio.

### 10. Automation: rules in Settings
- **When:** film starts, pauses, resumes, ends; Secretary opens or closes; night mode starts or ends; sleep timer ends; a mood is chosen.
- **Only if:** hours, night mode, film or episode.
- **Then:** run a scene, set lights, call an address, set picture mode, set brightness.
- Ready-made rules to switch on: cinema lights, soft light on pause, lights back at the end, TV off after the sleep timer. Today's "Movie lights" becomes the first one, with your chosen scenes kept.
- Each rule has "Try it now". A failing action shows one quiet notice and never delays playback.

### 11. Upcoming episodes
- The Calendar card marks days with episodes and lists the next three. OK opens the coming two weeks across the screen, as Weather does (`expands`); OK on an episode opens its show.
- Shows come from My List and what was watched. Dates come from `fetchMeta` (`videos[].released`), read once a day, a few at a time, and kept per profile. `nextAirs` (`resume.ts`) gives the pattern.

## Checking each session

1. `pnpm test` and `pnpm typecheck`, then a build for both TVs so `check-budget.mjs` runs.
2. Workbench: the changed screens in Night and Daylight, English and French, with the linter clean.
3. With your go-ahead, on the Chromecast HD and the 50-inch Samsung: `cdp.mjs walk` against `main` for anything touching the home, player or focus, numbers added to `docs/performance.md`.
4. By hand on the TV:
   - **1:** stop a film, an episode and a video; all three appear in order and resume.
   - **4, 5:** a French profile shows no English; "quel temps fait-il demain ?" is answered in French.
   - **6:** HDR on Avoid starts a non-HDR source when one exists.
   - **7, 8:** 40% during a 4K HDR film stays smooth; the timer pauses and keeps the place.
   - **9, 10:** the same rule works through SmartThings, a Home Assistant test server and a web address; with the system unreachable, the film still starts at once.
   - **All:** a child's profile looks as before.
5. Update the matching page in `docs/`.
