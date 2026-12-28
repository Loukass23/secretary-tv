# Secretary Manager

A small web app for a family with several Nuvio accounts: one dashboard for every account and profile, a login for each
person, shared rules, collections in both languages, profile pictures, and a nightly backup. In French and English. It runs on your own server and talks to Nuvio Cloud, or to a
self-hosted Nuvio server.

Recommendations come in a later phase.

**Try changes on a spare profile first.** The calls that write were taken from the self-host schema and tested against
a fake server (`packages/manager/test/fake-nuvio.ts`), not yet against Nuvio Cloud.

## Hosting it

You need a Linux server with Docker, and a domain that points at it. Ports 80 and 443 must be free.

```bash
git clone https://github.com/Loukass23/secretary-tv && cd secretary-tv
cp .env.manager.example deploy/manager/.env    # MANAGER_SECRET and MANAGER_DOMAIN
cd deploy/manager
docker compose up -d --build
docker compose logs manager                     # the link that makes the first admin
```

- **Keep a copy of `MANAGER_SECRET` elsewhere.** It encrypts the linked accounts and the backups. The manager refuses
  to start with another one.
- `TMDB_API_KEY` is needed for collections (free, at themoviedb.org, Settings, API). `TVDB_API_KEY` is optional.
- The setup link is new at every start until it is used once.
- To update: `git pull`, then `docker compose up -d --build`.
- Everything is in the `data` volume, in one SQLite file. Back up the volume with the manager stopped, and never next
  to the secret.

To look at it without an account, with a make-believe Nuvio:

```bash
pnpm --filter @secretary/manager-web build
pnpm --filter @secretary/manager demo
```

## People

- **Admins** see every account, link and unlink them, make backups and invite people.
- **Members** see only the profiles an admin gave them. On those they can change the name, colour and picture, and
  accept the family's suggestions. The server checks this on every request.
- An invite is a link that works once, for 7 days. A forgotten password is replaced with the same kind of link, which
  also signs the person out everywhere.
- Passwords are hashed with scrypt. Eight wrong tries for a name from one address stop that address for 15 minutes.
- Passkeys are not supported yet.

## Accounts

- An account is linked by approving a sign-in on Nuvio, as a TV is. The manager never sees the password. Its owner can
  approve from anywhere with the link.
- Each account has a session of its own, encrypted in the database and renewed by one client only: Nuvio's refresh
  tokens change at each use, and two users of one would sign each other out.
- **Needs linking again** means Nuvio ended the session. Linking again keeps the account's people and backups, and
  refuses a different Nuvio account.
- Unlinking ends only the manager's session. The other devices stay signed in.
- Addon and plugin addresses often hold a personal key, so the dashboard shows their name and server only. Of the
  service keys it shows which exist.
- The dashboard is read again when it is over a minute old, or with Refresh.

## Changing profiles

Every change, from anywhere in the manager, goes the same way (`changes.ts`):

1. **Plan.** The profile is read and the change worked out. The browser gets the lines to show and a token that names
   exactly this change from exactly this state.
2. **Apply.** The profile is read again. If the token no longer fits, because someone changed the profile meanwhile,
   nothing is written.
3. **Keep.** The state before and after is stored encrypted, then only the parts that differ are written.
4. **Check.** The profile is read back. When Nuvio refused part-way or kept something else, Activity says so.

- A read that may be wrong stops the change: Nuvio's lists are replaced whole, so an empty answer is believed only when
  the server's own count is zero too.
- A copy never empties a list. Plugins of kinds the manager does not know, and unknown fields of collections, are kept.
- Nuvio is asked at a pace, or it refuses the whole home for a while (`docs/nuvio-cloud.md`, "YouTube channels"). One profile
  takes a moment, a dozen about a minute and a half. The nightly backups and the hourly rules wait in the same line.
- Two devices can still cross in the moment between the second read and the write: Nuvio has no way to say "only if
  unchanged".
- **Undo** (Activity) puts back the parts a change touched, and leaves what was changed since in other parts. It is
  planned and shown like any change. Changes can be undone for 90 days.

## Rules

A rule says that a profile has an addon or plugin (at the top of the list if wanted) or never has it, uses the family's
key for a service, or follows profile 1's lists. It is for the whole family, a group (adults, kids, French, English) or
one profile. It can also say that a profile has one of the manager's collections, or never has it.

- **The narrowest rule about a thing counts:** profile, then group, then family. A rule that is off exempts its group or
  profile from a wider one. Between two groups, a block beats a requirement.
- **Suggest** waits for someone to accept it. **Enforce** is put back every hour. New rules start as suggestions.
- A rule put back three times in a day on one profile is paused there for the day, and the activity log says so:
  something else keeps changing it.
- A profile that follows profile 1's addons or plugins is not given its own by a rule.
- Deleting a rule leaves what it did. Undo does not stop an enforced rule from doing it again.
- An addon's address and a service key are encrypted, and are never sent back to the browser.
- Services: MDBList, TMDB, IntroDB, Anime Skip, TorBox, Premiumize and Real-Debrid, the ones Nuvio syncs. Which apps
  read which key is up to them.

## Collections

Ten collections, written once for French and English (`packages/presets`): Discover, Streaming services, Genres,
Decades, Studios, Sagas, Award winners, Kids, Anime and French cinema.

- Each profile has a language and a country, chosen on the Collections page. Without a choice, the English group gets
  English and the United States, everyone else French and France.
- The ids are the same in both languages (`sectv:genres`), so changing language edits a collection in place.
  Collections with other ids belong to the family and are never touched. Changes made to the manager's own in the Nuvio
  editor are lost the next time it is applied.
- Applying from the Collections page takes away the manager's collections that are not chosen. A rule only adds or
  blocks the one it names.
- They have emoji covers: no artwork ships with them.

**Who answers a row.** The apps read most rows from TMDB themselves, so those work without the manager. Their titles are
in the app's own TMDB language. Rows whose question changes come from the manager's addon: new releases, trending, prize
winners, and everything in Kids, because the apps cannot filter by age rating.

**Kids** has family and animated films rated G or PG in the United States, and series TMDB files under Kids. Films
without a US rating are left out. It is a list, not a lock: the rest of the app is as open as before.

**Numbers are checked.** Studios and sagas are asked for by TMDB number. Before writing, the manager asks TMDB for the
name behind each one and leaves the folder out when it is not the expected one. Streaming services are looked up in the
profile's country. The page says what is left out. When TMDB does not answer, nothing is written.

Prize winners come from Wikidata (CC0), read on 2026-12-22 (`awards.ts`); they do not update by themselves.

### The addon

`/secretary-addon/<token>/manifest.json` is a Stremio-protocol addon with lists and, if wanted, title pages. It has no
streams. The manager adds it to a profile with the first collection that needs it.

- Each profile has its own address. Anyone who has it can read the lists; "New addon address" stops the old one.
- Its catalogs are kept off the home screen (`showInHome: false`, which Secretary reads too).
- A profile that follows profile 1's addons reads its rows through profile 1's copy. Profile 1 then gets the addon too,
  and the language is part of each catalog's id.
- **Titles and descriptions too** puts the addon first and answers title pages in the profile's language, with
  TheTVDB's episode numbers when there is a key. Without TheTVDB, or when it is down, TMDB's are used.
- Titles without an IMDb id are left out: streams are found by it.
- Answers are cached in the database: lists for 6 hours, titles up to a week. When TMDB is down the old answer serves,
  for a month at most.

## TV set-up

For a TV app that ticks a poster by its IMDb id and reads only the newest 2,700 history entries. The lists and pictures
come from Secretary Edge (`docs/edge.md`), so the manager itself can stay on a computer at home. Set `EDGE_URL` and
`EDGE_KEY` (its `ADMIN_KEY`); without them the page says so.

1. **Collections.** Puts one kit on the chosen profiles: anime, studios, genres, decades and streaming services. It goes
   the way of every change here: shown, applied only if nothing moved, undone from Activity.
   - **Each profile has a set**: anime first, films only, a balance of films, series and anime, or that without anime. Another set takes the
     place of the one before; the family's own collections stay. The three last ones need the profile's own addons.
   - **A profile in the kids group** gets one collection instead, for under sevens, and loses every other. Its address
     opens no other list. It needs addons of its own: profile 1's would open everything. Set the profile up again after
     changing its group. Search and other addons are not limited by this.
   - The Collections page and collection rules leave a profile with the TV set-up alone: they write the same ids.
   - Collections with the same ids are replaced; the others stay. The manager's own addon goes when nothing uses it.
   - **Switch off the addons these lists replace** turns off, and does not remove, an addon that a replaced collection
     used and no other does. Its rows on the home screen go too.
   - A profile that uses profile 1's addons reads the lists through profile 1, which has to be set up first or with it.
     It gets no watchlist, as that would be profile 1's.
   - The streaming services are numbered for France: another country does not get that collection. Titles follow the
     profile's language; studio and genre folders keep their names, which are in the pictures too.
   - The profile's address and its MDBList key are given to Secretary Edge when the change is applied, not before.
2. **Streams.** Gives a profile the family's own streams at a private address (`STREAMS_URL` and `STREAMS_KEY`), and keeps
   one other stream addon beside them.
   - **Which app does this profile use?** Nuvio from the Play Store takes no plugins, so it gets an addon. Secretary and a
     Nuvio installed by hand get the plugin. A profile used in both kinds gets both; an app that takes both may then show
     the same stream twice. The choice starts on what the profile has now, and what is no longer chosen is taken out.
   - Both are at the profile's one address (`/u/<token>/manifest.json` and `/u/<token>/addon/manifest.json`), with the same
     language and set. Another address of the same server in either list is replaced in its place.
   - The addon gives streams and no lists. It goes before the other addons that give streams, and is never offered as the
     backup or switched off as one.
   - The manager reads each other addon's manifest to see which give streams. All but the chosen one are switched off, not
     removed. One that does not answer, or that fills a collection of the profile, is left as it is.
   - The streams are in French, in French and English, or in English. Until one is chosen here they follow the language of
     the profile's titles. The choice is saved at once, apart from the change to the profile, so Undo does not touch it.
   - A profile with a set without anime gets none in its streams. The server is told of every such change, at the same address.
   - The address opens just before the profile is written, and stays open while the profile has the plugin or the addon. It
     closes when it has neither: by Remove, by undoing the set-up, or when the account is deleted here. Unlinking alone
     leaves it open. Undoing a removal, or copying either to another profile, makes a new address.
   - A profile that uses profile 1's addons can take the plugin only, one that uses profile 1's plugins the addon only. One
     that uses both is refused: set up profile 1.
   - Every address plays through the server's own debrid accounts, and nothing in it looks at age ratings.
3. **Watched history.** Needs an MDBList key on the profile. Shows what Nuvio and MDBList lack of each other, then writes
   exactly that. The rules are those of `packages/edge/src/sync.ts`. Nothing is deleted, and what someone took away is
   listed, not put back. The ticks are dated now in Nuvio only; the manager remembers those dates so that they never
   reach MDBList. There is no undo, and nothing runs it by itself.

4. **Home screen.** Which cards Secretary shows on the TV: the TV reads it from Nuvio's settings store
   (`docs/nuvio-cloud.md`, "Home settings").
   - Applying a set in step 1 does it too: *Balanced, no anime* hides Anime, *Films only* hides Anime and Shows, and
     another set shows them again. A card chosen by hand here stays as chosen.
   - The viewer can still add or remove a card on the TV, and that comes first. The page does not show it.
   - The profile's language goes with it, for Secretary's own texts (`docs/language.md`). After choosing another language on
     the Collections page, apply this step or step 1 again: the page says when the TV was told another one.
   - A profile in the kids group is marked as a child's when step 1 is applied, which turns on Secretary's kids mode
     (`docs/launcher.md`). Taking it out of the group counts once step 1 is applied again.
   - Profiles set up before this step need step 1 or this one once. Undo works as for any change.
   - An older self-hosted Nuvio without the settings store still gets its collections, but no cards.
5. **Nuvio apps.** Languages, playback and title details of Nuvio's own TV and phone apps (`docs/nuvio-cloud.md`, "The Nuvio
   apps' settings"). It needs neither Secretary Edge nor the steps above.
   - **Three presets**: French that plays by itself, the same for a child, and English dubs first with sources picked by
     hand. All of them turn off comments, friends, polls and P2P. The last one keeps titles in the profile's language.
   - A profile in the kids group takes the child's preset only: it also turns off similar titles, cast, studios, networks,
     sagas and the suggestions at the end of a film, which lead to titles nobody checked.
   - Only these settings change. Undo puts back what the change made of them, and leaves what someone chose since.
   - An app takes them when it is opened again. Nothing puts them back later: what a viewer changes on a device stays.
   - The official apps keep their P2P switch on the device, off at first: only nuvio-native-legacy's can be changed here.

## YouTube

The channels each profile follows, without a Google account (`docs/youtube.md`). The TV shows their new videos (`docs/youtube.md`, "The screens").

- **Everyone has this page:** a member sees and changes the profiles given to them, an admin all of them.
- Channels are searched for, pasted as links or @names, imported from a file, or added from another profile. An import is read in
  the browser: only the channels' ids and names go to the manager.
- A change goes the way of every change here: shown, applied only if nothing moved, undone from Activity. Of a long import the
  check names twelve channels and counts the rest.
- **What someone follows or leaves on a TV comes before this list.** The page shows it beside the list and never writes it.
- **A profile in the kids group gets none**, by hand or by undo: YouTube's player suggests videos nobody checked. A list it had
  before can still be emptied.
- The search and the names come from YouTube itself, asked by the manager. Each person has 200 lookups in 15 minutes.
- An older self-hosted Nuvio without the settings store cannot keep them, and the page says so.
- Tried on Nuvio Cloud on 2026-12-24: a list of three was kept and came back as sent.

## Pictures

- JPEG, PNG or WebP up to 5 MB, cut to a square and redrawn at 512 px: nothing of the original file is kept, so no
  place or date.
- They are served at `/avatars/<id>.webp` without a sign-in, because TVs cannot sign in. The address cannot be guessed,
  but anyone who has it can open it.
- A member with a profile in the Kids group needs an admin to approve their uploads.
- A profile takes pictures from the gallery only. Keep the manager's domain: the profiles point at it.

## Backups

Nuvio's own backup document (`sync_export_account_backup`), compressed and encrypted. One is made for each linked
account every day and kept 14 days; the ones made by hand stay. A failure is in the activity log and tried again after
6 hours.

- The download is the plain JSON that Nuvio's account dashboard and `import-account` read. It holds addon addresses
  with their keys: keep it private.
- PINs, tracker sign-ins and service keys are not in it: Nuvio leaves them out.
- The manager cannot restore one yet.

## Code

- `packages/manager`: the server (Hono, sharp, `node:sqlite`; Node 24, no build). `app.ts` has the routes, `members.ts` the
  logins, `links.ts` the accounts, `rules.ts` what rules and copies mean (pure), `policy.ts` the stored rules, `changes.ts`
  every write to a profile, `pace.ts` how fast Nuvio is asked, `avatars.ts`, `backups.ts`, `tv.ts`, `home.ts`, `apps.ts`, `streams.ts` and `history.ts` the TV set-up, `youtube.ts` the YouTube channels, `remote.ts`
  the calls and private addresses the first two share, `vault.ts` the encryption, `db.ts` the migrations.
- `packages/meta`: TMDB and TheTVDB, with their cache. `packages/presets`: the collections and their compiler.
  `collections.ts` and `addon.ts` in the manager put them on profiles and serve their rows.
- `packages/nuvio/src/state.ts`: reads a whole profile, and writes back the parts that differ.
- `packages/manager-web`: the web app (Preact, Vite). `i18n.ts` holds both languages; a test keeps them complete.
- `packages/manager/test/fake-nuvio.ts`: the Nuvio server the tests and the demo use.
