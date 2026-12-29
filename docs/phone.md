# Secretary on the phone

`packages/phone` is a web app to install on a phone, Android or iPhone, with the TV's look. It shows the catalog, My List and
Continue watching of a Nuvio profile, and is the keyboard and the remote of the TVs it is paired with, with their YouTube. It runs
on a Cloudflare Worker of its own, without the home server or the family manager.

| Part | Where |
| --- | --- |
| The app | `packages/phone/src/app` (Preact, Vite), French and English (`fr.ts`) |
| The relay between a phone and a TV | `packages/phone/src/relay`: `worker.ts`, one `TvLink` object for each TV (`link.ts`), the typed codes (`codes.ts`) |
| One's own lists, served as an addon | `src/relay/shelf.ts`, one `Shelf` object for each profile that has some; what is in them: `shelf-format.ts` |
| Telling of new episodes | `src/relay/bell.ts`, one `Bell` object for each phone and profile that wants it; `airing.ts` (what is new, and its words), `push.ts` (waking a phone, the `Signer` object); on the phone `bells.ts`, `alerts-store.ts`, `screens/alerts.tsx` and `public/sw.js` |
| What the two say to each other | `src/relay/protocol.ts` and `socket.ts`, used by both ends |
| The TV's end | `launcher/src/phone.ts`, `phone-line.ts` (loaded once there is a phone), `phone-remote.ts`, `phone-youtube.ts`, `phone-links.ts`, `phone-settings.tsx` |
| What the TV offers | text fields: `tv-kit/src/typing.ts`; players: `catalog-kit/src/lib/playerremote.ts` |

## What it reads and changes

- **Sign-in** is Nuvio's: its own page takes the password and approves the phone, as it does for a TV. The app never sees it.
- The catalog code is the TV's (`catalog-kit/src/lib`), without what finds streams: nothing plays on the phone.
- It **changes** My List, watched marks, Continue watching (taking a title off), the MDBList key, the collections and the cards of
  the TV's home (below), and one's own lists. The list of plugins is only read, and the list of addons too, but for one line
  ("My lists").
- **MDBList** answers a web page, but refuses the question a browser asks before it sends a change. Those few changes go through
  the Worker (`mdblist.ts`), with the key in a header. The history is not read here: a mark made on MDBList alone has no tick.
- Another profile starts the page anew, so nothing of the last one can stay.

## The TV's home

Me › TV home has the cards of the TV's home in their order: dragged by the handle (or moved with the arrow keys on it), and
switched on and off. The phone's own Home follows it.

- The rules are the TV's (`catalog-kit/src/lib/home`): which cards there are, their order, and that the viewer's choice comes
  before the family manager's.
- It is kept where the TV keeps it, in the profile's `secretary-tv` settings (`docs/nuvio-cloud.md`, "Home settings"). Only
  `cards` and `order` are touched, on the entry as it is at that moment; if a TV wrote in between, it is read again and the
  same change made to that (`src/app/home-store.ts`).
- A TV that is on reads it again when the phone says something changed (`changed`), any other at its next wake.

## Collections

Me › Collections, and a long press on a folder: names, order, pictures, folders added and taken away, new collections.

- **The family manager's** (a `sectv:` id, or filled by nothing but the family's own addons) are shown, moved and hidden only:
  the manager writes them again. "Make my own copy" makes one with an `own:` id, which it never touches, in the original's place
  on the
  TV's home, and hides the original there. Nuvio's own apps go on showing both.
- **A folder** is copied from another collection, or made of one list of one of the profile's addons. Its picture is the artwork
  of a title in it, 16:9, with the name written on it. It names the addon by its id: an address may hold a key.
- **Adding folders:** a tap puts one in and another takes it out, saved like everything else here. What is in the collection
  already is
  ticked. Nothing on a page has to be confirmed at its bottom: what plays on the TV covers that.
- **Saving** (`src/app/collection-store.ts`): Nuvio replaces the whole list at each write. So changes are made to the list as it was
  stored, with what this app does not understand carried along (`collections.ts`), and go out together 1.2 s after the last one,
  or when the page is left. Before that the list is read again: a collection changed elsewhere meanwhile stays as it is there, and
  the page says so. A list the apps would not read whole (`COLLECTION_CAPS`) is not written.
- **Undo** follows each removal. The five versions before the last changes are kept on the phone, in the browser's file storage
  (`attic.ts`) and not beside the sign-in, and go with the account when it signs out.
- **A child's profile** has none of this: the manager arranges it.

## My lists

Me › My lists, "Lists" on a title's page, and a long press on a poster: lists of titles somebody picked, as for a movie night.

- **They are kept with the profile**, in its `secretary-phone` settings (`docs/nuvio-cloud.md`): 30 lists, 200 titles in one, 2,000
  in all. The same phone or another goes on from there (`src/app/own-lists.ts`, `lists-store.ts`).
- **For the TV** they have to come from an addon: Nuvio's collections hold nothing else. So the app's site keeps a copy and
  serves it at `/lists/<address>/manifest.json`, off the home screens (`showInHome: false`), and the collection "My lists"
  (`own:lists`) has a folder for each list. Nuvio's own apps can read it too.
- **It is asked for once**, before the first list shows on the TV; without it, lists stay on the phone. A yes does four things, each
  looked at before the next: the address and its key go in the settings, the copy is sent, the site is asked for it, and one
  line is added
  to the profile's addons (`addon-row.ts`).
- **The list of addons is replaced whole at each write**, and this is the only place where the phone does it. It is not written
  on when the
  server counts more addons than it gave, and it is read again after. A profile that uses profile 1's addons gets the line there.
- **The site** knows an address, a hash of the key that may change it, and the titles: not whose they are. The address is
  random, and
  whoever has it can read the lists. Only the app's own page can change them. Thirty new addresses an hour are given, to everybody
  together. One nobody opened for 400 days is forgotten, and the phone sends the copy again.
- **A folder follows its list**: its name, unless it was given another, whether there are films, series or anime in it, and a
  first picture.
- Films, series and what only Kitsu knows are apart in the addon, so on the TV a list has them in turn, not in one order.
- **A TV that is on** reads its addons again and the titles of its cards when the phone says something changed.
- **A child's profile** has no lists, and Secretary asks no addon but the family's for a child.

**A reading that comes late** (`entry-store.ts`, `collection-store.ts`): one that began before a change was made here is older than
what is on the screen, and is left out.

## Notifications

Me › Notifications: new episodes, once a day at an hour picked on the phone. Off until it is turned on; the phone then asks.

- **Which shows:** those watched in the last 400 days, also when nothing of them is left to watch, and those of My List. Each has a
  switch, and one started later is there by itself. Anime that only Kitsu knows is left out: its dates are not in the same place.
- **One notification for all of them**, and none on a day without an episode. A tap opens the show, or this page for several, which
  has what came out this week and is not watched.
- **Each phone has its own**, for each profile on it. Signing out ends them, and so does a profile that becomes a child's: a child's
  profile has none of this.

How it works:

1. The phone gets an address from its browser's push service (Google's, Apple's, Mozilla's or Microsoft's: no other is ever called) and
   gives it to the site with the shows' ids, the hour, the time zone and the language. The site knows nothing else of it: not whose
   it is, nor what was watched. As with lists, the address of this record is random and only its key changes it.
2. Once a day at that hour the record's own alarm asks a public catalog for the shows' dates, 40 at a time (a Worker may ask only so
   many addresses each time it wakes).
3. With something new it wakes the phone. **Nothing is said in that message**: the service worker comes and fetches the text, so it
   does not pass through Google or Apple. The shows' names are the phone's own, in its language.

- **New** goes by the episode's number, not by its date alone (`freshOnes`): one the catalog adds late is told of once, and one whose
  date moved is not told of twice. What is older than two weeks is no news.
- **A phone that was off** gets one message when it is back within three days, with all that came out meanwhile.
- **The key that signs** the messages is made on Cloudflare the first time and stays in its object; there is nothing to set up. Without
  it every phone would have to sign up again, which the app does by itself when it is opened.
- A push service that is busy is asked three times, ten minutes apart. A phone that no longer takes messages is forgotten, as is
  one whose app was not opened for 200 days. The app renews its record once a week.
- **On an iPhone** only the installed app can notify, and the page says so with the steps.

## Installing

- Where the browser offers it (Chrome and its kin) Home has a card with an Install button until it is put away; Me keeps one.
- **On an iPhone** the steps are in words and come before the sign-in: an installed app there shares nothing with Safari.
- The icon's shortcuts are Search, the TV and My List. The manifest is in English and French (`app.fr.webmanifest`); the page
  names the one in its language.
- **Sharing to it** (Android): the service worker takes what is shared and keeps it until the page has read it
  (`src/app/share.ts`), so it is
  sent to no server. A link of IMDb or TMDB opens the title, one to a YouTube video its menu (below), other text is searched for.
- **A newer version:** an app that stays open looks every half hour, and when it comes back, whether the page names another
  script, and then offers to start again.

## The remote

The TV page has arrows, OK, Back and Home (`src/app/screens/pad.tsx`). While something plays, two buttons at its top go between
the player's controls and the remote.

- **Each key becomes the one the TV's own remote sends** (`launcher/src/phone-remote.ts`), to whatever has the focus. So every
  screen that works with the remote works with the phone, and a new one needs nothing for it. Home is Secretary's first card,
  as the Home button is on Android TV.
- **Held:** an arrow goes on every 150 ms, and waits while three presses are unanswered, so that it does not run on after the
  finger is gone. OK held is one message, and the TV holds its key long enough for the menu: a line that drops leaves no key down.
- It works only while Secretary is on show. It does not turn a TV on, and reaches no other app.
- While the TV's own keyboard is open the keys are the keyboard's: OK is its Done, Back leaves it.

## Who's watching

"Change" on the TV page lists everyone signed in on the TV, and a tap switches it. What plays there stops.

- **A PIN is typed on the TV.** The phone is told that it is asked for (`pin`), and the TV opens "Who's watching?" on that profile
  with its keyboard. The profiles are read again before the switch, so a PIN set a moment ago counts.
- The TV names its people by `ownerMark`, which says nothing outside it, with their name and picture.
- A child's profile can be picked and left, as with the remote.

## YouTube

Under Search, beside Films & shows (`src/app/screens/videos.tsx`): Continue watching, New from your channels, Watch later and the
feed of the TV's YouTube card, and a search. A video's menu plays it on the TV, or keeps it for later.

- **The TV does all of it** (`launcher/src/phone-youtube.ts`), as YouTube refuses web pages: a TV has to be on, and it is the
  YouTube of whoever watches there, which the page says. Only the pictures come to the phone from YouTube itself.
- What is kept for later goes where the TV keeps it (`docs/youtube.md`).
- The phone names a video by its id. The TV has the rest from what it told last, or, for a link that was shared, from YouTube's
  page for embedding (`videoById`). Links to a channel or a list are not opened.
- An answer has to fit one message: the longest rows lose their last videos first (`fitRows`).
- **Not for a child:** the TV refuses it while a child's profile is on, whoever's phone asks, and a child's profile on the phone
  does not have the page.

## Older versions

A TV says what it can do (`can`: `keys`, `people`, `youtube`). A phone leaves out what is missing. It remembers
that a TV had YouTube, to say so while it is off; with another TV picked that has none yet, the page says that it has to be updated. The relay drops what it does not know, so **the site is published before the TVs are updated**.

## Pairing

1. The TV shows a QR code in its two searches and in Settings › Accounts, with eight letters under it for a phone that cannot
   scan into the app (an app on an iPhone's home screen shares nothing with Safari).
2. A code works once, for ten minutes. The phone then has a key of its own.
3. Settings › Accounts lists the phones; OK twice removes one, which ends its line at once. It also has the TV's name.

The TV makes its own id and key the first time. Both are random; the first to come with an id is its TV.

## The relay

- It passes messages on and **keeps nothing of them**. It stores hashes of the keys, the phones' names and the TV's name (and the
  lists and what notifications need, above). A TV
  nobody used for 200 days is forgotten.
- A key goes in the first message of a line, never in an address, which logs keep. A pairing code is after the `#`.
- What a phone asks is checked piece by piece in the relay, and again on the TV (`readAsked`): it can type, press the remote's keys,
  open a title, use the player's controls, pick who watches, ask for videos and play or keep one, start a sign-in and say that
  something changed. Nothing else, and a part that is not known, such as a PIN, is not passed on.
- Limits: 16,000 characters a message, 20 a second (60 at once), 12 phones a TV, five wrong codes, 60 typed codes a minute for
  everybody together.
- The TV holds a line only while Secretary is on show and a phone was paired, or a code is on screen.

## On the TV

- **Typing:** a field that has a `label` (`getTvInputBridge().open`, `useTyping`) is offered. **Never give one to a password or a
  PIN.** With no field open, typing on the phone opens the search.
- **Playing** goes the way of a card: the title's page opens and plays by itself. A chosen episode comes with it.
- **Controls** do what the remote's keys do, so a room watched together still decides.
- **A child's profile** opens only what its own lists describe, whoever's phone it is (`mayOpen`): no answer is a no. No code is
  shown and no account added there, nor while nobody is picked after a child.
- **Accounts:** the phone approves a Nuvio sign-in that the TV started; for YouTube and Simkl it gets the code to type. The
  sign-ins themselves go to the TV and never pass the phone.

## Setting it up

```bash
pnpm --filter @secretary/phone ship      # build and deploy to Cloudflare as "secretary-remote"; prints the address
```

Then put the address in `.env.tizen` as `PHONE_URL` and deploy Secretary to each TV once: a release carries no address
(`docs/releases.md`, "Keys"). The app itself updates at its next start.

It holds no keys and no secrets to set up; the key that signs notifications is made there (above). Anyone who knows the address can open the app; they see what their own Nuvio account has.

The Cloudflare tool is pinned in `package.json`: its newer versions need Node 22.19.

## Trying it out

Nothing here touches a real account. In four terminals:

```bash
pnpm --filter @secretary/phone demo      # a make-believe Nuvio, addon and pictures, on 5183
pnpm --filter @secretary/phone relay     # the relay, on 8788
pnpm --filter @secretary/phone dev       # the app, on http://localhost:5182
cd packages/launcher && PHONE_URL=http://localhost:5182 NUVIO_URL=http://localhost:5183 NUVIO_KEY=demo pnpm exec vite --port 5179
```

Notifications need the app as built, as `pnpm dev` has no service worker, and `--var TRIAL:http://localhost:5183/addon` for the relay
(`wrangler dev`), which then asks the make-believe addon for the dates.

YouTube needs a browser for the TV page that does not hold it to CORS, as a TV does not (Chrome with `--disable-web-security` and a
`--user-data-dir` of its own), and `NEST_YOUTUBE_PLAYER_URL` for a video to play.

`http://localhost:5183/tv-login?code=last` approves the newest sign-in, the TV's too. In the browser CH- (keyCode 428) opens the
TV's search with the code. The workbench has the TV's screens and the app: "Settings · accounts", "Search · phone here" and
"Phone app" (`docs/design.md`).

Checked this way on 2026-12-25: pairing by letters, typing, opening and playing a title and one chosen episode, pause, seeking,
subtitles, next, stop, the Nuvio sign-in, My List and marks reaching the TV, a child's profile refusing a title, and a phone removed
on the TV. Published the same day: a made-up TV and phone paired and talked through the live relay (75 ms there and back), and a
wrong
key, a used code and a removed phone were refused. On a Chromecast HD, with a stand-in phone on a computer: pairing by letters,
typing,
results, opening a title page, and removing the phone in Settings (speed: `docs/performance.md`, "The phone's line").
On 2026-12-28 the same on a TU50CU7025, and a real phone works with the Chromecast HD, also with the remote and YouTube.
On 2026-12-28, on the make-believe Nuvio with the TV app in a browser: a new order of the cards reached it at once, and a
renamed collection; copying, making, deleting, Undo and earlier versions; a child's profile with none of it; as built, a shared
link and the word of a newer version.
On Nuvio Cloud the same day, on a profile made for it and put back afterwards: a collection made, renamed and pinned came back as
it was sent; one changed elsewhere meanwhile stayed as it was there; the cards and their order were kept; a write that came late
was refused (409); an earlier version was put back.
**My lists**, 2026-12-28, on the make-believe Nuvio with the TV app in a browser: a first list while the TV was on, a title added
while its card was open there, a new name, off and on the TV, deleted and brought back, a child's profile without any. On Nuvio
Cloud, on the same profile and put back afterwards: one line was added to its two addons, which stayed as they were, the list
opened through the addon, and its folder followed a new name and new kinds.
**The remote, who's watching and YouTube**, 2026-12-28, the same way: each key, an arrow and OK held, Back and Home, also out of a
video; a profile with a PIN (a wrong one, then the right one), a child's and back; a search on the real YouTube, a video kept for
later, one played, another in its place by a shared link, one over a film's page; a TV that is off; and with the child on, every
question about YouTube refused by the TV itself.
On a Chromecast HD the same day, with a stand-in phone through the live relay: every key, OK held for a card's menu, Back and Home;
two switches between profiles; YouTube's rows, a search, a shared link, a video kept and taken off, one played, paused, moved to 5:00
and replaced by another; a key after it (speed: `docs/performance.md`, "The phone's line").
**Notifications**, 2026-12-28, as built, on the make-believe Nuvio with the relay on the same computer and a browser signed up with its
real push service: turned on, one sent at once, the daily alarm with the app closed and the words of two shows' episodes, a tap that
opens the show, turned off and signed out (the record and the sign-up are gone), and a sign-up the browser had dropped, made again by
the app. `wrangler dev` forgets its alarms when it restarts, as it does at each change of the code: sign up again after one.
**Not checked yet:** notifications on a real phone and on an iPhone, the remote, who's watching and YouTube on a Samsung TV, a PIN asked for by a phone on a real
TV, my lists on a real TV and in Nuvio's own apps, installing and sharing on a real phone, a real phone with a
Samsung TV, playing from the phone on a Samsung
TV, YouTube's and Simkl's codes, and the
MDBList key.
