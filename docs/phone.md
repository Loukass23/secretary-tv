# Secretary on the phone

`packages/phone` is a web app to install on a phone, Android or iPhone, with the TV's look. It shows the catalog, My List and
Continue watching of a Nuvio profile, and is the keyboard and remote of the TVs it is paired with. It runs on a Cloudflare Worker
of its own, without the home server or the family manager.

| Part | Where |
| --- | --- |
| The app | `packages/phone/src/app` (Preact, Vite), French and English (`fr.ts`) |
| The relay between a phone and a TV | `packages/phone/src/relay`: `worker.ts`, one `TvLink` object for each TV (`link.ts`), the typed codes (`codes.ts`) |
| What the two say to each other | `src/relay/protocol.ts` and `socket.ts`, used by both ends |
| The TV's end | `launcher/src/phone.ts`, `phone-line.ts` (loaded once there is a phone), `phone-links.ts`, `phone-settings.tsx` |
| What the TV offers | text fields: `tv-kit/src/typing.ts`; players: `catalog-kit/src/lib/playerremote.ts` |

## What it reads and changes

- **Sign-in** is Nuvio's: its own page takes the password and approves the phone, as it does for a TV. The app never sees it.
- The catalog code is the TV's (`catalog-kit/src/lib`), without what finds streams: nothing plays on the phone.
- It **changes** My List, watched marks, Continue watching (taking a title off) and the MDBList key. The lists of addons, plugins
  and collections are only read.
- **MDBList** answers a web page, but refuses the question a browser asks before it sends a change. Those few changes go through
  the Worker (`mdblist.ts`), with the key in a header. The history is not read here: a mark made on MDBList alone has no tick.
- Another profile starts the page anew, so nothing of the last one can stay.

## Pairing

1. The TV shows a QR code in its two searches and in Settings › Phones, with eight letters under it for a phone that cannot
   scan into the app (an app on an iPhone's home screen shares nothing with Safari).
2. A code works once, for ten minutes. The phone then has a key of its own.
3. Settings › Phones lists the phones; OK twice removes one, which ends its line at once. It also has the TV's name.

The TV makes its own id and key the first time. Both are random; the first to come with an id is its TV.

## The relay

- It passes messages on and **keeps nothing of them**. It stores hashes of the keys, the phones' names and the TV's name. A TV
  nobody used for 200 days is forgotten.
- A key goes in the first message of a line, never in an address, which logs keep. A pairing code is after the `#`.
- What a phone asks is checked piece by piece in the relay, and again on the TV (`readAsked`): it can type, open a title, use the
  player's controls, start a sign-in and say that something changed. Nothing else.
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

It holds no keys and no secrets. Anyone who knows the address can open the app; they see what their own Nuvio account has.

The Cloudflare tool is pinned in `package.json`: its newer versions need Node 22.19.

## Trying it out

Nothing here touches a real account. In four terminals:

```bash
pnpm --filter @secretary/phone demo      # a make-believe Nuvio, addon and pictures, on 5183
pnpm --filter @secretary/phone relay     # the relay, on 8788
pnpm --filter @secretary/phone dev       # the app, on http://localhost:5182
cd packages/launcher && PHONE_URL=http://localhost:5182 NUVIO_URL=http://localhost:5183 NUVIO_KEY=demo pnpm exec vite --port 5179
```

`http://localhost:5183/tv-login?code=last` approves the newest sign-in, the TV's too. In the browser CH- (keyCode 428) opens the
TV's search with the code. The workbench has the TV's screens and the app: "Settings · phones", "Search · phone here" and
"Phone app" (`docs/design.md`).

Checked this way on 2026-12-25: pairing by letters, typing, opening and playing a title and one chosen episode, pause, seeking,
subtitles, next, stop, the Nuvio sign-in, My List and marks reaching the TV, a child's profile refusing a title, and a phone removed
on the TV. Published the same day: a made-up TV and phone paired and talked through the live relay (75 ms there and back), and a wrong
key, a used code and a removed phone were refused. On a Chromecast HD, with a stand-in phone on a computer: pairing by letters, typing,
results, opening a title page, and removing the phone in Settings (speed: `docs/performance.md`, "The phone's line").
On 2026-12-28 the same on a TU50CU7025, and a real phone works with the Chromecast HD.
**Not checked yet:** a real phone with a Samsung TV, playing from the phone on a Samsung TV, YouTube's and Simkl's codes, and the
MDBList key.
