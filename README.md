# Secretary TV

[![CI](https://github.com/Loukass23/secretary-tv/actions/workflows/ci.yml/badge.svg)](https://github.com/Loukass23/secretary-tv/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Loukass23/secretary-tv)](https://github.com/Loukass23/secretary-tv/releases/latest)

**Secretary** is one small, fast home screen for Samsung (Tizen) and Android TVs: your films, shows and anime, Continue
watching, your TV apps, YouTube, reminders, an assistant and your lights. Browsing, title pages, search and the player
all run inside it, in English and, screen by screen, in French.

Named after the **Secretary Bird** (_Sagittarius serpentarius_), the tall African raptor crowned with black quill
feathers that hunts snakes by stomping them in 15 milliseconds.

| Device | State |
| --- | --- |
| Samsung TVs with Tizen 8 or 9 | Built and measured on a GU43DU7199UXZG (Tizen 9), also tried on a TU50CU7025 (Tizen 8) |
| Android TV 11 or later, such as a Chromecast with Google TV or an Nvidia Shield | Measured on a Chromecast HD; can be the device's home screen |

## What this is not

This project contains no media, no catalog of releases, no stream sources, no addon or plugin lists and no
credentials. You bring your own accounts and your own sources:

- **Sources** are [Nuvio](https://github.com/NuvioMedia)-format plugin repositories or Stremio-protocol addons that
  you add yourself on the TV (Settings › Sources). None ship with this project, and none are recommended here.
- **Playback** goes through your own debrid account, which only serves files it already has cached.

Use it only with content you have the right to watch. Please don't open issues or PRs that name or link specific
stream sources.

## Install

| | Android TV | Samsung |
| --- | --- | --- |
| **First install** | The APK of the [latest release](https://github.com/Loukass23/secretary-tv/releases/latest), opened on the device or sent with `adb install`; or built from source | Built from source, because Samsung ties each package to the TVs its certificate names |
| **Updates** | Settings › Updates, on the TV | Settings › Updates, on the TV |

### From source

You need Node 22 or later and [pnpm](https://pnpm.io). For Samsung, also Tizen Studio's command line tools (`tz`, `sdb`), a
certificate profile that includes your TV's DUID, and the TV in Developer Mode. For Android, Android Studio.

```bash
pnpm install
cp .env.tizen.example .env.tizen      # the TV's address, signing, and any keys of your own
cd packages/launcher
node ../tv-kit/scripts/tizen.mjs deploy                  # Samsung: build, sign, install, launch

cp ../../.env.android.example ../../.env.android         # Android: the devices' addresses
node ../tv-kit/scripts/android.mjs key                   # once: makes your signing key
node ../tv-kit/scripts/android.mjs deploy --on shield
```

**A package you build carries the keys of your `.env` files: never share it.** Released ones carry none
([docs/releases.md](docs/releases.md)).

### With and without keys

Without any key you have the home screen, browsing and search, Nuvio sign-in and sync, your plugins and addons, YouTube
in its own app, and reminders. Debrid keys can be typed on the TV (Settings › Sources). The rest needs a key of your
own in `.env.tizen`, whose comments say where to get each:

| Key | Adds |
| --- | --- |
| TMDB, TheTVDB, Fanart.tv | Fuller title pages, anime in seasons, logos and artwork |
| Simkl, AniList, Trakt | Watch tracking, and Trakt lists in collections |
| SmartThings | Lights, scenes, picture mode |
| Gemini, Groq | Voice and free questions to the assistant |
| YouTube player page | YouTube videos inside Secretary |

## Features

- **Home**: cards for Continue watching, tonight's picks, films, shows, anime and YouTube, the weather, the calendar and
  reminders, and the TV's apps and inputs as one card or as a shelf under the others
  ([docs/launcher.md](docs/launcher.md)).
- **As the TV's home**: on Android TV the Home button opens it, with a screensaver of your titles
  ([docs/android.md](docs/android.md)); a Samsung TV comes back to it from the apps it opened.
- **Ask Secretary**: "play dune", "something for tonight", "turn off the couch light", by remote or voice.
- **Playing**: sources from your plugins and addons ranked for TVs, prepared ahead, with retry and failover; resume, Up
  next, and skipping intros, recaps and credits.
- **Family**: Nuvio profiles that keep their own lists and settings, children's profiles with a home of their own, and a
  self-hosted family manager ([docs/manager.md](docs/manager.md)).
- **YouTube** screens of its own, with the channels, subscriptions and history of each profile, and paid spots marked by
  SponsorBlock's viewers skipped ([docs/youtube.md](docs/youtube.md)).
- **Lights** that follow the film and the poster in focus ([docs/smartthings.md](docs/smartthings.md)).

**On the phone**, an app to install from its web page: the same catalog, My List and Continue watching, the TV's keyboard,
remote and YouTube, and word of new episodes. It pairs with a code on the TV ([docs/phone.md](docs/phone.md)).

Debrid services: [TorBox](https://torbox.app) and [Premiumize](https://www.premiumize.me), tried in the order you choose.
Checking a TorBox source adds it to the account, so those are checked ahead only when you turn that on. Real-Debrid,
AllDebrid and Debrid-Link are planned (`packages/core`, one file per service).

There is also a home server with a phone companion, Secretary Desk (`packages/server`). It is optional and
[being retired](docs/server-retirement.md): everything on the TV now works without it, or is on its way to.

## Packages

| Package | What it does |
| --- | --- |
| `launcher` | **Secretary, the app**: the home screen, with the catalog and the player inside. The only thing on the TV |
| `catalog-kit` | The catalog screens Secretary embeds: rows, title pages, sources, settings, the player |
| `tv-kit` | Focus, remote keys, glass components, the build plugin, and the deploy, release and inspector scripts |
| `android` | The Android TV shell: the page in a WebView over ExoPlayer |
| `design` | The desktop workbench (`pnpm design`): Secretary's screens at 1920x1080 with a TV rules linter |
| `core` | Debrid cache checks and links, file choice, release ranking |
| `plugins` | Runs plugin repositories on the TV, one Worker per provider |
| `assistant` | The assistant's answers, title search and the weather |
| `nuvio`, `mdblist`, `simkl`, `anilist`, `smartthings`, `youtube`, `meta` | Clients for Nuvio Cloud, MDBList, Simkl, AniList, SmartThings, YouTube, and TMDB with TheTVDB |
| `manager`, `manager-web` | Secretary Manager: a family's Nuvio accounts on your own server, in French and English |
| `edge` | Lists, collection pictures and history sync on a Cloudflare Worker |
| `presets` | The manager's ready-made collections |
| `party` | Watch-party rooms on a Cloudflare Worker |
| `phone` | The phone app and its relay to the TV, on a Cloudflare Worker |
| `server` | The home server and Secretary Desk |

## Development

```bash
pnpm test         # Node's test runner, no browser needed
pnpm typecheck
pnpm design       # the workbench, on http://localhost:5180
```

Both checks run on every pull request, with a build of each TV app. [CONTRIBUTING.md](CONTRIBUTING.md) has the rules;
`CLAUDE.md` and `AGENTS.md` say the same to coding agents.

## Docs

**Using and running it**

- [releases.md](docs/releases.md): making a release, the signing key, and how TVs update
- [android.md](docs/android.md): Secretary on Android TV, and as its home
- [launcher.md](docs/launcher.md): the home screen, search, the assistant, and coming back to it on a Samsung TV
- [manager.md](docs/manager.md): the family manager, and hosting it
- [edge.md](docs/edge.md): lists, pictures and history sync on Cloudflare
- [hosting.md](docs/hosting.md): the home server on the internet
- [language.md](docs/language.md): how Secretary speaks French

**Accounts and services**

- [nuvio-cloud.md](docs/nuvio-cloud.md): accounts, profiles and sync
- [plugins.md](docs/plugins.md) and [addons.md](docs/addons.md): plugin repositories and Stremio-protocol addons
- [mdblist.md](docs/mdblist.md): MDBList on the TV: what is sent, what comes back, ratings
- [simkl.md](docs/simkl.md) and [anilist.md](docs/anilist.md): watch trackers
- [smartthings.md](docs/smartthings.md): lights, scenes and picture mode
- [youtube.md](docs/youtube.md): YouTube's data, player and sign-in
- [watch-party.md](docs/watch-party.md): watching together

**How it is built**

- [embedding-catalog.md](docs/embedding-catalog.md): the catalog and the player inside Secretary
- [design.md](docs/design.md): the workbench, tokens and the TV rules linter
- [performance.md](docs/performance.md): measured numbers, and the reasoning behind them
- [lessons.md](docs/lessons.md): what a Samsung TV does and does not allow
- [server-retirement.md](docs/server-retirement.md): what still needs the home server
- [antigravity.md](docs/antigravity.md): working on it with Google Antigravity
- [history/](docs/history): finished plans and investigations, kept for their reasons

## Acknowledgements

Secretary TV would not exist without these projects. Thank you to their authors and contributors:

- **[Nuvio](https://github.com/NuvioMedia)** by NuvioMedia: the plugin repository format, Nuvio Cloud accounts and
  sync, and NuvioTVSmart's approach to Tizen.
- **[nuvio-native-legacy](https://github.com/iqui27/nuvio-native-legacy)**: the native TV client whose 2.x releases
  inspired the faster start, source failover, Up next and watch-party work here.
- **[free-my-tv](https://github.com/simbasjungles/free-my-tv)** by simbasjungles: what it takes to be a TV's home screen
  on Android TV and Samsung TVs, found out on many models.

Only ideas were taken; Secretary TV contains no code from these projects. It is not affiliated with NuvioMedia, TorBox,
Premiumize, Google or Samsung.

## License

[MIT](LICENSE). The released Android package also holds a sound decoder under GPL-3.0, so that file as a whole is passed on
under the GPL ([packages/android/LICENSE-APK.md](packages/android/LICENSE-APK.md)).
