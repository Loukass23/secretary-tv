# Secretary's home screen and the Hub

`packages/launcher` is **Secretary**, the one TV app. Its home screen is in the glass style (below): a clock, cards for
Continue watching, films, shows and anime, the installed TV apps it opens through `tizen.application`, reminders, the
weather, the lights, the assistant and **Raptor Hunt** unified search. On a Samsung TV it is a normal app that does not
replace Smart Hub and changes no TV setting; on Android TV it can be the device's home (`android.md`, "Home button"). ("Nest" is the home screen's name in the code: `nest-nav.ts`, `NEST_*`.)

Films, shows and anime open inside Secretary (`docs/embedding-catalog.md`). The catalog's top bar
(`Home | Cinema | Shows | Anime`, Search, Settings) follows the home screen's header. **Home** and CH+ go back to the
home screen. There is one search for the whole app (`launcher/src/search.tsx`, below); the catalog's Hub
(`HubOverlay.tsx`) keeps only Settings, and its search pill and search keys open Secretary's search.

## Why not Samsung Smart Hub Preview or Samsung Universal Search?

Samsung's native Smart Hub offers two integration points—Smart Hub Preview (tiles above the app icon on the TV's home
bar) and Universal/Bixby Search—that were evaluated and rejected in favor of our own overlay architecture:

1. **Partner & Cloud Lock-In**:
   - **Samsung Universal Search** cannot be queried or populated by a local developer-signed `.wgt` app. Samsung requires
     partner-level Seller Office onboarding and cloud-to-cloud catalog feed ingestion before native TV search will index
     or deep-link into an app.
   - **Smart Hub Preview** (`http://tizen.org/metadata/app_ui_type/base_screen_resolution` plus a Tizen background
     service or public preview JSON feed) requires partner-tier privileges and background service execution that retail
     firmware restricts for non-store apps.
2. **Vendor Lock-In & Portability**:
   - Wiring Continue Playing and Search into `tizen.application.ApplicationControl` and Samsung's proprietary preview
     schema locks the experience to Samsung Tizen.
   - Keeping Continue watching and search inside Secretary means the exact same UI works on Samsung Tizen, LG webOS, Android TV, or
     any standard web browser with zero vendor-specific APIs.
3. **Zero App-Switching Latency**:
   - Launching a separate Tizen widget via `tizen.application.launch()` takes 2–3 seconds of cold boot.
   - Search, Continue watching, browsing and playing all happen inside Secretary, in the same webview, without
     invoking Tizen's application manager.

## What was verified on the reference TV (GU43DU7199UXZG, Tizen 9)

- `tizen.application.getAppsInfo` returns 472 entries; most are internal services. The filter in `src/apps.ts`
  (store-style ids, no service/worker/agent/e-manual names, `show !== false`) leaves 9 real apps on this TV, with icons.
  Icon paths load straight into `<img>`.
- `tizen.application.launch(id)` opens another app: pressing OK on an app's tile sent Secretary to `hidden`.
- Netflix, Prime and Disney+ do not appear in `getAppsInfo` on this TV. Pin them by id in `src/config.ts` if you find
  theirs; a pin bypasses the filters. The TV's Settings (`com.samsung.tv.coba.setting.networksettings`) is pinned.
- Size: 7.4 KB of JS gzipped, 21.5 KB `dist/`.

## Install

```bash
cd packages/launcher
SECRETARY_TV_LAUNCHER_ID=ScrtLaunch node ../tv-kit/scripts/tizen.mjs deploy
```

Put `SECRETARY_TV_LAUNCHER_ID=ScrtLaunch` in `.env.tizen` to make it permanent. The app id on the TV stays
`<id>.Launcher`, so a deploy updates the installed app in place and keeps its data. Uninstalling it removes it cleanly;
nothing else on the TV was touched.

After that first install, new versions come from Settings › System on the TV (`releases.md`).

## Autorun (you do this in the TV's own settings)

Samsung's menu names vary by firmware. Look for a start-up option along the lines of
Settings > General (or Smart Features) > Start-up options, and choose "Autorun Last App". The TV then opens whichever app
was running when it was switched off; leave Secretary running when you turn the TV off. Turn
"Autorun Smart Hub" off if it is separate. To undo, set the option back. I did not change this on your TV.

## Coming back after an app

Samsung lets no app take the Home key. Pressed in an app that Secretary opened, it brings Secretary back all the same
(`src/home-return.ts`): Smart Hub shows for a second or two, then Secretary. So does closing the app. Pressed in Secretary it
opens Smart Hub, as before. Settings › Home screen › "Come back after an app" switches it off.

- **Home** is told by `webapis.appcommon.getForegroundAppId()`: the app on the screen, `com.samsung.tv.csfs` for Smart Hub.
  Samsung does not document it; it needs no privilege on a TU50CU7025 (2023, Tizen 8). Only Smart Hub coming up *after* the
  app counts, on two readings some 50 ms apart.
- A TV that does not answer that is watched for `com.samsung.tv.homeupdateview` instead, which starts at a press of Home on
  2024 TVs with Tizen 9. That is a finding of [free-my-tv](https://github.com/simbasjungles/free-my-tv) (its issues 498 and
  566), as is the next one; neither has been tried here on such a TV.
- **An app that was closed** is told by the TV's own service (`http://127.0.0.1:8001/api/v2/applications/<id>`). It says
  nothing about Home: on the TU50CU7025 YouTube goes on counting as visible behind Smart Hub.
- Another input picked with the remote ends the watch: the viewer stays there.
- The TV is asked once a second, by a worker's clock. Behind another app the page's own timers run 2 to 6 s late there, and
  one return took 12 s for it; a worker's are on time.
- The page has to keep running behind the app: `background-support="enable"` and an app control with `reload="disable"` in
  `tizen/config.xml.tpl`. What it does on a timer waits while it is hidden.
- The TV refuses `undefined` where it takes a callback (`TypeMismatchError`): pass `null`.
- Not a signal, though it looked like one: `30IKH0OX8U.cwservice` (Prime Video's Continue Watching) and
  `com.samsung.tv.tvPlusDeeplinker` start and stop by themselves, Home or not.

Tried on the TU50CU7025 on 2026-12-24, with the TV's remote: Home from YouTube five times, back each time, 1.7 to 1.8 s after
Smart Hub came up with the worker's clock; a video of about a minute was not interrupted. Closed from outside, Netflix and
YouTube gave way to Secretary in 0.4 to 1.5 s, on the same tile and without loading again. HDMI 2 opened from the shelf and
stayed. A film played before and after YouTube was open. **Not tried:** a TV with Tizen 9, the reference TV among them.

## Home button redirect: not done

Pressing the remote's Home key still opens Smart Hub. The only public project that redirects it is
[NelsonEU/arn0-tv](https://github.com/NelsonEU/arn0-tv). Its guide (docs/setup-tv.md there) says:

- It rewrites undocumented system preferences (`db/appfw/home_appid` and the main app-control entry, both from
  `com.samsung.tv.csfs` to the launcher's id) through native helpers run over `sdb`.
- Its runner is deliberately not published, and it was tested on one TV only (Tizen 6.5, one firmware). The guide
  says not to run it on other hardware and not to weaken its guards.
- A firmware update can undo or change the settings. It says to save a baseline of your TV's own values first, verify,
  then apply, and to restore the baseline before uninstalling the launcher.
- If Home is misdirected and `sdb` cannot reach the TV, its fallback is a Samsung Home entry in the launcher's own settings,
  and otherwise Samsung's support path.

I did not apply this. It changes system settings that I should not change on your TV, on a different model and Tizen
version than the one it was tested on, using code I do not have. If you want to attempt it yourself, rollback means:
read your TV's current values before touching anything, keep them outside the repo, restore them before uninstalling the
launcher, and have a way back that does not depend on the launcher (a second `sdb` route to the TV, or Samsung support).

## Where this leaves the idea

- **One search**: from the home screen and from inside the catalog (CH-, the Search key or the header's search
  button), zero Tizen lock-in, and no app switch. CH+ goes back to the home screen.
- **Boot into Secretary**: Workable with Autorun Last App, no system changes.
- **Home key to the launcher**: rewriting the TV's settings is unproven on this TV and risky. Coming back from the apps
  Secretary opened needs none of that ("Coming back after an app").

## Search

One search screen for the whole app (`src/search.tsx`), opened by the header's search button, the Search key and CH-,
on the home screen and inside the catalog (`EmbeddedHost.onSearch`). One Back returns where it was opened from,
whatever is typed: the home screen, or the catalog screen Secretary had opened (as first opened, never playing). The
text is kept: the next search opened without a query of its own opens on it (Clear empties it).

- **Layout**: the shared header on top (its search button carries the small bar); a compact keyboard in a glass panel
  on the right (six keys a row, letters then digits, then Space, Delete and Clear); on the left, the results as a grid
  of posters, four a row, with the focused title's name and line above them. Before anything is typed, the left side
  lists the recent searches (`sectv:recent-searches:v1`, seven at most) and "Clear recent searches".
- **As you type** (`packages/assistant/src/live-search.ts`): from two characters on, at most one request every 300 ms while typing, and
  always one for the last text. Starting a request aborts the one before it, and an answer that comes back after a
  newer request started is dropped. An answer for an earlier text stays on screen ("updating") until the latest
  arrives. The last 24 answers are kept, so Delete back shows earlier results at once. Requests go straight from the
  TV to the film, series and anime catalogs (`findCatalogs` in `packages/assistant/src/search.ts`), never to the home
  server: each catalog is aborted with the request or after 8 s, one catalog down still answers with the others, and
  when none answers the screen says "Search is not answering" instead of waiting.
- **Only the rows around focus** are rendered (the focused row, two above, two below); the grid scrolls by transform.
- **Navigation** (`src/search-nav.ts`): Left off the keyboard goes to the results (or the recent searches), Right off
  the results comes back to the keyboard row the remote was on; Up from the top goes to the header. OK on a header
  button leaves the search and does what it does on the home screen. Back leaves (from the header it first comes
  down to the keyboard). The microphone key still opens the TV's own keyboard, which can dictate.
- **Phone**: with the phone app (`PHONE_URL`, `docs/phone.md`) the panel shows the code that pairs a phone, and which phone types
  here once one is open. Done on the phone goes on to the results. A child's search shows no code. The phone is a remote too, and
  can pick who watches (`docs/phone.md`, "The remote").

## Glass components

`packages/tv-kit/src/glass` holds the floating translucent ("glass") components for the home screen: `GlassRoot`,
`Glass`, `Segmented`, `IconButton`, `DateChip`, `ListCard`, `MediaTile`, `Avatar`, `Fab` and `Scroller`. Import them by path
(`@secretary/tv-kit/src/glass/index.ts`), so a screen loads only the CSS it uses. The blur is faked: `blurBackdrop()` blurs
the page backdrop once and each surface shows its own piece of it, because a live `backdrop-filter` runs at about 15 fps on
the reference TV. Measurements are in `performance.md`.

See them in the design workbench (`pnpm design`, `design.md`).

## Home screen layout and keys

The home screen (`src/home.tsx`) follows the concept video: the one header (tv-kit `Header`, the same on every screen
and panel), with the person top left, the quiet buttons, and the clock last at the right edge; and one row of content cards running off the right edge (`src/cards.tsx`): the Assistant first, then Weather and
Calendar (one full card each), Recent, one card per app, and Add to home last. The assistant also sits under the cards,
in two modes (below). `src/nest-nav.ts` moves focus between them and is unit tested.

| Area | Where | OK does |
| --- | --- | --- |
| Profile | top left; under the name, an icon for Nuvio sync, or a line when something needs doing | opens the profile menu: what the TV is connected to in words, then Switch profile (or Sign in to Nuvio), TV settings, Theme, Spoken replies; Back closes it |
| Watch together, Search, Lights, Picture, Sound, Settings, Bell, Moon | top right, left of the clock, no fill until focused | the party; search; the mood strip under it, one icon per mood and "more" for the Mood panel, the button showing the active mood's icon (without SmartThings on the TV, a notice says it needs it); the TV's picture mode (a screen icon: bright for Dynamic, a moon for Eco), read on the TV itself; the sound system; Settings; the first open reminder in its card (the badge counts them); night mode's next mode, held its settings (below). Watch together shows only in a build with `PARTY_URL` set (`config.ts` `WATCH_TOGETHER`) |


| Assistant (first card) | the greeting, the open reminders and the last exchange | the **full conversation** (`src/conversation.tsx`, `ConversationOverlay`): the stage dims (`opacity` only, no runtime blur) and a multi-turn conversation thread opens with user bubbles on the right, Secretary's replies on the left, **inline recommended poster cards** directly under each watch reply (navigable and playable with the remote), a bottom status + `VoiceWave` dock, remote-clickable suggestion and follow-up chips, and Voice / Type / Full chat / Close controls. Opening it starts listening; Back returns to the screen underneath |




| Weather | a full card: now, the next 5 hours and the next 4 days | OK says it in the toast; the old forecast drop-down is gone |
| Calendar | a full card: today's date and the month, today marked | OK goes to the reminders (events come later) |
| Assistant dock (bottom bar) | fixed at the bottom centre across browsing screens (`Home`, `CatalogHome`, `Detail`, `Folder`, `Timeline`, `Mood`; hidden in `Player`, `Search`, `HubOverlay`, `Party` and profile sign-in) | the **page-tailored** dock (`src/conversation.tsx` `AssistantDock`, `src/assistant-context.ts` `tailorAssistant`). At rest it is **a ball and nothing more**: nothing on it changes while the remote moves. Once the remote has rested 4 s on something (`REST_MS`) it opens and suggests what to ask about it; the next key closes it. While it listens, thinks or answers it is open with what it is doing. Focused, it shows a live context badge (`For you`, `Cinema`, the focused film/show, `Lights`, etc.), a reactive `VoiceWave` orb, status or latest answer, and three remote-clickable suggestion chips tailored to the active page or title (`What's this about?`, `Something like this`, `Add to My List`, etc.), plus Voice, Type and Full chat buttons. Down at the bottom of a card, catalog home, film/series detail or Mood panel focuses the dock; Left/Right walks the orb, chips and buttons; OK runs a chip immediately or speaks; watch answers with multiple picks open into the full conversation with inline posters |
| Continue watching | right after the Assistant, while anything is left halfway: two stills, the last watched first | opens the card: everything left halfway in one row of large stills. See "The Continue watching card" |
| Recent | after Today, while there is an answer | goes back to that answer (the picks, the weather, the lights, the reminder, or asks again) |
| Cinema | a tall poster (the card's style); the label is one word, whatever the card holds | opens the card: every film; a film resumes or opens; with nothing in progress, tonight's picks |
| Shows | two stacked stills with the title's logo (catalog-kit `titleArt`, Fanart.tv, else the name) | opens the card: every show; resumes the episode or opens the show |
| Anime | a 3×2 grid of covers | opens the card: every title; resumes or opens the title |
| My List, genre rows | not cards of their own: rows under the picks inside each opened media card (`src/mylist.ts`, `src/discover.ts`) | The rows are drawn like the picks row: same tiles, and the focused title's caption (name, line, three lines of synopsis in a fixed panel with room of its own) under them (a line of synopsis). Down from the picks in an opened Cinema, Shows or Anime card goes to its My List (that kind's titles from the Nuvio library, cached per profile), then its genre rows , the stack sliding up by transform; OK on a title opens its page inside Secretary; Down from the last row reaches the end bar (Back to top; Recommend me: the assistant's picks as a row on the card, `src/recommend.ts`; See all: the catalog home for that kind). With something in progress the first row is Continue watching: large landscape thumbs with the title's logo (Fanart.tv), a thick progress bar, and the episode ("S1 · E5 · its name", a generic "Episode 5" left out) with the time left under it (bigger tiles for Shows and Anime than for films); the picks follow as a row of their own. Posters in the opened rows are 280×420. Up from the picks folds the card |
| YouTube | three wide thumbnails: the new videos of the channels the profile follows, else the first row of the viewer's own feed once signed in (Settings › Accounts › YouTube: their home feed, or their subscriptions), else what is popular (`NEST_YOUTUBE_API_KEY`); without either a one-line card. See `docs/youtube.md` | opens the card: the feed's rows; OK plays the video in Secretary, and "Open YouTube" opens its YouTube screens. A video that cannot play there opens in the TV's YouTube app (a view app-control with the PAYLOAD `v=<id>`, measured on the TV, else a plain launch; `NEST_YOUTUBE_APP_ID` if the TV's app id differs) |
| Nuvio collections | one card per collection of the profile, drawn as a media card: its folders' covers in the card style picked for it (a 3×2 grid by default, two stills when most covers are landscape), each folder's name on its cover (`src/collections.ts`, pulled with the Nuvio session, cached per profile) | opens the card in place, as Cinema does (see "Collection cards"). Cards are `nuvio:<id>`, so they can be styled, moved and removed like the others |
| Home | the lights, the room's lux, then the Mood panel's four moods | sets that mood (SmartThings from the TV) |
| Reminders | up to three cards and "+ Add reminder", kept on this TV | marks it done or open again; adds one with the TV keyboard. Left and Right at the card's edges go on to the cards beside it (the bell lands inside it) |
| Add to home | the last card, listing what was removed | puts that element back on the home screen; there is no such card while nothing is removed |

### The TV's apps

One card of the row, "Apps", or a shelf under the cards: Settings › Home screen › "Your TV's apps" (`settings.home.appsAs`), for
each profile. **One card is the default** (December 2026: the shelf alone replaced the first Apps card for a day). Either
holds the same (`src/shelf.ts`): the TV's apps, its connected HDMI inputs (Samsung, `src/tv-inputs.ts`) and **All apps**, eight tiles in all.
In the card they stand two to a line and fill its height, an odd one out over its whole line. The shelf is reached with Down from a card, Down
again goes to the assistant; it fades out while a card is open or the assistant has the remote.

- The apps are in the viewer's order; without one, those most people open come first. On Android a tile is the app's own
  banner, on a Samsung TV its icon and name (YouTube and Workspace with their own icons, `src/app-icons.ts`).
- **A long OK** on an app opens its menu: Move (Up and Down too in the card), Hide from the home, App details (Android), and
  the way to the other place, card or shelf. In All apps, "First of the apps" puts one there. The order is the profile's
  (`nest.appOrder`, `src/home-prefs.ts`); what is hidden is the TV's (Settings › Home screen).
- The `apps` card key stands for both, so taking them off, putting them back (Add to home) and the family manager's switch work either
  way. A child's profile has none.
- The tiles are flat: a frosted surface each would be eight more layers to blend under every move.

Left and Right move from card to card, a ring around the whole card. **The card picked stays in the middle of the screen**
while the row slides under it; the first and the last ones rest at the screen's insets, with no empty room beside them. That
is the one scrolling rule of every row in Secretary (tv-kit `centreScroll` and `rowView`, `grid.ts`): the titles of an opened
card, the catalog's rows, a show's episodes, YouTube's. The card picked grows 4% about its centre while the others step
back to 72% opacity and, behind a card of artwork, the glow moves with it (transform and opacity only). A row longer than the
screen has a mark right under it, a tick a card, with the current one in the accent; a child's home has none. Up to the header, or Down to the shelf
and the assistant, and back lands on the card that was left (`nest-nav.ts`, `Layout.col`).

**Play** on a card goes on with the first title in progress on it at once, whatever Settings says of resuming, and names it in the toast;
with nothing in progress it opens the card, as OK does. On a title of an opened card it plays that title.

List cards (Recent, Reminders, Add to home, YouTube without videos) are one panel as tall as the others, their lines on it; more lines
than fit scroll. The Home card shows only with SmartThings on the TV.

OK goes inside the card, on its first item. A long OK on
a card (`useOkHold`, 600 ms) opens its menu: on a media card the style menu with "Remove from home" as its last line, on
the others a menu with that one line. What the viewer removed or put back is kept with the profile, over what the family manager chose (`src/home-prefs.ts`,
`docs/nuvio-cloud.md` "Home settings"). Without an Anime card, anime in progress or in My List shows under Shows or Cinema;
the Assistant card stays. A card is removed or put back without restarting. Inside,
the arrows move within the card; past its left or right edge they go on to the card beside it (a card that opens across
the screen keeps its sides), Up from the top goes back to the card, and Back leaves it.

**Reduce motion** (`settings.general.reduceMotion`, off by default, validated in `mergeSettings`): catalog-kit
`applyLook` puts `data-sg-motion="reduced"` on `<html>`, and Secretary's CSS then drops the push-in, the step-back and
the open transition. The Settings row comes with the Settings work of wave 3; the workbench toolbar has the switch.

### Moving cards (long OK, "Move")

Both long-OK menus have a **Move** line (before "Remove from home"). OK on it lifts the card (a small scale on its own
layer) and the others step back; Left and Right swap it with its neighbour, and the row slides by transform as when a
card opens. OK keeps the order, Back puts the old one back. The Assistant stays first and Add to home last. The order is
saved for each profile under `nest.cardOrder` (catalog-kit `lib/home/order.ts`, which the phone app uses too): cards it does not know keep their default place, and
the saved keys of removed cards are kept so a card put back finds its place.

### The Continue watching card

One card for everything left halfway (`src/continue-card.ts`): films, shows and anime of the profile, the titles of the
device's other apps (Android, while Settings › Home screen has them) and Secretary's YouTube videos, the last watched
first. **Play** on the card goes on with the first one. A long OK on a title opens the menu it has elsewhere.

- **Tabs** above the opened card, where YouTube has its own: All, Movies, Shows, YouTube (`tabbed`), sixteen titles at most in
  each. OK on the card still lands on the first title; Up goes to the tabs, Left and Right change the tab at once, Down or OK
  goes into it, a second Up or Back closes the card. A tab with nothing in it is not there, and one kind alone has no tabs. An
  anime is a show, or a movie when it is a film. Closed, the card is back on All.
- One title alone fills the card, as a poster, until the viewer picks a style.
- It can be styled, moved and taken off like the others; its key is `continue`. An order saved before it existed leaves it
  in its place after the Assistant. The family manager and the phone app list it too.
- While it is on the home, the **folded** Cinema, Shows, Anime and YouTube cards show other titles, and what is in progress
  only where nothing else fills them. Opened, they keep their own Continue watching row. Taken off, they are as before.
- With the YouTube card taken off, no video is on it. A child's home has no such card.
- It comes and goes with what is in progress. The remote stays on the card it was on, and in an opened
  card on the title it was on: what was just watched moves to the front of its row, and the remote with it (`follow`).
- A video's title is on the line under its picture, never over it: most thumbnails have words of their own.

### Opening a media card

Cinema, Shows and Anime hold up to 8 titles each: what is in progress first, then the catalog's picks. OK opens the card
in place into its rows (`src/cards.tsx`, `MediaRow`). The opened rows come in as one piece: a fade and a short
slide (`nest-open-in`, 240 ms) while the folded tiles fade out; nothing in them moves by itself. The cards after it slide right by transform and every other card fades out
(opacity and transform only, on their own layers). Focus lands on the
first title. The focused title's name, its line (episode or year) and a line of its synopsis sit in a fixed
panel at the left under the row (from the catalog, or Cinemeta and Kitsu for titles in progress). Up or Back folds the card again.

### Collection cards

A Nuvio collection card opens like Cinema (`MediaRow` in `src/cards.tsx`; the card is a `media` column built in
`app.tsx` from `src/collections.ts`). The first row is the collection's folders, in the shape most of their Nuvio covers
have (poster, landscape or square; the row's look can still be picked), each with its name on the cover; OK on a folder
opens its page in the catalog inside Secretary (catalog-kit `NuvioFolder`). Under it, one row per folder holds that
folder's first 20 titles (the first page of each source the TV can read, taken in turn, as the folder page's All tab:
catalog-kit `lib/folder-titles.ts`). They load when the card is picked, from the catalog's own chunk (imported then, so
the addon client stays out of Secretary's first bundle and no chunk is split off for it), and the last load is kept per profile (`localStorage["nest.folderTitles"]`, the 40
folders seen last), so an opened card shows them on its first frame. A folder still loading, or that no source on this
TV can fill, has no row, and the remote never stops on one. Each folder's row keeps its own look (`<card>/<folder id>`
in `nest.rowLooks`) and the title menu works as in Cinema's rows. The end bar has no Recommend me: it names the
collection and its folders, then **Open collection** (the folder page at the first folder) and Back to top.

### Title menu (long OK on a tile)

Inside an opened Cinema, Shows or Anime card, a short OK on a title acts on the keyup (resumes it, or opens its page) and a
held one (600 ms) opens the title's menu: Open details, Play or Resume, Mark watched, Add to or Remove from My List (the
lines are catalog-kit's `titleMenu` with `tile`, without the ones that need the page). While OK is held a pill at the top right
(`HoldPill` in tv-kit glass) shows after 150 ms with a bar that fills, "Hold for options", then "Release for options";
a tap never shows it. The closed cards' long OK (below) shows it too. The rows under the picks (My List, genres) have the same menu, and on a pick it also holds "Remove from
suggestions" (`src/dismissed.ts`; the next trending title takes its place). Watched and My List reach the Nuvio account at once. Marked
watched, a title leaves Continue watching and the card's rows.

### What the Cinema, Shows and Anime cards hold

In this order (`src/media-picks.ts`): Continue watching, My List, tonight's picks, the genres, "Picked for you". A child's card
has the first two only.

- **What was watched is left out**, and so is a show that is up to date, until its next episode airs. What the assistant was
  just asked for shows whether watched or not. Collections keep every title, with a tick on the watched ones, so rankings and
  timelines stay whole.
- **No title is there twice**, in two rows or under two ids.
- **Folded**, the covers alternate between what is in progress (unless the Continue watching card is there) and My List, moving on at each turn. Tonight's picks only fill
  the places left (`src/card-covers.ts`).

### Opened card: rows, headers and looks

The opened card has no Open tile any more (the catalog runs inside Nest). The header names where the remote is, as a
breadcrumb with a count ("Cinema › My List  12 films") and a hint on the right; the first row is "Continue watching",
"Tonight's picks" or "For you". Every row below (My List, genres) is drawn like the first: the same tiles, and the focused title's caption (name, line, three lines of synopsis) in a panel with
room of its own. The row under the focused one is drawn dimmed, its label and the top of its tiles showing under the
caption, so Down has something to go to.

On a title in progress the menu also holds "Remove from Continue watching": it takes the title off Continue watching on this TV
and in the Nuvio profile (every episode's progress row; `forgetProgress` in catalog-kit's `resume.ts`).

The same long OK works wherever Continue watching shows:

| Where | Its menu |
| --- | --- |
| Continue watching on the Films, Shows and Anime pages (`catalog-kit/src/ui/Home.tsx`) | the same as on the cards; the other rows there have their look |
| A video in the opened YouTube card | YouTube's own (`src/youtube/menu.ts`, `docs/youtube.md`) |
| A title of another app (Android) | Open in that app, and Remove from Continue watching. The app is not told: Secretary keeps the name and the time on the TV, and shows the title again once it is watched again (`src/other-apps.ts`). A title of Secretary's own taken off, or marked watched, takes the other app's one of the same name with it |

A tile that is no title of Secretary's brings its lines itself (`own` in `src/cards.tsx`). A menu opens at the right, or at the left
when at the right it would cover the tile it is about.

Each row has its own look, set from the title menu's last line ("Row look", Left and Right or OK change it at once,
kept per row on the TV, `src/row-look.ts`): Poster, Landscape, Square, Highlight 4:3 (the catalog's row looks, `tv-kit/src/row-look.ts`,
`collectionlayout.ts`) and Ranking (big numerals beside the posters, the idea of Nuvio Legacy's ranking view; ideas only,
no code from it). Landscape and 4:3 tiles are as tall as the poster and as wide as their art (16:9, 4:3), so a still fits whole; they use
the title's background art (the artwork service's when the catalog has none).

### Film page

A film's page (catalog-kit `Detail`) has a "More like this" row under the panel: titles of the film's first genre
(`similarUrl`, `pickSimilar` in `cinemeta.ts`), Down from the actions, OK opens that title and Back comes back to the
film. While plugins search, the sources line is one calm sentence ("Searching · 2 of 6 answered · 120 found so far",
`searchsummary.ts`) instead of each provider's state, and the Sources button shows its count only once the search is done.

### Loading screens

One loading screen per title (`LoadingScreen` in catalog-kit): the bird, the title, a status line, the source's badges and
a bar. The page waiting for its details, a page opened from Continue watching finding a source, and the player preparing
the stream all show it, so only the words change (the player's copy is `calm`, so the bird does not bloom again, and art
already shown comes back at once). The catalog chunk opening in Nest shows the bird alone. They show the boot
splash's secretary bird (`BirdLoader` in tv-kit glass, drawn from `bird.ts`, a copy of the drawing in `index.html`; keep
them in step). It blooms, then breathes, and fades in only after 220 ms, so a quick load never flashes it. A page waits
for the title's meta (seasons, episodes, runtime) before it shows anything, so it never appears at "0 seasons" and jumps;
a catalog slower than 6 s shows what it has.

### Settings

Nest's header has a Settings button (sliders icon, left of the bell): it opens Settings (`catalog-kit/src/ui/HubOverlay.tsx`,
`hub: { tab: "settings" }` in `CatalogConfig`; Back returns to Nest) under Secretary's own header, which Up from the
tabs reaches. Its categories are tabs (`SETTING_TABS` in `catalog-kit/src/lib/settings.ts`); Left and Right on them show
the next category, Down goes into its lines, and only the lines around focus are drawn:

| Tab | What is in it |
| --- | --- |
| Playback | Resume from Continue watching, skipping intros, Up next, the pause panel, spoiler protection (off by default: the still and synopsis of unwatched episodes are bands, titles stay readable); audio and subtitle languages; how YouTube videos play |
| Picture and sound | What the TV can do, and which sources go first for it (below); on an Android box, louder voices and softer loud scenes (`docs/android.md`) |
| Sources | How a source is picked (start after, remember my source, file sizes, list order, the autoplay patterns), then the repositories, debrid keys and addons |
| Home screen | Secretary's feature switches (below), the Home button, and the TV's apps: as a card or a shelf, then one line per app that OK hides or shows |
| Appearance | Language first (`docs/language.md`), then colours, fonts, clock and movement, the collection looks, night mode (below) |
| Automation | Movie lights, then with SmartThings set up its light effects, moods, routines and lights (`launcher/src/smartthings-settings.tsx`); without it, what is missing |
| Accounts | Who is asked at start, the watch trackers and YouTube (`launcher/src/accounts-settings.tsx`, `docs/simkl.md`, `docs/anilist.md`), then the phones (`docs/phone.md`) |
| System | New versions (`docs/releases.md`), what the TV can do, and "Restore default settings" (a second OK confirms) |

Lines under one heading are a `group` (`SettingItemDef.group`, `HostSettingRow.group`): the heading shows over the first of them, takes no
focus, and scrolls with the list. What Secretary knows and the catalog does not (YouTube, SmartThings, accounts, phones, updates) comes as
`HostSettingsPart`s (`catalog-kit/src/host.ts`), each naming the tab its lines go to, after the tab's own.

**Picture and sound** (`catalog-kit/src/lib/picture.ts`) is kept for the TV, like the lights, not for the profile. All of it orders sources and
hides none; the preview beside each line is the ranking itself at work on five made-up copies of a film.

- **HDR**: Prefer puts it first among sources of the best resolution. Avoid tries it only when there is nothing else in the viewer's language.
- **Dolby Vision**: on Automatic, a source that has nothing under it (no HDR10) goes last where the TV has no Dolby Vision, as its colours come
  out wrong; no Samsung TV has it. A source says so itself, or is from a disc, where HDR10 is always there. Avoid puts every Dolby Vision
  source last.
- **Highest quality**: Automatic is what the TV shows; 1080p keeps 4K for last, for a slow connection; 4K counts it whatever the device says.
- **Sound**: surround or stereo first among sources with the same picture.
- **Match the film's frame rate** (Android, `docs/android.md`).

What Settings keeps for last is not taken up again from an earlier title or episode either (`lib/sourcepref.ts`), unless the viewer picked it by
hand. The next episode is ranked by the same rules as Play (`lib/viewerrules.ts`).

Secretary's own preferences are the `home` section of the same settings (`sectv:settings:v1`), read by the launcher
through `launcher/src/features.ts` and kept in step with `onSettings`:

- **Reminders**: off hides the Reminders card, the bell's count and reminders in the assistant's greeting. Nothing is deleted.
- **Home notifications**: off, SmartThings changes are neither toasted nor kept in the Recent card.
- **Spoken replies**: as Blue on the home screen. Needs `NEST_GEMINI_API_KEY` in `.env.tizen`; without it Settings says why
  and the profile menu leaves the toggle out. Settings saved before this kept it in `nest.speak` ("0" off); that key is
  still read until the setting is saved, and still written, so an older build agrees.
- **Listen when the assistant is focused**: off, the microphone waits for OK or the mic key. Needs `NEST_GEMINI_API_KEY` or
  `NEST_GROQ_API_KEY` in `.env.tizen`; without either key, voice is off and Settings says why.
- **Apps**: only the ids hidden are stored (`home.hiddenApps`), so an app installed later shows on the shelf.

"Resume from Continue watching" decides whether OK on a title in progress plays it at once or opens its page first; the
Nest menu's "Play" always plays.

### Night mode

A darker, warmer screen (`catalog-kit/src/lib/night.ts`), kept for the TV and not for the profile. It took the place of the Dim setting; what
that was on carries over, without the tint and without films.

- **The layer:** one flat element over everything Secretary shows (`.nest-dim`), the film, its subtitles and its controls included. The dark
  and the tint are worked out as one colour, so the TV blends once, and it is hidden while night mode is off. It darkens the picture and not the
  backlight, which no page can reach; other apps and the TV's own menus stay as bright as they were.
- **The moon**, last in the header on every screen that has it: OK goes from off to on to automatic, each with its own icon (a plain moon, a
  full one, one with an A), and a notice says what was set and until when, as automatic by day looks like off. The bar under it says the screen
  is dark now. OK held opens Settings on night mode's lines, and Back returns (`tv-kit/src/use-hold.ts` `useButtonHold`).
- **The brightness** is a slider for Left and Right, 20% to 90% in Settings › Appearance, and up to 100%, which is off for now, in the player's
  Picture (Down) and the control centre (a held CH+), where OK on it is on or off. Those two have the mode under it.
  `lib/nightswitch.ts` is the one hand for all of them. If films were left out, darkening from there takes them in.
- **Automatic** goes by the hours (22:00 to 07:00 unless changed), or by the TV's light sensor through SmartThings (20 lux or less); without a
  sensor that follows the hours too. A press on the brightness meanwhile holds until the hours change next; a change of mode forgets it.
- **Its level** stays when the slider is walked up to 100%: the next OK, or the next evening, goes back to it.
- **The warm tint** lifts black too, as any layer over a picture does: a film's black bars turn a very dark brown. Off keeps them black.
- **A child's home** follows it and has no moon, nor the lines in the player.

### Card styles (long OK)

A long OK (held 600 ms; `useOkHold` in tv-kit, as the catalog's collection rows) on Cinema, Shows, Anime or a collection opens a menu
beside it: Poster, Stills, Grid or Row, then Move and Remove from home. Every card of the row is 540 px tall, whatever its layout (the sizes went in December 2026: they made heights differ; a saved one is ignored). The card previews each line as the remote
reaches it; OK keeps it, Back puts the old style back. Styles are saved on the TV (`localStorage["nest.cardStyles"]`,
`src/card-style.ts`); the defaults are today's (a poster, two stills, a grid). A short OK on such a card acts on the
keyup, so the hold can be told apart; OK everywhere else still acts on the keydown. Up from a card goes to the header. The cards drawn are those
around the screen.
Trending titles come from the catalogs straight from the TV once a day (`localStorage["nest.trending.2"]`).

Focus starts on the first card. CH- or Search opens search from anywhere, CH+ jumps to the Search button, the microphone
key asks Nest by voice (see "Room microphone"), Green cycles the theme (automatic, Daylight, Night), Blue mutes spoken
replies, and Back twice leaves. None of it needs a server (see "Ask Nest on the TV").

## Ask Nest, weather and Daylight

Ideas taken from a light, glassy TV concept video: an assistant panel with a voice wave, answers that lay out titles next
to it, an artwork-coloured glow, a weather and calendar cards, a clock, a Recent row and a light theme. Its shopping flow is
out of scope, and so are its small grey text, large soft shadows and all-white screen at night.

- **Secretary conversation & dock** (`src/conversation.tsx`, `src/conversation-nav.ts`, `src/assistant-context.ts`): full-screen mode is a scrollable multi-turn chat thread (scrolled by `transform` only) that keeps every turn, renders recommended media titles (`turn.results`) inline as selectable `MediaTile` poster rows right beneath each answer, and offers context-aware follow-up chips (`Play the first one`, `Something lighter`, `Add first to My List`, etc.) at the bottom so every turn can be driven by voice or the remote. The compact bottom dock stays available across home and catalog browsing screens (`CatalogHome`, `Detail`, `Folder`, `Timeline`, `Mood`) and adapts its badge, prompt hint and suggestion chips to the page and focused title.

- **One ball, which opens into a line** (`VoiceWave.tsx`, `wave.ts`): to listen or to speak it parts into a row of dots, which
  rise into bars with the voice, from the middle outwards, and close into the ball again. Blue for the viewer, warm for
  Secretary. Flat, and never thinner than a dot: the three hairlines and the glossy ball it had until January 2027 came out as
  dashes and a big white disc on a Shield with a projector.
- **The wave follows the voice.** While the room microphone records, each frame's level drives it (`record(onLevel)`);
  while a spoken reply plays, a loudness envelope worked out from the WAV before playback does (`envelope()` in
  `src/voice.ts`, 50 ms steps), so the audio never goes through Web Audio and `setSinkId` still picks the speakerphone.
  `setWaveLevel()` writes each bar's place and height straight to the DOM (no Preact render), with fast syllabic attack (`visualRms`, 42 ms frames, noise-gated `levelOf`) and smooth release, plus a colour for each of the two (`glass.css`).


- **Answers take the stage**: titles from a watch prompt replace the apps and reminders on the right, four posters
  across, until Back. Every answer also becomes a card in **Recent** (bottom left, before Continue Watching), with home
  alerts from SmartThings ("the vacuum finished"): Watch, Reminder, Lights, Weather, Briefing and Home cards.
- **Watch prompts** (`packages/assistant/src/intent.ts`): "play dune", "show me a comedy", "something for tonight",
  "find me scary anime". A named title is searched; a kind or genre alone browses Cinemeta's top catalogs (Kitsu's
  trending or popular for anime).
- "light theme", "dark mode" and "auto theme" are answered on the TV, and so is a light, a scene or the vacuum by name
  (SmartThings from the TV).
- **Glow**: the focused tile gets a halo in its artwork's colour. The colour is read straight
  from the artwork's host; where it cannot be read, the glow is the kind's own tint (`KIND_TINT`).
  The halo is a blurred canvas drawn once per colour, moved and faded with transform and opacity.
- **Daylight** (`drawBackdrop(tint, "day")` and the `sg-day` class): pale glass on a lavender and pink wash. Automatic
  by default (07:00–18:59), Green or a theme prompt changes it, and the choice is kept in `localStorage["nest.theme"]`.

## Ask Nest on the TV

The answers live in `packages/assistant` (`route()`), and Nest runs them directly on the TV (`src/brain.ts`), keeping the
last 8 turns in memory with no server call:

- **Reminders** added through the assistant are kept on the TV (`localStorage["nest.reminders"]`, shown as
  "Added on the TV"). Due phrases ("in 20 minutes", "tomorrow at 8", "at 18:00", "tonight"), before the task or after it, resolve to a timestamp and
  show a 6 s toast (plus a Recent entry) when due, waiting until playback ends if AVPlay is open.
- **Lights** go to SmartThings from the TV (`runLights()` in `src/home-control.ts`): the movie scene picked in Lights or
  a scene with a fitting name ("cinema", "warm", "off"), else every light at 15 %, 70 % or off.
- **Routines** ("goodnight", "movie night", "good morning") combine effects in one answer: "goodnight" turns the lights
  off, reads tomorrow's forecast and counts open reminders; "movie night" sets Cinema lights and opens tonight's films.
- **Watch prompts and the search** ask the catalogs straight from the TV; "what was I watching?", "resume Severance",
  "show my list" and "add this to My List" act on Continue Watching and My List directly without a model call. Pressing
  **Recommend me** on an opened media card's end bar (`src/recommend.ts`) scores genres from Continue Watching and My
  List first (leaving out watched and dismissed titles) and writes a one-line reason beside the orb ("Because you watched
  Severance · Sci-Fi").
- **Title questions** ("what's this about?", "is it any good?", "who's in this?", "catch me up", "what's the next
  episode about?") answer about the focused card or tile from catalog metadata (`packages/assistant/src/title-qa.ts`),
  even without Gemini, and strip unwatched episode synopses beforehand whenever Settings › Playback › Spoiler protection
  is Blur or Hide.
- **The weather** ("what's the weather", "what's the weather tomorrow", "is it cold tonight", "do I need an umbrella") is
  answered from the forecast (now, the next hours and tomorrow), with no Gemini call.
- **Follow-ups** (`packages/assistant/src/followup.ts`, `src/brain.ts`): `localBrain` passes the last four turns (including
  any titles shown) to `route()`. Ordinal selections ("the second one", "play the first one") resolve locally from the
  latest watch turn with no model call; comparative and pronoun follow-ups ("something lighter", "who's in it?", "is it any
  good?") use multi-turn Gemini context when a key is set and fall back offline when it is not.
- **Gemini** (structured intent routing when no local rule matches, free questions, the briefing, voice and spoken
  replies) needs `NEST_GEMINI_API_KEY` in `.env.tizen`. Unmatched phrasings ("I'm in the mood for Miyazaki", "don't let
  me forget the laundry") ask Gemini for a validated JSON intent (`responseSchema` in `packages/assistant/src/schema.ts`)
  before falling back to the canned briefing. It has its own name because `tizen.mjs` also reads `.env`, and a `GEMINI_API_KEY` kept there must not end up in a `.wgt`
  unasked. The key ships inside the package: restrict it to the Generative Language API. Without `NEST_GEMINI_API_KEY` or
  `NEST_GROQ_API_KEY`, voice and auto-listen are off and Settings › Home screen explains why.
- **Eval set** (`packages/assistant/test/fixtures/eval-prompts.ts` and `eval-prompts-fr.ts`, `eval.test.ts`): 80-odd prompts and
  near misses in English and as many in French, checked offline by `pnpm test`. To measure a real Gemini model's latency and 140-character / plain-text compliance on the
  free-text prompts, run `NEST_GEMINI_API_KEY=... pnpm --filter @secretary/assistant eval` (`test/eval-live.ts`).

### In French

On a French page (`docs/language.md`) the assistant understands French and answers in it, saying "vous". Nothing is translated on
the way: each parser reads the prompt with a table of words, its English one beside it and the French ones together in
`packages/assistant/src/french.ts`, a chunk that loads with the French texts and only then (`src/french.ts`).

- **English still works there.** A prompt is read with the French words first, then with the English ones if it has an English
  word in it (`ENGLISH_IN_IT`). On an English page only the English ones are tried.
- **Matching** is on the prompt without accents, hyphens or curly quotes, as a remote seldom types them; a title is searched for as
  it was typed (`hear`, `vocabulary.ts`).
- **Suggestions are prompts.** A chip is sent as it reads, so its French has to be understood: `test/chips.test.ts` tries each
  against its English.
- **"Ça"** is both "this" and "it": it is the title whose page was opened last, or the first one shown since.
- **"Bonjour"** is the morning's routine before noon, and a hello after.
- **Reminders** have the days of the week as well ("samedi à 10 h"), which English does not.
  A saved one keeps the time itself, so its label follows the language (`dueLabel`).
- **Whisper** is told that it hears French; **Gemini** gets its instructions in English and is told to answer in French. It reads replies
  aloud in the language they are written in.
- To add a word, add it to the table in `french.ts` and a prompt with it to `eval-prompts-fr.ts`.

## Weather

`src/weather.ts`, Open-Meteo straight from the TV (no key, CORS open). The place is the SmartThings home's coordinates
(`locations()` in `packages/smartthings`, looked up once a day), else `WEATHER_LAT`/`WEATHER_LON` or `WEATHER_CITY` from
`.env.tizen` (a city is geocoded once). Both are kept in `localStorage["nest.place"]`; when SmartThings is down the last
home still serves. The forecast (now, the next 6 hours, today and 3 days) is refreshed every 30 min and kept in
`localStorage["nest.weather"]`, so the weather card has it from the first frame after a restart (not when older than
3 h). Without a place there is no weather. Icons are one-colour line glyphs drawn as CSS
masks, so they take the theme's ink.

## Room microphone

A speakerphone on the TV (a Jabra Speak 510 here) can be Ask Nest's microphone and speaker, so nobody has to hold
the remote up to their mouth. It has to be connected to the TV, by USB or Bluetooth. Over Bluetooth the reference TV lists the microphone as
`Jabra SPEAK 510 USB (bluetooth voice)` and the speaker as `BluetoothMedia (bluetooth media)`, so the speaker label has
no product name and `ROOM_DEVICE` also matches "bluetooth". Pair it in the TV's Bluetooth speaker list; the voice
profile is what makes the microphone appear.

- **Flow** (`src/voice.ts`, `listen()` in `app.tsx`): the microphone key (or OK on the assistant) records from the first input
  whose name looks like a speakerphone ("Jabra", "Speakerphone", "Conference"), else the default input. The clip ends after
  1.2 s of quiet following speech, after 6 s with no speech, at 15 s, or on the key again. Nest encodes it as 16 kHz WAV
  with Web Audio (Gemini does not list WebM, and MediaRecorder varies on TVs) and transcribes it straight from the TV: with
  `NEST_GROQ_API_KEY` it sends the clip to Groq's Whisper first (`transcribeGroq`, about 0.4 s against Gemini's 1.9 s on
  2026-11-20) and falls back to Gemini (`NEST_GEMINI_API_KEY`) when Groq refuses; answers and spoken replies stay on Gemini. Noise never becomes a question:
  a clip needs 250 ms of voice-level sound to be sent at all (`MIN_SPEECH_MS`), and Groq's segments with a
  `no_speech_prob` of 0.6 or more are dropped (Whisper otherwise invents "Thank you." from silence). Either way Nest says
  "Couldn't hear anything" and nothing reaches the assistant. Entering the assistant hides earlier exchanges from it. Nest then answers on the TV like a typed prompt (`send()`).
- **Spoken replies & split TV/Bluetooth audio**: voice and chip replies with `NEST_GEMINI_API_KEY` synthesize the reply on the TV as WAV (`speak()` in `packages/assistant`), display the text answer immediately while audio prepares, and route playback to the Bluetooth / speakerphone output via `HTMLAudioElement.setSinkId` (`pickRoomSink` in `src/voice.ts`, skipping built-in TV/HDMI outputs). When a film or episode starts in `AVPlay`, Samsung Tizen's master Sound Output is kept on the TV speakers / soundbar (`ensureTvSoundForMedia` in `src/home-control.ts`, running a `"TV Speaker"` / `"TV Sound"` SmartThings routine or `samsungvd.soundFrom`), so movies play on the TV while Secretary's voice stays on the Bluetooth speaker. Blue mutes or unmutes spoken replies, as does Settings › Home screen ("Spoken replies").
- **Bluetooth hot-plug after boot**: `watchAudioDevices` (`src/voice.ts`) subscribes to `navigator.mediaDevices` `devicechange`, unlocks empty device labels after hot-plug, invalidates any cached default-mic stream when a Bluetooth/room speakerphone (`ROOM_DEVICE`) appears, re-enumerates before every recording and spoken reply, and shows a toast (`Bluetooth speaker ready for Secretary`) without restarting the app.



- **Fallbacks**: without `NEST_GEMINI_API_KEY` or `NEST_GROQ_API_KEY`, or if the TV gives the app no microphone, auto-listen
  is off and OK or the mic key opens the TV keyboard instead.
- **Privilege**: `http://tizen.org/privilege/mediacapture` in `tizen/config.xml.tpl`.
- **On Android** none of this runs: the device's speech service listens through the remote (`docs/android.md`, "Mic button").
  `listenWay()` (`src/features.ts`) says which of the two it is, or the keyboard, or the search for a child.

### Checking a TV

Verified on the reference TV (GU43DU7199UXZG, Tizen 9, Chromium 120) on 2026-10-31 with a Jabra Speak 510 on USB:

- The TV lists it as both input and output (`usb-0b0e_Jabra_SPEAK_510_USB_... (usb audio)`). `getUserMedia` succeeds
  with the mediacapture privilege, and the track is the Jabra. Web Audio runs at 44.1 kHz with `createScriptProcessor`.
- Spoken prompts went end to end: "Remind me to water the plants" added the reminder, and "Play the movie Avatar"
  showed the titles. Gemini punctuates transcripts like dictation, so `transcribe()` drops a closing full stop
  (otherwise it lands in the reminder text).
- Spoken replies play on the Jabra (`setSinkId`) and were heard. The first try was silent for about 25 s: the server
  asked `gemini-3.6-flash` first, which took 16 s for one sentence (the lite models answer in under 1 s). With the lite
  models first and 8 s per model, a briefing with its 9 s spoken reply comes back in about 6.7 s.

Again on 2026-11-01 with Gemini called from the TV (`NEST_GEMINI_API_KEY`) and the live wave, three prompts spoken at the
Jabra:

- The wave followed the voice while listening (cool ribbons, height 0.33 on average, up to 1.09) and the reply while it
  played on the Jabra (warm ribbons, 0.81 on average, up to 1.17), and went back to idle after each.
- "What's the weather?" and "Remind me to water the plants at 6" were transcribed and answered about 1.2 s after the
  speaker stopped. The spoken reply then took another 4-4.5 s to arrive from the speech model; the wave stays on
  "thinking" meanwhile.
- "Give me a briefing" was taken as a title to search, since "give me" leads a watch prompt. The intent parser now
  leaves the briefing, news, summary, weather and forecast alone.
- One press heard nothing for 6 s and said "Didn't hear anything", as designed.
- Over the 3 minutes, 21 of about 11,000 frames were over 50 ms (worst 333 ms): a new AudioContext per recording, the
  reply's base64 round trip and a new Recent card arriving with each answer. docs/performance.md, "Voice", has the fixes.
- The briefing had no voice because Gemini's free speech quota was used up (429 from both speech models).

To check another TV, plug in the speakerphone, deploy Nest with the privilege above, and run:

```bash
node ../tv-kit/scripts/cdp.mjs <port> eval "navigator.mediaDevices.getUserMedia({audio:true}).then(s=>navigator.mediaDevices.enumerateDevices()).then(d=>d.filter(x=>x.kind==='audioinput').map(x=>x.label))"
```

A list with the speakerphone's name means Nest can use it. A rejection (NotAllowedError, NotFoundError or no
`mediaDevices`) means that TV keeps the microphone to itself: type to the assistant instead.

## Kids mode

A profile the family manager marked as a child's (`docs/nuvio-cloud.md`, "Home settings") gets a home of its own.
`catalog-kit/src/lib/profilemode.ts` is the one place that says so; `kidsMode()` is also true while it is not known.

- **Home:** the children's collection (`sectv:kids`), Cinema and Shows with what is in progress and My List only, and the
  weather. Cards cannot be moved or taken off.
- **Lists, search and title pages** come from the addon on the profile's own Secretary Edge address and from no other,
  even when the profile has more. A title it does not know has no page text. Streams come from every source as before.
- **Not there:** the day's titles and genre rows, the catalogs' own rows, "More like this", story timelines, Recommend me,
  the assistant (the mic button of an Android remote opens the search instead), YouTube, Apps, reminders, Watch together,
  Settings, the control centre and night mode's controls (the TV's night mode itself applies).
- **The way out** is the avatar, which opens "Who's watching?" without Sign out and Add account. They come back once
  another profile is picked. When a child's session ends, that screen opens too, and Back does not leave it.
- **It fails closed:** a profile new to this TV shows nothing until its settings are read, and says so when
  Nuvio does not answer (OK tries again, Back switches profile). After that the last answer is kept, also offline.

It is not a lock. A profile without a PIN is one press away, the remote still opens the TV's other apps, and nothing
checks a stream's age rating.
