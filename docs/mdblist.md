# MDBList

A profile that has an MDBList key gets four things on the TV:

- what plays is sent to MDBList as it happens;
- what was watched elsewhere comes back as watched, and so leaves the home cards;
- its watchlist shows with My List;
- its ratings show on title pages.

MDBList is a **tracker** beside Nuvio, as Simkl is: Nuvio still holds Continue watching. The sync of a whole history between
the two stays by hand, in the family manager (`docs/manager.md`).

## Setting it up

There is nothing to sign in to on the TV. The key is the profile's own, kept on Nuvio, where the family manager puts it
("Set up the TV", MDBList key). Secretary reads it at each return home (`serviceKey`, `sync_pull_provider_credentials`) and
keeps it in memory only. MDBList takes the key in the address, so errors name the path and never the address.

Settings › Accounts › MDBList says whether there is a key. "Send what I watch" is on until it is switched off, for each
profile. "Sync now" reads the history and the watchlist again at once.

**A child's profile has none of it**, key or not: nothing is asked and nothing is sent.

## What is sent

| When | Call |
| --- | --- |
| Playback starts, pauses, or the player closes | `/v2/scrobble/start`, `pause`, `stop`, with `min_progress=90` |
| A film or episode is over | the stop, at 100%; `/sync/watched` when nothing was playing |
| Marked watched or not watched by hand | `/sync/watched`, `/sync/watched/remove` |
| "Remove from Continue" | `/scrobble/clear` |
| Added to or removed from My List | `/watchlist/items/add`, `/watchlist/items/remove` |

A title only glanced at is not sent (`docs/nuvio-cloud.md`, "What Continue watching shows"). A 409 means MDBList recorded it
within the last day: nothing is wrong.

**Episode numbers.** MDBList takes TMDB's. A title page may have TMDB's, TheTVDB's or another catalog's. For a show the two
number differently, MDBList has a map (`/shows/{id}/tvdb-map`), and the page's own list of episodes gives away whose numbers
it has (`packages/mdblist/src/numbers.ts`). When it does not, only an episode both call the same is sent. **What cannot be
placed for certain is not sent**, and neither is a title known only by a Kitsu id. The manual sync is there for those.

## What comes back

- **Watched marks:** `/sync/last_activities` at most every 15 minutes, then `/sync/watched` only when something changed, from
  ten minutes before the last look (MDBList counts a show's episodes a moment after one is watched). A show with every aired
  episode watched counts as up to date.
- **The watchlist**, at most every 15 minutes, is shown with My List, each title once (`library.ts`, `setLibraryBeside`).
  Nothing is copied from one to the other. A change made offline waits in a queue.
- **Ratings** (`titleRatings`): one request a title, kept a week. By name and without logos.

## Limits

- A free account has 1,000 requests a day, for everything that uses the key: Secretary Edge's lists too. After a 429 nothing
  is asked until the time MDBList gave is up.
- A title un-watched on MDBList keeps its tick on the TV.

## Where the code is

`packages/mdblist` is the client, shared with Secretary Edge and the family manager. The TV's side is
`catalog-kit/src/lib/mdblist.ts`, a chunk loaded only for a profile with a key, and `launcher/src/mdblist-account.tsx`.

MDBList allows its answers to be kept for 15 minutes (`cache-control: max-age=900`), so the TV asks with `cache: "no-store"`:
an older answer would bring back what was just taken off.

## Tried on a TV

On a Chromecast HD on 2026-12-25, with a real account, a film was played and then taken away again:

| What | Result |
| --- | --- |
| A long history (some 17,000 episodes), first time | in under a minute |
| The film opened for half a minute | nothing saved, nothing sent |
| Played at 10 minutes, then paused | the place on Nuvio; start and pause on MDBList at 11% |
| Left at 92% | watched on both, its progress cleared on Nuvio |
| Marked not watched | gone from both. MDBList keeps the play itself in its list of plays, which only its site removes |
| Ratings | from all five sources |

**Not tried:** an episode with a real account, a change to the watchlist, and a Samsung TV.
