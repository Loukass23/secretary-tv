# Simkl

Secretary can keep a Simkl account in step with what is watched on the TV. Simkl is a **tracker** beside the sync
backend: Nuvio Cloud (or the home server) still holds Continue watching. Simkl is told what plays and what was
watched, and its history comes back as watched marks.

## Setting it up

1. Create an app at simkl.com/settings/developer. New apps are OAuth 2.0 apps.
2. Put its client id in `.env.tizen` as `SIMKL_CLIENT_ID` (64 characters) and its secret as `SIMKL_CLIENT_SECRET`, then
   deploy. A build without an id shows Simkl as unavailable.
3. On the TV, go to Settings › Accounts › Simkl and press OK. The preview shows a code, and a QR for simkl.com/pin with
   the code filled in. Confirm on a phone, and the TV connects within a few seconds. The code lasts 15 minutes.

The sign-in is the OAuth 2.0 device flow: `POST /oauth2/device` gives the code, and `POST /oauth2/token` (with the
client secret) answers `authorization_pending` until the phone confirms. `slow_down` adds 5 s between checks. An app
made before OAuth 2.0 is refused at `/oauth2/device` and falls back to the older `/oauth/pin`.

The sign-in asks for `media:read media:write`. Without a scope Simkl gives a token that can only read: every scrobble and
history call is then refused with a 403. Accounts connected before 22 December 2026 have such a token and must be
disconnected and connected again.

The token is stored on the TV (`sectv.simkl.token`). An OAuth 2.0 token is renewed with its refresh token a minute
before it runs out, once at a time. A 401 answer, or a refresh Simkl refuses, forgets the token, and the line goes back
to "Not connected".

## What is sent

| When | Call | Where |
| --- | --- | --- |
| Playback starts, pauses or the player closes | `/scrobble/start`, `/scrobble/pause`, `/scrobble/stop` with the percentage watched. Simkl marks it watched at 80 % or more. | `PlayerView` `persist()` → `reportPlayback` (`catalog-kit/src/lib/resume.ts`) |
| A film or episode plays to the end | The scrobble stops at 100 %, or `/sync/history` when nothing was scrobbling | `saveProgress` → `ResumeTracker.finished` |
| A title is marked watched or not watched by hand | `/sync/history` or `/sync/history/remove` | `markTitleWatched` → `ResumeTracker.watched` |
| An episode or a season is marked by hand (long OK on an episode or a season on the title page) | `/sync/history` or `/sync/history/remove` with those episodes | `markEpisodesWatched(…, type)` → `ResumeTracker.episodes` |
| A sync (each return to the home) | `/sync/activities`, at most every 15 minutes; `/sync/all-items` only when a watchlist moved. Sync now clears the wait | `syncAllResume` → `pullTrackers` |

Ids are the catalog's own: IMDb `tt…` ids go as `imdb`, and `tmdb:`, `kitsu:` and `mal:` ids go as their number.
Titles with any other id are skipped. Unmarking a title or episodes removes them from the Simkl history too.

**Reading the history back** follows Simkl's sync guide (`syncWatched`). Simkl suspends client ids that poll
`/sync/all-items` without checking `/sync/activities` first.

- The first sync reads the timestamps, then shows, films and anime one after the other. Later ones ask only for what
  changed since the saved timestamps (`date_from`), and for nothing when no watchlist moved.
- The timestamps are kept in `sectv.simkl.snapshot`, and only after every call succeeded. A failed sync is therefore
  asked again in full. A 429 waits the 15 minutes.
- Connecting an account, disconnecting it, or clearing this TV's watched lists (another Nuvio profile) forgets the
  timestamps (`simklStartOver`), so the next sync reads everything again.
- Titles removed on Simkl are not removed here, as before.

A show's poster carries the tick once it is **caught up**: every aired episode watched, even while it is still running
(Simkl calls only ended shows "completed"). The sync reads it from all-items' `watched_episodes_count` against
`total_episodes_count` minus `not_aired_episodes_count`; without Simkl the title page works it out from the episodes
marked on this TV (`isCaughtUp`). A new episode airing takes the tick away on the next sync or visit.

## Code

- `packages/simkl`: the client (`createSimkl`), the sign-in (`startPin`, `checkPin`, `waitForPin`) and the token refresh, and the bodies, scrobble,
  history, all-items and stats (`sync.ts`). These are pure where they can be and are tested with a fake fetch.
- `catalog-kit/src/lib/simkl.ts`: `simklTracker()` implements `ResumeTracker`. Also `simklStats()` (cached for a day,
  for the profile page) and `simklSignOut()`.
- `launcher/src/accounts-settings.tsx`: the Accounts category, the one client, and `startTrackers()`, called once in
  `app.tsx`.
