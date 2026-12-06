# YouTube spike: transport and deep link (TV, 2026-12-06)

Measured on the living-room TV (GU43DU7199UXZG, Tizen 9.0, Chromium 120 WRT) inside Secretary, deployed from
`packages/launcher` with `tizen.mjs deploy`, driven with `cdp.mjs <port> eval`. The page runs at `file:///index.html`
(origin `file://`), with `<access origin="*" subdomains="true"/>` in `config.xml`.

## 1. Cross-origin fetch from the widget: no proxy needed

Every response below came back with `Response.type === "basic"` and a readable body, including error statuses. The
widget's `access origin="*"` means Chromium does not apply CORS to it at all: no preflight failure, custom headers
(`Authorization`, `X-Goog-Visitor-Id`) go through.

**InnerTube browse** (signed out):

```js
await fetch("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    context: { client: { clientName: "TVHTML5", clientVersion: "7.20241201.18.00", hl: "en", gl: "US" } },
    browseId: "FEwhat_to_watch",
  }),
});
// 200, type "basic", application/json, 3307 bytes
```

Signed out, the TV home is empty: `contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer`
holds only a `searchBarRenderer` and a `feedNudgeRenderer` ("Make YouTube your own ... Sign in"), zero `videoId`s, and
`responseContext.serviceTrackingParams` says `browse_id FEtopics`, `logged_in 0`. A real feed needs a signed-in token.

Same call with `Authorization: Bearer <invalid>`: `401`, type `basic`, readable body:
`"Request had invalid authentication credentials. Expected OAuth 2 access token, login cookie or other valid
authentication credential."` (`reason: "authError"`). So a bearer token is the way to sign InnerTube calls from the TV.

**Data API v3**:

| Call | Result |
| --- | --- |
| `GET https://www.googleapis.com/youtube/v3/videos?part=snippet&id=jNQXAC9IVRw` (no key) | `403`, `"Permission denied on the service."`, `reason: "forbidden"`, readable |
| same with `part=snippet,contentDetails,statistics&key=<YOUTUBE_API_KEY from .env.tizen>` | `200`, `youtube#videoListResponse` with the item |
| `GET .../youtube/v3/subscriptions?part=snippet&mine=true` with `Authorization: Bearer <invalid>` | `401`, same "invalid authentication credentials" body |

**OAuth device-code endpoints** (POST JSON with a made-up `client_id`), both reachable and readable:
`https://oauth2.googleapis.com/device/code` and `https://www.youtube.com/o/oauth2/device/code` each answer `401`
`{"error":"invalid_client","error_description":"The OAuth client was not found."}`. Device sign-in can run on the TV.

**Conclusion:** `packages/youtube` can call `youtubei` and the Data API straight from the TV. A server proxy is not
needed for CORS; keep one only if a client secret must stay off the TV.

## 2. Deep link into the YouTube app (111299001912)

On this TV the YouTube app runs resident as `com.samsung.tv.cobalt-yt` (seen in `tizen.application.getAppsContext`);
`111299001912` is the id to launch. Every variant below got the success callback from `launchAppControl`, so the
callback says nothing about whether the video opened; the screen was checked by eye. YouTube was already running
(warm) in every try.

| # | `ApplicationControl(operation, uri, null, null, data)` | On screen |
| --- | --- | --- |
| 1 | `view`, `https://www.youtube.com/watch?v=jNQXAC9IVRw`, `[]` (what `openYoutube(watchUrl(id))` in `apps.ts` does today) | YouTube came forward still playing the video it had before: **launch only, the URI is ignored** |
| 2 | `view`, `null`, `[ApplicationControlData("PAYLOAD", ['{"values":"v=jNQXAC9IVRw"}'])]` | Secretary went to the background but YouTube did not come up |
| 3 | `view`, `https://www.youtube.com/tv#/watch?v=jNQXAC9IVRw`, `[]` | YouTube home |
| 4 | `view`, `null`, `[ApplicationControlData("PAYLOAD", ["v=jNQXAC9IVRw"])]` | **The video plays** |

(`view` is `http://tizen.org/appcontrol/operation/view`.) The working call:

```js
const data = [new tizen.ApplicationControlData("PAYLOAD", [`v=${id}`])];
const ctl = new tizen.ApplicationControl("http://tizen.org/appcontrol/operation/view", null, null, null, data);
tizen.application.launchAppControl(ctl, "111299001912", onOk, onErr);
```

The payload is the plain `v=<id>` query string, not JSON. `openYoutube` in `packages/launcher/src/apps.ts` needs to
send this instead of the watch URL. Not tried: a cold start of YouTube (it is resident on this TV), and extra query
parameters such as `&t=` for a start time.

After any successful launch Secretary is suspended in the background, so a CDP `eval` hangs until Secretary is
relaunched (`sdb shell 0 was_kill <pkg>` then `sdb shell 0 debug <pkg>.Launcher`).

## 3. YouTube TV-client device-sign-in token for Data API v3

**Untested**: no such token was at hand, and none was created. What is known from part 1: both Google device-code
endpoints are reachable from the TV, and both InnerTube and the Data API accept a bearer token header from the
widget, so the only open question is whether Google accepts the TV client's token (scope
`http://gdata.youtube.com https://www.googleapis.com/auth/youtube`) on `www.googleapis.com/youtube/v3/*`. To test:
sign in once with the TV client's device flow, then call `GET /youtube/v3/subscriptions?part=snippet&mine=true` with
`Authorization: Bearer <token>`. Keep the token out of the repo.
