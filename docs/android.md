# Secretary on Android TV

The same app as on Samsung TVs, for an Nvidia Shield, a Chromecast with Google TV and other devices on Android 11 or
later. It is an ordinary app with a tile of its own; it does not replace the home screen or start with the device.

`packages/android` is a small Kotlin shell. It shows `packages/launcher`'s page in a WebView and plays video with Media3
ExoPlayer on a surface behind it, as AVPlay does on a Samsung TV. There is no second UI.

| Part | Where |
| --- | --- |
| Window, remote, keyboard, page | `MainActivity.kt` |
| Player | `Player.kt`, and `catalog-kit/src/player/android.ts` on the page's side |
| What the device, screen and sound output play | `Device.kt`, read by `catalog-kit/src/lib/device.ts` |
| Other apps | `Apps.kt`, read by `launcher/src/apps.ts` |
| The bridge between them | `tv-kit/src/android.ts`, the only file that touches it |

`isAndroid()` is a constant in a build (`SECRETARY_TV_TARGET`), so neither device's package carries the other's player.

## Install

Needs Android Studio (its SDK and JDK are found by themselves) and, on the device, Developer options:

1. Settings › System › About: press OK on the build number seven times.
2. Settings › System › Developer options: turn on USB debugging, and on the Shield Network debugging. A device with only
   Wireless debugging is paired once with `adb pair <address>:<port>`, and its port changes when it restarts.

```bash
cp .env.android.example .env.android   # the devices' names and addresses; other settings come from .env.tizen
cd packages/launcher
node ../tv-kit/scripts/android.mjs key                    # once: makes the signing key
node ../tv-kit/scripts/android.mjs deploy --on shield     # build, sign, install, launch
```

The device asks once whether to trust this computer. A deploy updates the app in place and keeps its sign-ins.

- **Keep a copy of the signing key** (`~/.android/secretary.jks`) and its password (`.env.android`). An update signed with
  another key is refused, and uninstalling first wipes the sign-ins.
- **Never share the APK.** It carries the API keys of `.env.tizen`, as the `.wgt` does.
- Each device signs in to Nuvio by itself, and so for SmartThings, Simkl and AniList.

`android.mjs debug --on shield` prints a port for `cdp.mjs` (`eval`, `logs`, `walk`, `soak`), as `tizen.mjs debug` does.

## What differs from a Samsung TV

- **Voice is not there yet.** These remotes keep their microphone for Google's assistant. The assistant is typed to; the
  microphone on Google's keyboard dictates.
- **4K sources go last** when the device has no 4K output or decoder, as the Chromecast HD (`playsUhd`). Its best is then
  1080p, which also starts without waiting for slower providers.
- **Sound** follows the output in use, asked anew each time. Dolby, DTS and TrueHD go through untouched to a receiver or TV
  that takes them, else the device decodes them if it can. DTS and TrueHD mostly cannot be decoded, so with TV speakers or
  Bluetooth earphones such a track is not listed, and a source with no other fails and the next one runs. Unplugging or
  disconnecting earphones pauses.
- **Frame rate:** the screen switches to the film's rate when a film starts. From Android 12 on that follows the device's
  own "Match content frame rate" setting: only "Always" switches.
- **Seeking** does not reopen the source, as it must with AVPlay.
- **Sound routing through SmartThings** at the start of a film is a Samsung matter and does not run.
- **The picture mode button** shows only with SmartThings set up: it is the TV's mode, not the device's.
- **No CH+/CH- or colour keys** on these remotes. Search, Home, the theme (profile menu) and the picture mode are all on
  screen as well.

## Things learned

- The page is at `file://` with `allowUniversalAccessFromFileURLs`, deprecated but working. Checked on Android 14
  (WebView 113): with it the page and its `blob:` Workers fetch any host with any header, and canvases that drew remote
  artwork can be read, as in a Tizen widget. The WebView loads nothing but Secretary's own page, because the setting and
  the bridge would both be open to whatever else it showed.
- The viewport must be `width=1920, user-scalable=no`. With `device-width` the page is 960 wide, with `initial-scale=1` it
  is twice too large, and a scalable page is zoomed in on whenever a text field takes focus.
- A held OK reaches the page without `repeat` when the WebView passes it on, so the shell sends all remote keys itself.
- `requestFocus()` on a WebView that has focus blurs the page's field, which ended the typing session as it began.
- `showSoftInput` is needed: a field focused by a script does not bring the keyboard up.
- ExoPlayer's buffer is in the app's heap, so its size is taken from the heap's (`Player.kt`, `bufferBytes`).

## Checked

On an Android 14 TV emulator at 1080p (2026-12-24): home, search, typing, film page, a 1080p source chosen over a 4K one,
failed sources passed over, play, pause, seek, leaving during a film and coming back, resume point, opening other apps and
an update that keeps the app's data.

Not checked yet, as an emulator cannot: smoothness and memory on the Chromecast HD, 4K, HDR, Dolby Vision, passthrough,
Bluetooth, frame rate switching, and real remotes.
