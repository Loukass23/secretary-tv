# Secretary Edge

A Cloudflare Worker for the TV set-up of one or more Nuvio profiles: lists whose ids match the watched history, the collections' pictures
with a one-year cache, and a sync of the watched history between Nuvio and MDBList. It runs on the free plan.

It writes only when told to (`scripts/plan.ts`, `scripts/sync.ts`): there is no automatic sync.

## Why

- A TV app that looks a title's tick up by its id finds none when a list gives `kitsu:` ids and the history has IMDb
  ones. These lists give one IMDb id for each show.
- Some apps tick a series' poster only from a whole-title row. Episode rows fill the episode list and nothing else.
- Collection covers of 3 MB with a ten-minute cache are fetched again and again.

## Setting it up

```bash
cd packages/edge
pnpm idmap                          # public/idmap.json: TMDB and Kitsu ids to IMDb, from Fribb/anime-lists
pnpm art <collections.json>         # public/art/, and .edge/art.json with old address -> new path
pnpm ship
pnpm dlx wrangler@4 secret bulk .dev.vars
```

`.dev.vars` (not in git) holds `ADMIN_KEY` and `ADDON_TOKEN` (long random strings), `TMDB_API_KEY`, and `MDBLIST_KEY` when the Nuvio profile has none stored.

Then open `/setup`, type the `ADMIN_KEY`, and connect Nuvio. The Worker gets a session of its own: Nuvio's
refresh tokens change at each use, so two users of one would sign each other out.

A deploy takes a minute or so to reach the Durable Object, which answers with the old code until then.

**Deploy from the checkout that has `public/art`, `public/idmap.json` and `public/kit.json`.** They are not in git, and a deploy
from a fresh clone or worktree takes them off the live Worker.

`player/` is another Worker, for YouTube's player page (`docs/youtube.md`). `pnpm player` deploys it from anywhere.

## Comparing

`pnpm snapshot https://<worker> [profile]` prints the counts and keeps everything read in `.edge/` (not in git: addon
addresses hold keys). It reads only. Everything is brought to an IMDb id with TheTVDB's episode numbers:

- MDBList numbers episodes as TMDB does and also gives TheTVDB's; those are used, unless they belong to another series.
- A `kitsu:` entry is placed only when it is a whole season by itself. The second half of a split season is not: its
  episode 1 is not the season's.
- What cannot be placed for certain is counted apart, never guessed.

## The sync

`pnpm sync https://<worker> [profile]` reads both services, prints what a sync would write, and keeps the whole plan
in `.edge/sync-plan.json`. With `--write` it then sends it, once: a plan cannot be sent twice, every entry is written
down before it goes (`/admin/sent`), and a service that refuses stops the run. **Nothing runs it on a schedule.** The
rules are in `sync.ts`:

- MDBList is the reference. Each service gets what it lacks, with the real date.
- Nothing is deleted. What disappeared from one since the last sync is listed, not put back.
- Episodes whose number may mean another one elsewhere, that have no date, or are specials are listed, not sent.
- The TV's ticks: finished films and series have a whole-title row, dated again before 2,700 newer rows push it out.

## Other profiles

The profile above is the Worker's own. Others are set up from the manager (`docs/manager.md`, "TV set-up"), which reads
their history itself and needs only lists and pictures from here:

- `pnpm kit https://<worker>` makes `public/kit.json` from the Worker's own profile: its converted collections without its
  address. Run `pnpm heroes` after it, then deploy. The manager puts that kit on the profiles it is asked to.
- Each profile gets an address of its own (`/a/<token>/`), kept here as a hash with its language, country and MDBList
  key. Two profiles share the cache of every list but the watchlist and what is being watched.
- For the Worker's own profile the manager goes on from what the syncs here remember. Use one or the other from then on.

## Children's profiles

A profile the manager marks as a child's gets an address of another kind: its manifest has only the lists in `kids.ts`,
and every other list answers 404 there. They are for under sevens. TMDB's own filter passes a film when any one of its
ratings fits, so each title's ratings are read: films rated G and series rated TV-Y in the US, and nothing higher in
France or Britain. A title without a US rating is left out, and a check that fails fails the page.

It also serves title pages (description, seasons, episodes), for titles that pass the same check: the profile then needs
no other addon for them, which would bring its unfiltered lists and search along.

`pnpm kids` makes `public/kit-kids.json` (the collection in both languages) and its covers. Deploy after it.

## Sets

Beside the anime collections there are three sets, in `sets.ts`: `films` (films only, no anime: rankings, timelines,
services, genres, directors, studios, sagas, decades, prizes), `balanced` (films, series and some anime) and `general` (the balanced one without anime, also in its services and search). The manager says which one a
profile has. Its manifest then has only that set's lists.

`pnpm sets` checks every studio, saga and director number and every timeline title by name, then makes `public/kit-films.json`,
`public/kit-balanced.json`, `public/kit-general.json` and their covers; `pnpm sets general` makes that one only. Deploy after it. TMDB cannot be asked to leave anime out, so Japanese
animation and whatever the id table calls anime is dropped title by title.

With `TVDB_API_KEY` (and `TVDB_PIN`) among the secrets, episodes on title pages are numbered as TheTVDB does, which is
what the watched history goes by. Without it, as TMDB does.

## Rankings and timelines

- **Rankings** (`sectv:rankings`) are lists that end at their number (`top` in `rows.ts`), by TMDB's score among titles with
  enough votes. Films and series are apart: a list of both would be put in order page by page only. The posters have no
  numbers on them. An app with a ranking view draws them, and may have to be told to, folder by folder.
- **Timelines** (`sectv:timelines`) are in `timelines.ts`: universes in the order of their story, with a second list in
  the order they came out. A series is there once, where its story starts. The films set has the films only. An app's
  own timeline view may sort by year, which undoes the story order.

The three sets have both in `sets.ts`. The anime kit gets its own from `pnpm heroes` (`ANIME_EXTRA` in `rows.ts`).

## Search and title pages

Every address serves title pages, so that what is found opens without another addon.
Every address can be searched, in TMDB's order, under the rules of its lists: a child finds only what passes the
ratings check, the films set finds films that are not anime, the general set nothing that is anime, the others find films and series. A child's search reads at
most three pages of matches, as each match is looked up. What was searched is kept for a day.

## The lists

`/a/<ADDON_TOKEN>/manifest.json`, Stremio's protocol, lists and search only. `rows.ts` has them: discover, studios, genres and
decades from TMDB (Japanese animation), the watchlist and what is being watched from MDBList. Answers are kept 6 hours,
the two personal ones 5 minutes, and an old answer serves when the source is down.

AniList would have been closer to MyAnimeList's genres, but it refuses requests from Workers.

## Pictures

`public/art/` is served as static files, named after their content, so an address never changes its picture. They are
other people's artwork: they stay out of git, and are marked `noindex`.

**Backdrops.** Every folder has a `heroBackdropUrl`, 1920x1080 and without words. Without one an app stretches the cover,
640 pixels wide, over the whole screen. `scripts/pictures.ts` takes Fanart.tv's (4K ones first), else TMDB's, and never
enlarges a small one: the next title of the folder's list is used instead. The cover is cut from the same picture. Larger
than 1920 is no use: TV apps draw no more, and a 4K picture takes 33 MB to decode. `FANART_API_KEY` is read from
`.dev.vars` or the TV app's `.env.tizen`, on the computer that makes the kits only: the Worker never has it.

## Changing a profile

`pnpm plan https://<worker> <profile> <addon id to replace> [--drop <collection ids>]` prints what would change and
writes the titles to tick in `.edge/titles.md`. Nothing is written without one of these:

- `--apply` converts the collections in place (same folders, order and settings) and puts this Worker's addon where the
  manager's was. It writes only over the state it looked at, keeps the old one, and reads the result back.
- `--off` (with `--apply`) also switches the replaced addon off and takes away the folders only it could fill. Without
  it, some apps show that addon's lists on the home screen again, since no collection uses them any more.
- `--undo` puts the addons and collections back, unless they were changed since.
- `--ticks` adds whole-title rows for films and finished series that Nuvio lacks, dated now, because some TV apps read
  only the newest 2,700 rows. That date must never be copied to another service.

A list page takes up to 43 requests to TMDB the first time, and the free plan allows 50 to a call: each page is a call
of its own.
