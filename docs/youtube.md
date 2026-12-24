# YouTube on the home screen

Secretary's YouTube card shows the viewer's own YouTube: their home feed, or the newest videos from their
subscriptions. Signed out, it shows what is popular. OK on a video opens it in the TV's YouTube app.

The client is `packages/youtube` (sign-in, Data API, InnerTube). The card's data, cache and fallbacks are in
`packages/launcher/src/youtube.ts`. The Settings lines are in `packages/launcher/src/youtube-account.tsx`.

## Why not TizenTube

TizenTube (GPL-3.0) is JavaScript that TizenBrew injects into YouTube's own TV web app (youtube.com/tv). It hooks the
page's `window._yttv` and reuses its signed-in session and InnerTube client, to remove ads and add SponsorBlock. None
of that can feed another app, and its code can't come into this MIT repo. Secretary takes the idea instead: it calls
InnerTube itself, signed in the way the TV web app signs in.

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

`packages/youtube` also reads YouTube signed out. The family manager's YouTube page uses it (`docs/manager.md`); **nothing on the
TV does yet.**

| What | Function | From |
| --- | --- | --- |
| Search for videos or channels, a channel's page, the videos beside a video | `searchVideos`, `searchChannels`, `channelPage`, `relatedVideos` | InnerTube with the phone site's client (`MWEB`): the same videos as the desktop site's in a third of the size |
| The channel or video behind a link, an @name or an id | `resolveLink` (`readLink` asks nobody) | InnerTube |
| New videos of the channels followed | `createUploads` | each channel's public feed, without Shorts and live streams, once an hour, six at a time, five videos of each |
| The parts of a video that sell something | `createSponsors` | SponsorBlock |

All of it is unofficial but the feeds. The parsers look for the items anywhere in an answer, and read the desktop site's newer
ones too, which YouTube is moving its lists to. A failure is a `YoutubeError`; a channel whose feed does not answer keeps the
videos it had.

**Subscriptions** (`subscriptions.ts`) are a list of channels, no Google account. `readSubscriptions` reads Google Takeout's
`subscriptions.csv`, a NewPipe, LibreTube or FreeTube export, an OPML file, or one link, id or @name to a line. The family
manager's list and what the viewer changed on their TVs are put together by `followed`: the viewer's change comes first. Each
change carries its date, so `mergeTvYoutube` gives two TVs the same end whichever is read first, and a TV with its clock ahead
does not win for ever. Watch later (200 videos at most) goes the same way.

**SponsorBlock** is asked for every video whose hash starts alike, about ninety at a time, so it does not learn which one is
watched. Paid spots, the channel's own goods and "like and subscribe" are skipped, unless they were marked on a video of
another length. Its data is CC BY-NC-SA 4.0: the screen that uses it has to name it.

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

`openYoutube(watchPayload(id))` (`launcher/src/apps.ts`) sends the YouTube app (`111299001912`, or
`NEST_YOUTUBE_APP_ID`) a view app-control with no URI and the PAYLOAD datum `v=<id>`, a plain query string, not JSON.
This was measured on a TV: a watch address only brings the app forward, and a JSON payload does not bring it up at all
(`docs/youtube-spike.md`). If the app refuses the control, Secretary just opens the app.

## Measured on the TV

`docs/youtube-spike.md` (Tizen 9.0, 2026-12-06) has the calls and answers:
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
