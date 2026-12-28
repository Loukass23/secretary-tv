# Retiring the home server

The home server (`packages/server`, Secretary Server and Secretary Desk) is being retired: Secretary should work
from the TV alone, with Nuvio Cloud, SmartThings and the assistant's own keys. This is the inventory of everything
the TV asked the server for on 2026-11-25, by the server's routes (`packages/server/src/app.ts`).

**Status, 28 December 2026:** the TV asks the server for nothing any more, and no build knows its address. What is left is the
server itself (row 16): `packages/server`, its Docker image and its page in the docs.

Effort: **S** is up to half a day, **M** one to two days, **L** three days or more. Each estimate includes tests
(`node --test`, fake responses) and the doc it touches, not a TV measurement.

## Inventory

| # | Feature | Server route | Where on the TV | Replacement on the TV, or removal | Effort |
| --- | --- | --- | --- | --- | --- |
| 1 | **Search** | `GET /search` | `findTitles` in `launcher/src/app.tsx` | **Done in this round.** `findCatalogs` (`assistant/src/search.ts`) queries the catalogs straight from the TV, with an 8 s timeout, cancellation per keystroke and an error instead of an endless wait. | done |
| 2 | **Phone keyboard by QR code** | `GET/POST /type/<code>/text` | the QR code in the two searches (`keyboard.tsx`) | **Done.** The phone app types on the TV through its own relay (`docs/phone.md`); the server's page is gone. `launcher/src/phone-keys.ts` stays for AniList's token, over the watch-party Worker. | done |
| 3 | **Reminders** | `GET /reminders`, `POST /reminders`, `POST /reminders/<id>/toggle` | was `fetchReminders`, `addReminder`, `toggleReminder` in `launcher/src/apps.ts` | **Done.** Only the TV's own (`localReminders` in `launcher/src/brain.ts`): they live on one TV, with no phone sync, and no longer say where they came from. Any that were only on the server no longer show. | done |
| 4 | **The assistant's answers** | `POST /ai/ask`, `GET /ai/state` | `askNest`, `fetchAssistant` (`launcher/src/assistant.ts`); `app.tsx` asks the server first when it is online and polls `/ai/state` on the home screen | **Done.** `localBrain` (`launcher/src/brain.ts`) answers every prompt on the TV with `route()` from `packages/assistant`; `askNest`, `fetchAssistant`, the `/ai/state` poll and `mergeTurns` are removed. | done |
| 5 | **Speech-to-text fallback** | `POST /ai/transcribe` | `transcribeClip` in `assistant.ts`; `app.tsx` uses it when the TV has neither `GEMINI_KEY` nor `GROQ_KEY` | **Done.** The TV transcribes itself with either key (`transcribeOnTv`), and `transcribeClip` is removed. Without a key, voice and auto-listen are off (`mayListen` / `speaksReply`) and Settings › Home screen says why. | done |
| 6 | **Spoken replies** | the `speech` field of `/ai/ask` | `askNest(…, wantSpeech)` in `app.tsx` | **Done (with row 4).** Spoken on the TV by Gemini (`speak` from `packages/assistant`) when `NEST_GEMINI_API_KEY` is set. | done |
| 7 | **Weather fallback** | `GET /weather` | was `fetchWeather` in `assistant.ts` | **Done.** The TV's own forecast (`launcher/src/weather.ts`: the SmartThings home, else the `WEATHER_ENV` place). Without a place, no weather. | done |
| 8 | **Artwork colour proxy** | `GET /art?u=` | was `artProxy` in `assistant.ts` | **Done.** The colour is read straight from the image host; where it cannot be, the glow is the kind's tint (`KIND_TINT`) and the mood the card's own. | done |
| 9 | **Light scenes** | `POST /domotics/command` | was `setScene` in `apps.ts`, the scene buttons in `app.tsx`, and the end of `runMovieScene` in `catalog-kit/src/lib/home.ts` | **Done.** SmartThings from the TV only (`packages/smartthings`). Without it there is no Home card, a film leaves the room as it is, and the header's lights button says that lights need SmartThings (`NO_LIGHTS`). | done |
| 10 | **Continue watching sync** | `GET /resume`, `GET/PUT /resume/<kind>` | was `setResumeServer`, `pushResume`, `syncResume` and half of `syncAllResume` in `catalog-kit/src/lib/resume.ts`, and `SYNC_BACKEND=secretary` | **Done.** Nuvio Cloud syncs progress, My List and collections, and is the only backend; signed out, the TV keeps its local list. Checked first on an Android TV emulator (see "Checks"). | done |
| 11 | **"Server online" status** | `/resume` used as a health check | was `serverOnline` in `app.tsx` | **Done.** No server icon under the name, and no line about it in the profile menu. | done |
| 12 | **Hand-off from the phone** | `POST /handoff`, `GET /handoff/<kind>` | was `consumeHandoff` in `catalog-kit/src/lib/resume.ts` | **Done.** Nothing called it. The phone app opens titles on the TV through its own relay (`docs/phone.md`). | done |
| 13 | **Streams fallback** | `GET /stream/<type>/<id>.json`, `GET /resolve/<hash>`, `/manifest.json` | was `createStreamClient` in `catalog-kit/src/lib/streams.ts`, behind `createPluginStreamClient` | **Done.** The plugins and addons on the TV find the streams and debrid resolves them there (`packages/plugins`, `packages/core`). With nothing found, the search ends at once. Checked first on a Chromecast HD (see "Checks"). | done |
| 14 | **Debrid cloud list** | `GET /cloud` | none on the TV (Desk only) | Goes with the server. | none |
| 15 | **Secretary Desk** (phone companion) | `/companion`, `/remote`, `/health` | was the notice "ask from your phone at …/companion" (`app.tsx`) | **Done.** The TV no longer sends anyone there: "No TV keyboard here". The phone app (`docs/phone.md`) is what a phone is for now. | done |
| 16 | **Build, deploy and hosting** | n/a | was `SECRETARY_TV_SERVER_URL`, `SERVER_URL` and the `serverUrl` prop of `CatalogHost` and `CatalogApp` | **The TV's side is done.** Left, once the owner says so: `packages/server` with its tests, the root `Dockerfile`, `docs/hosting.md`, its lines in `.env.example`, and the README's and `CLAUDE.md`'s words about it. | S |

## Order

Rows 1 to 13 and 15 are done, and so is the TV's side of row 16. Deleting the server closes the retirement; row 14 goes with it.

## Checks

**Row 10, 28 December 2026**, on an empty Android TV emulator (Android 14), a build without keys and without a server address,
signed in to Nuvio on a test profile. A film at 42% and an episode at 43% were put on the profile on Nuvio only; the app's
storage was then emptied but for the sign-in, and the page loaded anew. Continue watching came back with both, the newest first,
with their art, episode and progress. The same again once the server's code was gone, from an emptied app and a real first
sign-in with the code on the screen. Not tried on a Samsung TV or a real Android TV.

**Row 13, 28 December 2026**, on a Chromecast HD with a build that had the server's address, on a test profile: the same titles
with the address as it was, then with it emptied before the page's code ran. No server answered at that address, and without
`UPSTREAM_ADDON` it has no streams to give (`/stream` is then an empty list), so it added nothing in either state.

| Title | With the address | Without |
| --- | --- | --- |
| A film | 15 sources, plays | 15 and the same first choice, plays |
| An episode of a well-known show | 20 sources, plays | 20 and the same first choice, plays |
| An anime episode | 16 sources, plays | 16 and the same first choice, plays |
| An episode of a little-known show | 7 sources, "Playback error" | the same |
| A film not out yet | none; the one time the server was asked, "address unreachable" after 3.2 s | none, and nothing asked |

Not tried: a server running with an addon of its own, which nobody here has set up.
