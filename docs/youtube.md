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

Each feed falls back to the next when it fails: home feed → subscriptions (with the same token) → popular. When a
signed-in read fails (offline, a hiccup), the viewer's last own feed stays rather than the popular chart. A feed is kept
for an hour (`nest.youtube.feed`). A sign-in or sign-out reads it again at once.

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
- **Still open:** whether the Data API accepts a TV-client token, which the home feed's fallback to subscriptions relies
  on. If it doesn't, that fallback fails and the card falls back to the popular chart instead.
