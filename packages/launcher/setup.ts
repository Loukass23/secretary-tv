/**
 * What a build from the owner's computer sets a TV up with: the name the code reads, and the variable of `.env.tizen` or
 * `.env` it is filled from. All of it ships inside that package, so it is never shared; a released build leaves every one
 * empty and uses what the TV kept (docs/releases.md, "Keys").
 */
export const SETUP: Record<string, string> = {
  __SERVER_URL__: "SECRETARY_TV_SERVER_URL",
  // Empty: the public Nuvio Cloud. SYNC_BACKEND=secretary keeps the home server as the only backend (dev and tests).
  __NUVIO_URL__: "NUVIO_URL",
  __NUVIO_KEY__: "NUVIO_KEY",
  __SYNC_BACKEND__: "SYNC_BACKEND",
  // Watch together (docs/watch-party.md): the room service's origin. Empty hides the feature.
  __PARTY_URL__: "PARTY_URL",
  // The phone app that types here, opens titles and controls what plays (docs/phone.md): its address. Empty hides it.
  __PHONE_URL__: "PHONE_URL",
  // SmartThings from the TV (docs/smartthings.md): the OAuth app, or a short-lived personal token to try things out.
  __ST_CLIENT_ID__: "SMARTTHINGS_CLIENT_ID",
  __ST_CLIENT_SECRET__: "SMARTTHINGS_CLIENT_SECRET",
  __ST_TOKEN__: "SMARTTHINGS_TOKEN",
  // Ask Nest on the TV (docs/launcher.md): Gemini without the server, and where the weather is for.
  // Its own name: tizen.mjs also reads .env, and the server's GEMINI_API_KEY must not end up in a .wgt unasked.
  __GEMINI_KEY__: "NEST_GEMINI_API_KEY",
  __GROQ_KEY__: "NEST_GROQ_API_KEY",
  // The YouTube card (docs/launcher.md): a Data API key for what is popular, and the TV's YouTube app id.
  __YOUTUBE_KEY__: "NEST_YOUTUBE_API_KEY",
  __YOUTUBE_ID__: "NEST_YOUTUBE_APP_ID",
  // The hosted page YouTube's own player runs in (docs/youtube.md, "The player page"). Empty opens videos in the YouTube app.
  __YOUTUBE_PLAYER_URL__: "NEST_YOUTUBE_PLAYER_URL",
  // The viewer's own Google Cloud client for the card's Subscriptions feed (docs/youtube.md). Empty offers only the home feed.
  __YOUTUBE_CLIENT_ID__: "NEST_YOUTUBE_CLIENT_ID",
  __YOUTUBE_CLIENT_SECRET__: "NEST_YOUTUBE_CLIENT_SECRET",
  __WEATHER_LAT__: "WEATHER_LAT",
  __WEATHER_LON__: "WEATHER_LON",
  __WEATHER_CITY__: "WEATHER_CITY",
  // The side lights following the poster in focus (docs/smartthings.md): ms between the moves, and ms of rest first.
  __MOOD_STEP_MS__: "NEST_MOOD_STEP_MS",
  __MOOD_SETTLE_MS__: "NEST_MOOD_SETTLE_MS",
  // The catalog and its player run inside Secretary (docs/embedding-catalog.md), so the catalog's keys are here too.
  __TMDB_API_KEY__: "TMDB_API_KEY",
  __TVDB_API_KEY__: "TVDB_API_KEY",
  __TRAKT_CLIENT_ID__: "TRAKT_CLIENT_ID",
  // Simkl, the watch tracker in Settings › Accounts (docs/simkl.md): the app's client id. Empty hides it.
  __SIMKL_CLIENT_ID__: "SIMKL_CLIENT_ID",
  // OAuth 2.0 Simkl apps authenticate the token exchange with their secret.
  __SIMKL_CLIENT_SECRET__: "SIMKL_CLIENT_SECRET",
  // AniList, the anime tracker in Settings › Accounts (docs/anilist.md): the app's client id. Empty hides it.
  __ANILIST_CLIENT_ID__: "ANILIST_CLIENT_ID",
  __FANART_API_KEY__: "FANART_API_KEY",
  __PLUGIN_REPOS__: "SECRETARY_TV_PLUGIN_REPOS",
  __TORBOX_API_KEY__: "TORBOX_API_KEY",
  __PM_API_KEY__: "PM_API_KEY",
};
