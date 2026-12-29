# YouTube on the home screen

Secretary has YouTube screens of its own: a home, the channels followed, search and a player, with no Google account needed. The YouTube
card on the home screen shows what was left halfway, the new videos of the channels the profile follows and Watch later, then a
Google sign-in's own feed or what is popular. OK plays a video inside Secretary. The phone app shows the same rows, searches and
plays through the TV (`docs/phone.md`, "YouTube").

The client is `packages/youtube` (sign-in, Data API, InnerTube). The card's data, cache and fallbacks are in
`packages/launcher/src/youtube.ts`. The Settings lines are in `packages/launcher/src/youtube-account.tsx`.

The card's rows (`packages/launcher/src/youtube/card-rows.ts`): Continue watching with how far each got, New from your channels,
Watch later, then the feed. A video watched to its end is on none of them, and none is there twice. Folded, the card shows two
videos left halfway at most, then the new ones.

## Why not TizenTube

TizenTube (GPL-3.0) is JavaScript that TizenBrew injects into YouTube's own TV web app (youtube.com/tv). It hooks the
page's `window._yttv` and reuses its signed-in session and InnerTube client, to remove ads and add SponsorBlock. None
of that can feed another app, and its code can't come into this MIT repo. Secretary takes the idea instead: it calls
InnerTube itself, signed in the way the TV web app signs in.

## The screens

`packages/launcher/src/youtube`, a chunk read when YouTube first opens (`host.tsx`). `app.tsx` there holds the parts under one
line of tabs (`tabs.tsx`), the screens one over the other above them, so Back comes down on the video one was opened from, and
the one player they share. Left and Right on the tabs change the part; each keeps its place. A video opened from Secretary's home
has no tabs under it: Back goes home.

| Screen | What it has |
| --- | --- |
| Home (`home.tsx`) | Continue watching, New from your channels, Watch later, more like the last video, History, then the Google feed or what is popular. No video is there twice, but in the history, and none watched to its end. With no channel followed: subjects to pick from, each with channels to follow and videos of the last month |
| Channels (`channels.tsx`) | The channels followed, with their picture and newest video: all, a group, the quiet ones, or ideas for more |
| Search (`search.tsx`) | Secretary's keyboard (`launcher/src/keyboard.tsx`), three channels at most, then videos |
| Channel (`channel.tsx`) | Follow, and its videos, the next page as the remote comes near the end |
| Player (`watch.tsx`) | Play and pause, 10 s jumps, from the start, speed, subtitles, Watch later, follow; related videos under it and at the end |

- **A long OK on a video**, here or in the home's opened card, opens its menu (`menu.ts`): off Continue watching, Watch later, its
  channel, follow, out of the history, the YouTube app. Off Continue watching, a video stays in the history with its place, and
  comes back once it is watched again.
- **What a profile keeps** is `library.ts`. The channels and Watch later go to Nuvio (`secretary-tv-youtube`), and so do the
  groups and the quiet channels (`secretary-tv-media`, `docs/nuvio-cloud.md`); the history (200 videos, with the place each
  stopped at), the channels' pictures and the player's settings stay on the TV.
- **Settings › Playback:** skipping sponsors (on), speed, subtitles, clearing the history.
- **A child's profile has none of it:** no card, no screens, no settings, nothing asked of Nuvio.
- A video whose owner forbids embedding opens in the YouTube app. Without `NEST_YOUTUBE_PLAYER_URL` every video does.
- What SponsorBlock marked shows on the time bar and is jumped over once: going back into it plays it.

### Channels

- **OK on a group** changes the order of its channels: newest video first, by name, most watched first (kept for the profile).
- **A long OK on a channel**, here, in Search or among the ideas, opens its menu (`menu.ts`).
- **A group** (`group.tsx`) is one of the ready ones, one in use, or a name typed on the keyboard; a channel is in one at most. The
  ready ones are kept under their English name and shown in the viewer's language. A typed name finds a group that is there
  already, whatever its capitals and accents. A group with no channel left is gone.
- **A quiet channel** is still followed, and its videos are left out of the new ones, here and on the home's card.
- **Ideas** (`ideas.ts`): for a subject, YouTube's channels for a few words in the viewer's language, the best followed first
  (a single word finds channels of any country); and the channels YouTube puts beside the last four videos watched.
- **A channel's picture** comes from its own page's search tab, 28 KB where the page with its videos is 150. It is asked for once the remote
  rests, for the channels in view, one after the other, and kept.

**Bringing in the channels of a Google account** (`import.tsx`, "From Google" beside the groups). The viewer types a code on their phone;
Secretary reads the list once, all of it ticked, and follows what is left ticked. A sign-in made for this is not kept, and is ended at Google
as soon as the list is read; on a TV that is signed in to YouTube already (Settings › Accounts, "Home feed") there is no code. YouTube's TV client
gives the whole list in one answer (`packages/youtube/src/account.ts`): tried once with a real account on 2026-12-25, 894 channels in 1.2 MB.
Its order is YouTube's.

**Hundreds of channels.** The feed of a channel is 15 KB, and 50 to read through. So 60 are read in one go at most, those never read
first, and the rest a minute later each time, not while something plays: 894 channels take a quarter of an hour the first time. After that a feed is read
again after an hour when the channel posted within two weeks, 12 hours within three months, else three days; with no video, a day. Above a hundred
channels, only the newest video of each is kept once it is a month old. What comes in does not move under the remote: the list of
channels keeps its order while the remote is in it, a row of videos keeps the one it is on, and the home's card waits until it is closed.
`docs/performance.md`, "894 channels", has how a Chromecast HD copes.

The workbench has all of them on made-up videos ("YouTube", "YouTube · channels", "YouTube · import" with 894 channels, "YouTube · search"
and so on).

On a Samsung TV (TU50CU7025, Tizen 8) on 2026-12-25, signed out of Nuvio, with keys sent over the inspector:

| What | Result |
| --- | --- |
| New videos of three channels, from their feeds | shown on the home card |
| YouTube home, from the card | 0.4 s |
| A search, once typed | 0.7 s |
| A channel | 0.4 to 0.5 s |
| A video from Continue watching | starts at its place; first picture after 12.6 s, with a player page that does not load ahead yet |
| A sponsor of 87 s marked on SponsorBlock | jumped over, and said so |
| Jump, pause, speed, related videos, Back | as they should |

YouTube's player showed English subtitles by itself, whatever the profile's setting, and on the Samsung TV it still did once the page
put them away at the start of a video. On the Chromecast that was enough, also with the Samsung TV's name, a slowed processor or
YouTube's own memory of them set to on, so the Samsung TV's reason is not known. The page now looks every second while a video plays
and takes off subtitles nobody asked for: forced on inside YouTube's player on the Chromecast, they were gone within a second.
On the Samsung TV the video that had shown them ran without, 10 s in (one video, one capture).

On a Chromecast HD (Android TV) the same night, with keys sent as the remote sends them for the player and Back:

| What | Result |
| --- | --- |
| New videos of three channels on the home card, search, a channel | as on the Samsung TV; a search 0.5 s, a channel 0.3 s |
| A video from Continue watching | starts at its place; first picture after 10.3 s |
| The same sponsor, jump, pause, speed, related videos, Back | as they should |
| English subtitles nobody asked for | there too |
| The video left and opened again, three times | first picture after 3.4 to 3.7 s; 250 to 310 MB of memory free each time, no less at the end |
| Home during a video | the sound stops at once; back in the app the video waits, paused at its place, and OK plays on |
| A related video | first picture after 3.2 s |

**The device restarted once**, seconds after a video was opened for the second time. Its record (`dumpsys dropbox --print
SYSTEM_LAST_KMSG`) names a fault of the Chromecast's own kernel, in what saves files (f2fs): `__is_cp_guaranteed` called from
`f2fs_merge_page_bio`, while files were written in the background. That is [CVE-2025-40054](https://osv.dev/vulnerability/CVE-2025-40054),
fixed in Linux 5.15.217; the device had 5.15.196 (build UTTA.260813.002). Any app that writes files can meet it, and only an update
from Google takes it away. The same steps did not bring it back.

Frames are in `docs/performance.md`, "YouTube screens". **Not tried:** the remote itself, subtitles on a TV,
whether the TV's screensaver stays away during a video, and `secretary-tv-youtube` on Nuvio Cloud.

## The player page

A video can play inside Secretary, in YouTube's own embedded player with its controls hidden. That player refuses a page
without a web address (error 153), and an app on a TV is one, so it runs in a small hosted page: `packages/edge/player`.

| Part | Where |
| --- | --- |
| The page: takes commands, tells its state four times a second | `packages/edge/player/public/player.js` |
| Secretary's side, one player for both devices | `packages/launcher/src/youtube/player.ts` |
| Samsung TV: the page in an iframe, sandboxed so it can neither open windows nor leave | `frameLink` |
| Android: the page in a second WebView, under Secretary's | `shellLink`, `YoutubeView.kt` |
| Test view | `packages/launcher/src/lab/youtube.tsx` |

- **It is a Worker of its own**, with no code, data or secret. It runs YouTube's script, which must not share an address with
  Secretary Edge's `/setup`. `pnpm player` in `packages/edge` deploys it. Then `NEST_YOUTUBE_PLAYER_URL` in `.env.tizen` is
  the address it prints, with `/player` at its end. Without it videos open in the YouTube app.
- **Android never shows it in Secretary's own WebView:** the bridge to the device is open to every frame there. The second
  WebView has no bridge; the shell reads the page's state and hands it commands.
- The page tells whether the TV's own interfaces (`tizen`, `webapis`, the bridge) reach it. If they do, Secretary closes it.
- A video whose owner forbids embedding fails with 101 or 150 (`forbidden`), and can still open in the YouTube app.
- **Subtitles** and loading ahead came to the page on 2026-12-25. An older page that is still published goes on playing: it
  says nothing of subtitles, and the button for them is then left out.
- Ads are YouTube's, and Secretary does not touch them. Controls of our own over the picture go beyond YouTube's rules for
  embedding.

**Why not the streams themselves**, as LibreTube plays them: measured signed out on 2026-12-24, the phone and headset clients
gave direct links for five videos, but YouTube refused (403) the second half of three of the four longer ones. Getting past
that means forging the proof that the app is one of YouTube's.

To try it on a desktop, start `edge` and `nest` from `.claude/launch.json` and open `http://localhost:5179/?yt=<video id>`.
On a TV, over the inspector: `localStorage.setItem('nest.yt','<video id>');location.reload()`, then `__sectv.yt()` gives the
numbers. Back leaves.

Checked in desktop Chromium on 2026-12-24: starts by itself, unmuted, 1080p in a 1920x1080 page, seek, pause, speed, a second
video, and two videos that forbid embedding.

On a Samsung TV (TU50CU7025, Tizen 8, Chromium 108) the same day, read over the inspector:

| What | Result |
| --- | --- |
| Starts by itself, unmuted | yes, 5 videos of 5 |
| Picture | 1080p, AV1 (720p at first on one video) |
| Keys sent over the inspector | all reached Secretary, focus never left its page; the remote itself is not tried yet |
| `tizen` and `webapis` in the player page and in YouTube's frame | not there |
| First picture, nothing loaded yet | 12.0 and 12.4 s |
| First picture of the next videos, player already there | 3.5, 3.6 and 6.8 s |
| Jumping | 30 s ahead in a 1080p60 film took over 5 s; 10 s ahead in a talk was ready in under 2.5 s |
| Secretary's page during a video, 12 s | 556 frames, 21 over 50 ms |
| Ads | none shown, signed out |

On a Chromecast HD (Android TV) the same evening, with keys sent as the remote sends them (`input keyevent`):

| What | Result |
| --- | --- |
| Starts by itself, unmuted, 1080p | yes, 2 videos of 2 |
| Picture and sound, watched on the TV | plays well |
| Keys | all reached Secretary; jump, pause and play did what they should |
| The bridge (`SecretaryAndroid`) in the player page | not there |
| First picture, nothing loaded yet | 9.9 s |
| First picture of the next video | 2.7 s |
| Secretary's page during a video, 10 s | 572 frames, 5 over 50 ms |
| Memory of the whole app | 121 MB |
| Ads | none shown, signed out |

So YouTube's player is made **ahead, without a video** (`warm`), once the remote has rested for a second: when the YouTube card is
opened on Secretary's home, or the Continue watching card with a video on it, and on the YouTube screens. It goes again when the card closes. Reading YouTube's script ahead was not
enough: the player itself takes 2 to 3 s to be ready. Making it holds Secretary's page up for 0.4 to 0.6 s on a Chromecast HD, which is
why it waits for a rest. Times to the first picture there, on 2026-12-25:

| | Before | Player made ahead |
| --- | --- | --- |
| From the YouTube home, after 8 s | 8.5 to 9 s | 6.3 s |
| From the card on Secretary's home, after 5 s | 9.1 to 10.3 s | 5.6 to 7.4 s |

On the TU50CU7025, from YouTube's search with the player ready, 10.9 s in place of 14.4 s (one video each).

What is left is YouTube fetching the video. When a video is paused, YouTube's player shows its own title, share
button and "More videos", controls hidden or not.

**Still open:** what an ad does, as none has shown up on either device; picture, sound and smoothness on the Samsung TV as seen
and heard (its screenshots leave the video out); the same numbers for a film to compare with.

## The three feeds

| Feed | Sign-in | What the card shows | Cost and risk |
| --- | --- | --- | --- |
| **Home feed** | YouTube's TV client, with a code at youtube.com/activate | YouTube's own home shelves (each shelf is a row, named as YouTube names it), plus "Watch again" from the history | Unofficial (InnerTube `browse` with the TVHTML5 client, `FEwhat_to_watch` and `FEhistory`). YouTube can change it at any time, and it is outside YouTube's API terms. Nothing to set up |
| **Subscriptions** | The viewer's own Google Cloud client, with a code at google.com/device | "From your subscriptions" (the newest uploads of the 25 most relevant channels, 3 each, newest first) and "Liked" | Official Data API v3, scope `youtube.readonly`, about 27 quota units an hour of the 10,000 a day |
| **Popular** | none | "Popular on YouTube": `videos.list chart=mostPopular` for the TV's region | Needs `NEST_YOUTUBE_API_KEY`; without one the card is a plain way into the app |

When a signed-in read fails (offline, a hiccup, YouTube changed the reply), the viewer's last own feed stays; with none,
the card shows the popular chart. The home feed does not fall back to the subscriptions: the Data API refuses the TV
sign-in's token (403, measured on the TV). A feed is kept
for an hour (`nest.youtube.feed`). A sign-in or sign-out reads it again at once.

## Without an account

`packages/youtube` also reads YouTube signed out. The TV's YouTube screens and the family manager's YouTube page
(`docs/manager.md`) use it.

| What | Function | From |
| --- | --- | --- |
| Search for videos or channels, a channel's page or its picture alone, the videos beside a video | `searchVideos`, `recentVideos`, `searchChannels`, `channelPage`, `channelFace`, `relatedVideos` | InnerTube with the phone site's client (`MWEB`): the same videos as the desktop site's in a third of the size |
| The channel or video behind a link, an @name or an id | `resolveLink` (`readLink` asks nobody) | InnerTube |
| Title and channel of the video behind a link | `videoById` | YouTube's public page for embedding (oEmbed), which is official |
| New videos of the channels followed | `createUploads` | each channel's public feed, without Shorts and live streams, once an hour at most, six at a time, five videos of each |
| The parts of a video that sell something | `createSponsors` | SponsorBlock |

All of it is unofficial but the feeds and that page. The parsers look for the items anywhere in an answer, and read the desktop site's newer
ones too, which YouTube is moving its lists to. A failure is a `YoutubeError`; a channel whose feed does not answer keeps the
videos it had.

**Subscriptions** (`subscriptions.ts`) are a list of channels, no Google account. `readSubscriptions` reads Google Takeout's
`subscriptions.csv`, a NewPipe, LibreTube or FreeTube export, an OPML file, or one link, id or @name to a line. The family
manager's list and what the viewer changed on their TVs are put together by `followed`: the viewer's change comes first. Each
change carries its date, so `mergeTvYoutube` gives two TVs the same end whichever is read first, and a TV with its clock ahead
does not win for ever. Watch later (200 videos at most) goes the same way.

**SponsorBlock** is asked for every video whose hash starts alike, about ninety at a time, so it does not learn which one is
watched. Paid spots, the channel's own goods and "like and subscribe" are skipped, unless they were marked on a video of
another length. Its data is CC BY-NC-SA 4.0: Settings › Playback and the message of each skip name it.

Tried against YouTube on 2026-12-24 from a computer: a search answers in about 0.9 s, a channel in 0.4 s, 60 channels' feeds in
3.8 s (30 KB kept). Not tried on a TV: speed there, and whether its page may hash (`crypto.subtle`); if not, nothing is skipped.

## Setting it up

**Home feed.** On the TV, go to Settings › Accounts › YouTube and press OK. Secretary reads the TV client's id and
secret from the youtube.com/tv page's script at that moment. They are never in this repo or the build. The preview shows
a code and a QR for youtube.com/activate. Confirm on a phone, and the card shows your home feed within a few seconds.

**Subscriptions.**
1. In Google Cloud, turn on the YouTube Data API v3 and create an OAuth client of type "TVs and Limited Input
   devices". While the consent screen is in testing, add your Google account as a test user.
2. Put its id and secret in `.env.tizen` as `NEST_YOUTUBE_CLIENT_ID` and `NEST_YOUTUBE_CLIENT_SECRET`, then deploy.
   Without them, Settings offers only the home feed.
3. In Settings › Accounts, Left and Right on "YouTube feed" pick Subscriptions. OK signs in with a code at
   google.com/device.

The tokens are stored on the TV (`sectv.youtube.tokens`). They are renewed a minute before they run out, once at a time.
A refresh Google refuses forgets them, and the card goes back to what is popular. "Disconnect YouTube" forgets them too.

## Opening a video

When a video cannot play in Secretary, or the viewer asks for it, `openYoutube(watchPayload(id))` (`launcher/src/apps.ts`) sends the YouTube app (`111299001912`, or
`NEST_YOUTUBE_APP_ID`) a view app-control with no URI and the PAYLOAD datum `v=<id>`, a plain query string, not JSON.
This was measured on a TV: a watch address only brings the app forward, and a JSON payload does not bring it up at all
(`docs/history/youtube-spike.md`). If the app refuses the control, Secretary just opens the app.

## Measured on the TV

`docs/history/youtube-spike.md` (Tizen 9.0, 2026-12-06) has the calls and answers:
- **No proxy needed.** With `<access origin="*">`, the widget is not held to CORS. `youtubei/v1/browse`, the Data API
  and both device-code endpoints answer readably, and an `Authorization` header goes through. Signed out, the TV home
  feed is empty, so the home feed needs the sign-in.
- **The deep link** is the PAYLOAD above.
- **Sign-in works end to end** (2026-12-07): the code from youtube.com's device endpoint, confirmed on a phone at
  google.com/device, gives a token with a refresh token, and the home feed reads YouTube's shelves ("Recommended",
  "Recently uploaded", "Top news", named in `shelfHeaderRenderer.avatarLockup.avatarLockupRenderer.title`) plus the
  history. The older device grant takes the code as `code`, the standard one as `device_code`; Google refuses both at
  once with `invalid_request`.
- **The Data API refuses a TV-client token** (403: the API is not enabled for YouTube's own project), so the home feed
  has no subscriptions fallback.
