# Secretary on Android TV

The same app as on Samsung TVs, for an Nvidia Shield, a Chromecast with Google TV and other devices on Android 11 or
later. It is an ordinary app with a tile of its own, and the device's home screen once you switch that on (below).

`packages/android` is a small Kotlin shell. It shows `packages/launcher`'s page in a WebView and plays video with Media3
ExoPlayer on a surface behind it, as AVPlay does on a Samsung TV. There is no second UI.

| Part | Where |
| --- | --- |
| Window, remote, keyboard, page | `MainActivity.kt` |
| Player | `Player.kt`, and `catalog-kit/src/player/android.ts` on the page's side |
| The screen at the film's frame rate | `ScreenRate.kt`, and `FilmReaders.kt`, which reads the rate of a Matroska film |
| The screen kept on | `Awake.kt`, for films and YouTube |
| The connection's speed | `Speed.kt`; `catalog-kit/src/lib/speed.ts` keeps it |
| What the device, screen and sound output play | `Device.kt`, read by `catalog-kit/src/lib/device.ts` |
| Earphone buttons | `Buttons.kt` |
| YouTube's player, in a WebView without the bridge | `YoutubeView.kt`, and `launcher/src/youtube/player.ts` on the page's side (`docs/youtube.md`) |
| Other apps | `Apps.kt`, read by `launcher/src/apps.ts` |
| The Home button | `HomeService.kt`, `HomeState.kt`, `HomeRepair.kt`, `VoiceRepair.kt`, and `launcher/src/home-button.ts` on the page's side |
| The mic button, and what is said into the remote | `MicButton.kt`, `Speech.kt`, and `launcher/src/speech.ts` on the page's side |
| Continue watching from other apps | `WatchNext.kt`, read by `launcher/src/other-apps.ts` |
| Screensaver | `Screensaver.kt`; `launcher/src/saver.ts` says what it shows |
| Updates | `Updates.kt`, and `launcher/src/updates.ts` on the page's side (`releases.md`) |
| The bridge between them | `tv-kit/src/android.ts`, the only file that touches it |

`isAndroid()` is a constant in a build (`SECRETARY_TV_TARGET`), so neither device's package carries the other's player.

## Install

The APK of the [latest release](https://github.com/Loukass23/secretary-tv/releases/latest) installs like any other, without
keys. To build it yourself, with yours:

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
- **Never share an APK you built.** It carries the API keys of `.env.tizen`, as the `.wgt` does. The released ones carry
  none.
- **Updates** come from Settings › System from then on (`releases.md`): a deploy is needed again only for a changed key.
- Each device signs in to Nuvio by itself, and so for SmartThings, Simkl and AniList.

`android.mjs debug --on shield` prints a port for `cdp.mjs` (`eval`, `logs`, `walk`, `soak`), as `tizen.mjs debug` does.

## Home button

```bash
node ../tv-kit/scripts/android.mjs home on --on shield    # and home off, which puts back what was there
```

- **Home** opens Secretary on its first card, from any app and from a film here (its place is kept). **Holding Home**
  opens the device's own home, which then stays until Home is pressed again; on a child's profile it does nothing.
  Secretary also comes up when the device starts, and when leaving an app would land on the device's home.
- `home on` changes four things: Secretary's service is added to the accessibility services that are on, its screensaver
  becomes the device's, it may read the list of what other apps left halfway, and it gets `WRITE_SECURE_SETTINGS`, with which
  it switches its own service on again after a bad start (below). `home off` undoes all four; the permission stays when the mic
  button needs it. Without a computer: Settings › System › Accessibility › Secretary (Settings › Home screen › Home button in
  Secretary opens it).
- **The device's own home stays installed and on.** It outranks every installed app (priority 2 on a Chromecast HD, 1 for
  Google's setup app, 0 is all an installed app gets), so Android would never pick Secretary beside it. Turning both off is
  the usual way, and what [free-my-tv](https://github.com/simbasjungles/free-my-tv) does, but its issue 537 found that a
  Chromecast then no longer answers phones that cast to it, and it takes a computer to undo.
- The service sees the remote's keys and which window opens, never what is on the screen (`canRetrieveWindowContent` is
  off). It runs in a process of its own (9 MB on a Chromecast HD), because the system waits for it at every key.
- **It stands down** after three crashes of Secretary in five minutes, by Android's own record of them
  (`getHistoricalProcessExitReasons`) and the page's: Home is the device's own until they are five minutes old.
- **A service that Android gave up on comes back by itself** (below), and Settings › Home screen › Home button says while it
  is on but not running.
- `adb shell input keyevent HOME` does not pass the service: it opens the device's home, and Secretary comes over it. To
  press the key as a remote does, use `adb shell uinput -` with a virtual one.

### When the device starts too slowly

Until January 2027 Home could open the device's own home after a restart of a Shield, with the setting still on.

**The cause.** Android gives a process 10 s from its fork until it reports back (`PROC_START_TIMEOUT`). A Shield with 2 GB is busy
enough while it starts to miss that. Android then kills the process (`am_process_start_timeout` and `am_kill … start timeout` in
`adb logcat -b events`) and drops the service. The accessibility manager is not told: the service stays under "Binding
services" in `adb shell dumpsys accessibility`, and it never asks for one that is in there again. On Android 11 and 12 switching
the service off and on does not take it out, only an update, closing the app by force while the service is on, or a restart
does. Android 14 also takes it out when it is switched off.

A lighter service would not help. None of the app's code has run when the 10 s are over.

**The repair** (`HomeRepair.kt`, `swap` in `HomeState.kt`) goes round that list, which holds names:

- The service exists twice, as `HomeService` and `HomeServiceAgain`. One is always disabled, so Android and its settings know a
  single Secretary.
- When the one in use is on but not bound, and still is not 5 s later, Secretary enables the other, puts its name in the
  setting in place of the first, then disables the first. Android binds the new one, as its name is not in that list.
- An app may enable and disable its own parts, but the setting takes `WRITE_SECURE_SETTINGS`, which `home on` gives. Having both
  names in the setting from the start would do without it, and does on the Android 14 emulator. The Shield takes a disabled one
  out at once, though, and so does Android's newest source (`updateServicesLocked`), so count on that elsewhere.
- Secretary only replaces its own name, and only while it is switched on: it never switches Home on by itself.
- The accessibility manager overlooks a change to a part of an app, so Secretary also changes the state of the whole app,
  between "default" and "enabled", which mean the same.
- It looks once the device is up, after an update of the app, and whenever Secretary or its screensaver comes on the screen.
  The app's own process hears that the device is up (`HomeStart`): sent to the service's process while that was the late one,
  the message was lost with it.
- The repair is a job (`JobService`) in the service's process, which is then there by the time Android binds the service.
  Android starts a job again when its process is late. A broadcast was no good: Android 11 hands those of all apps out one at
  a time, and the one asking for the repair waited there for over a minute, behind another of Secretary's own.
- A repaired service opens nothing by itself, as something may be playing by then. Home works again from there.

Where Home was switched on by hand, Secretary has no such permission. Settings then says "On, but not running": OK changes the
name and opens Accessibility, where Secretary is to be switched on once more. After an update from a version before this, run
`home on` once to give it.

**Google's voice service** misses its ten seconds on a Shield as well, at every restart seen so far. The mic button then opens
Google's assistant, which hears nothing. Android binds that service again only when the setting that names it changes, on any
version up to the newest. So on a Shield, and with `WRITE_SECURE_SETTINGS`, Secretary empties `voice_interaction_service` once after
each start, for 3 s, and writes the same name back (`VoiceRepair.kt`).

- No app can see whether the service is bound, so this is done without looking. That is why it is for a Shield alone.
- It waits 30 s from the message that the device is up. Google's process is running by then, for something else.
- The name waits in a file meanwhile. If the device is switched off in those 3 s, the next start writes it back.

**Going back to a build from before this** can leave Home with the device: it has no second service, and the first may be the
disabled one. Only a newer build enables it again.

To see it on an emulator, stop the process as it is forked, before it reports back: `kill -STOP` through `run-as`, with a
debuggable build.

## Mic button

```bash
node ../tv-kit/scripts/android.mjs mic on --on shield    # and mic off, which gives the button back
```

| Where | What the button does |
| --- | --- |
| Home, title pages, folders, Mood | Secretary's assistant listens |
| The profile page, Watch together's first screen | The home comes back and its assistant listens |
| A film, an episode, a YouTube video | It pauses, the assistant listens over it, and it goes on when that is closed if it was playing |
| Secretary's search, YouTube's, the name of a group | What is said lands in the field |
| Settings, the rest of YouTube | Opens the search of that place and listens |
| A child's profile | Opens the search and listens: it finds what the profile may show. Nothing during a film |
| Watch together, during the film | Nothing: the film is not this viewer's to hold up |
| Any other app | The device's own assistant, as before |

- **Android gives the button to one app**, the one in its `assistant` setting, before any app or accessibility service sees the
  key (`PhoneWindowManager`, `KEYCODE_ASSIST`). So `HomeService` cannot catch it, as it does Home. Secretary puts itself in
  that setting when it comes on the screen and puts back what was there when it leaves. Changing it once from a computer
  would not last: Android writes Google's assistant back into it at every start.
- **`mic on` gives two permissions:** the microphone, and `WRITE_SECURE_SETTINGS`, which lets an app change any protected
  setting. Secretary changes `assistant` with it, the name of its own Home service, and on a Shield the device's voice service, to
  the same name again ("When the device starts too slowly", above). Nothing else. Only a computer
  can give it, so an installed release leaves the button alone. `home on` alone gives it too, with a mark
  (`secretary_mic_button`) that the mic button stays the device's. Talking still works there: OK on the assistant listens, and
  Android asks about the microphone once.
- **If Secretary is killed while on the screen**, the setting still names it. The next press puts it back and opens the
  device's assistant.
- **The device's speech service does the listening** (`SpeechRecognizer`; Google's, on these devices, so what is said goes to
  Google). It is the one that can open a remote's microphone, it needs no key, and it tells the words as they are said.
  `getUserMedia` and the keys of `.env.tizen` are for Samsung TVs. The page's language is the one it listens in.
- **It takes a moment to open**: about 0.1 s, and 0.75 s when Google's process has to start first. What is said before that is
  lost, so the page says "One moment…" until it is open.
- **Spoken replies** work as on a Samsung TV, and need `NEST_GEMINI_API_KEY`.

## What differs from a Samsung TV

- **The microphone is never opened by focus alone**, only by its button or OK: the remote's would open at every pass.
- **4K sources go last** when the device has no 4K output or decoder, as the Chromecast HD (`playsUhd`). Its best is then
  1080p, which also starts without waiting for slower providers.
- **Sound** follows the output in use, asked anew each time. Dolby, DTS and TrueHD go through untouched to a receiver or TV
  that takes them, else the device decodes them, and where it cannot, FFmpeg does and Android mixes the channels down to
  what the output has. Unplugging or disconnecting earphones pauses. Play and Pause on Bluetooth earphones act as the
  remote's, while a film is on screen.
- **Sources whose sound the device cannot play go last** (`soundCaps`, `playsSound` in core/caps.ts), as far as their names
  say. With FFmpeg in, that is none of the usual formats. The order on a Samsung TV does not look at sound.
- **Frame rate:** the screen switches to the film's rate at Play, and the film starts two seconds after it has (below). From
  Android 12 on that follows the device's own "Match content frame rate" setting: only "Always" switches. Settings › Picture
  and sound turns it off for Secretary alone, and says when it is Android's setting that holds it back (`matchRate` in
  `Device.kt`).
- **Seeking** does not reopen the source, as it must with AVPlay.
- **Sound routing through SmartThings** at the start of a film is a Samsung matter and does not run.
- **The picture mode button** shows only with SmartThings set up: it is the TV's mode, not the device's.
- **No CH+/CH- or colour keys** on these remotes. Search, Home, the theme (profile menu) and the picture mode are all on
  screen as well.

## Frame rate

A film of 23.976 frames a second judders on a screen at 59.94 Hz, so at Play the window asks for the display mode of the same
size whose rate is a multiple of the film's (`ScreenRate.kt`), and for the screen's own again on leaving.

- **Media3 (1.11.2) fills in `Format.frameRate` for MP4 alone.** For a Matroska file it stayed unset, and until December 2026
  the screen never changed for one. The file does say how long a frame lasts (`DefaultDuration`): `FilmReaders.kt` puts it in
  the format. A film that does not say its rate, as in a transport stream, plays at the screen's own.
- **The nearest multiple wins, not the highest rate.** 24.000 Hz is within a thousandth of 23.976 and drops or repeats a frame
  every 42 s; it is taken only where there is no 23.976 Hz. 25 frames a second get 50 Hz, 29.97 stay at 59.94.
- **A change turns a projector black**, and may drop the HDMI link for an instant, with the screen at its own rate for a second.
  The film waits until the mode has held for 2 s, 8 s at most. The page is told (`hold`), or it would take the source for a
  dead one after ten seconds. HDR made no black of its own there, so there was nothing to gain by joining the two.
- **Changes keep 15 s apart.** One made while the projector was still taking the last sent the receiver into dropping the link
  every 7 s, for 30 to 48 s, and once left the projector without a picture. So leaving a film in its first seconds gives the
  screen its rate back a little later, and a film started right after another waits for its turn.
- **The next episode, another source and the next one to try keep the rate** (`stop(true)` on the page's side), for 30 s at most.
- **For a minute after a change a dropped link does not pause the film.** Android announces it as it does pulled earphones.

`adb shell "dumpsys display | grep mActiveModeId"` says which mode is on, and `adb logcat -s Secretary` what was asked for.

## Screen and sleep

A film or a YouTube video that plays keeps the screen on, and so does one that is paused, for 30 minutes (`Awake.kt`). Only then
does the device start its own count: on a Shield with its usual settings the screensaver comes 5 minutes later and sleep 20,
which by HDMI also turns the projector and the receiver off. Until December 2026 the count began with the pause. A film
that is over, closed or behind another app lets go at once. `adb shell "dumpsys window | grep mHoldScreenWindow"` names the
window that keeps the screen on, or `null`. Look with the inspector detached: Chromium keeps the screen on by itself for as long
as one is attached.

## The connection's speed

`Speed.kt` counts the bytes of a source while the buffer fills, and within each request from a second after its first byte to
its last. It says the speed once 8 MB came (or 4 MB in a second or more), then each time there is twice as much to go by, and
writes it in the log (`adb logcat -s Secretary`). Once the buffer is full nothing is counted: the film is then read no faster
than it plays. ExoPlayer's own `BandwidthMeter` is of no use for this, as it divides by the whole time a connection was open. A
title page prepares its film ahead, so there is often a speed before Play. What is done with it is in `plugins.md`, "Too heavy
for the connection".

The time a server takes to answer is not the connection's: a film opens with several requests (its head, its index, the place to
start from). Counted from the first byte of the first one to the last byte of the last, as the first version did, a Shield that
takes 85 to 115 Mb/s was told 10 to 39, and a film of 22 GB gave way to one of 4.5 GB (January 2027). A request's first second
is left out as well: it came at 20 to 36 Mb/s there.

## The sound track

The page tells the languages wanted as it opens a source, so that ExoPlayer does not fill its buffer with the file's default
track, and picks which one once it knows them, before the film plays. Picked after the first picture, as it was, a film began
with 2 to 5 seconds of English on a Shield. The pick (`catalog-kit/src/player/tracks.ts`): the best one in the language of Settings › Playback,
Automatic being the TV's own. France's French goes before Quebec's (by the track's name, or `fr-CA`), then the most channels
and the best format; a described or commented track plays only when there is no other. A track picked by hand holds for the
title and its next episodes, until Secretary closes. When a file has none in the language, its own default plays.

## The sound decoder

`org.jellyfin.media3:media3-ffmpeg-decoder` is Media3's own FFmpeg extension, which Google publishes only as source, built
by the Jellyfin project: sound only, about 1.4 MB for each processor type. The Chromecast HD needs it: it has no Dolby
decoder, and a TV that says it takes stereo only leaves nothing to pass Dolby through to.

- Its version (1.9.0) is behind Media3's (1.11.2), and Media3 asks for the same one. It works, checked as below; after
  updating either, play a Dolby and a DTS file on a device again.
- It is GPL-3.0, this repository MIT. The released APK is therefore passed on under the GPL as a whole, with its licence and
  sources named beside it (`packages/android/LICENSE-APK.md`).

## Louder voices

The player's Sound, and Settings › Picture and sound, have two lines of their own on an Android box (`Voices.kt`, `VoiceMix.kt`), off at
first and kept for the device:

- **Louder voices**, On or Strong: the centre channel is raised by 3 or 4 dB and the others lowered by 3 or 6. In stereo there is no such
  channel, so what both sides share is raised around 1.5 kHz, where speech is, by as much.
- **Softer loud scenes:** everything is raised by 6 dB, and what is louder than the knee (-26 dB) let through at a third, so that a
  blast ends up some 10 dB lower. Room noise below -50 dB is raised less, and silence not at all. The volume follows the scene, not each sound.
- **Nothing is cut off.** The sound is worked on a millisecond at a time and leaves one later, so the volume is down before a peak comes.
- **Dolby and DTS are decoded here while either is on**, by FFmpeg, since nothing can be done to them on their way to a receiver. It then gets
  plain sound of as many channels: 5.1 or 7.1, without Atmos' or DTS:X's own positions. Off, they go out untouched again. For the player to choose
  anew, one of its limits that no track comes near changes by one (`Player.kt`, `sound`).
- **A change** is heard at once where the sound was decoded already, as with AAC or with stereo out. With Dolby or DTS the track starts again.

`node ../tv-kit/scripts/android.mjs test` runs the sound's own tests on a computer, without a device; CI does as well.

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
- **Watch Next** (`TvContract.WatchNextPrograms`) needs `READ_TV_LISTINGS`, and holds only what apps choose to share.
  Nuvio's apps share the profile they were last on, so they are left out: Secretary reads that from Nuvio itself.
- The page's process can be killed behind another app. It is started again when Secretary comes back, not at once, or it
  would take back the memory the other app just needed.
- CDP screenshots squeeze some icons and tiles; `adb exec-out screencap -p` shows what is really on the screen.
- **The film's surface stays hidden until Play** (`Player.kt`). ExoPlayer shows the first frame as soon as it is prepared, and
  a title page prepares its film ahead: an HDR one switched a Shield's whole output to HDR behind the page, 65 s before Play
  in one case, and back on leaving. The menus changed contrast each time. `adb logcat | grep "HDR: eotf"` shows the switch
  on a Shield.
- **"playing" is said with the first frame on the screen** (`Player.kt`), as the page takes the title's art away on that word.
  ExoPlayer plays a little before that, over a black surface: 0.24 to 0.48 s of a test film on an emulator. The word comes after
  3 s all the same, for sound alone. No art can cover the black of a change of rate (above): the projector has no signal then.
- **The player starts on the picture the title page shows** (`lastArt` in `catalog-kit/src/ui/art.tsx`), which may not be the
  catalog's. Loading that one instead left the start dark while it came, 2 s in a test, and then changed the picture.
- ExoPlayer's buffer is in the app's heap, so its size is taken from the heap's (`Player.kt`, `bufferBytes`).

## Checked

On an Android 14 TV emulator at 1080p (2026-12-24): home, search, typing, film page, a 1080p source chosen over a 4K one,
failed sources passed over, play, pause, seek, leaving during a film and coming back, resume point, opening other apps and
an update that keeps the app's data.

On a Chromecast HD (Android 14, WebView 159, 2026-12-24), on a TV that takes stereo sound only:

| What | Result |
| --- | --- |
| Cold start | 4.1 s the first time, 2.3 s after an update |
| Home, 22-key walk at 250 ms | median 17 ms, p95 33 ms, 8-10 frames over 50 ms |
| Search results, 15-key walk | median and p95 17 ms, none over 50 ms |
| Film page, 16-key walk | 19 frames over 50 ms the first time, 5 the second |
| 1080p with Dolby Digital 5.1, then Digital Plus, 15 s each | 24 frames a second, none late, FFmpeg decoding |
| DTS, DTS-HD, DTS:X and TrueHD test files | play |
| Memory | 235 MB or more free throughout, no crash |

A film also played with picture and sound on the TV, and with sound on Bluetooth earphones. Their button was only simulated
(`adb shell cmd media_session dispatch play-pause`).

As the home, on the same Chromecast: Home from an app, from Secretary, during a film and from the device's own home;
holding Home; leaving an app; a restart (the device's home and Secretary over it in the same second, about 11 s after
power-up); an update of the app; the screensaver; the shelf. Speed, rest and memory are in
`performance.md`, "Secretary as the home". Three crashes in a row, holding Home on a child's profile and `home off` were
tried on the emulator, whose own home is the older Android TV one.

The repair of the Home button, on an Nvidia Shield (Android 11, 2 GB, 2027-01-01). The fault was made there by holding the
service's process back until Android gave up on it, in a debuggable build of the same code:

| What | Result |
| --- | --- |
| Opening Secretary, from Android's settings too | bound again after 7 to 8 s, and the Home key opens Secretary |
| "The device is up" with both of the app's processes held back, nobody touching it | bound again 7 s after Android gave up, nothing opened over the settings |
| An update with the second name in use | Android leaves the service out; bound again after 7 to 11 s |
| Two restarts | the fault did not strike: bound at once, Secretary up by itself, the Home key opens it |

Google's voice service was struck by all five restarts of that day (`am_process_start_timeout`, then `mService=null` in
`dumpsys voiceinteraction`). Secretary bound it again in the two that it was left to do so, 101 and 106 s after the start,
nobody touching it. What happens when it is interrupted was only tried in a test on a computer (`VoiceRepairTest.kt`).

A first form of the repair, with broadcasts and
both names in the setting, had passed on an Android 14 TV emulator, its restarts and screensaver too, and failed on the Shield.
A Home switched on by hand was tried on that emulator only: Settings said that it was not running, and OK, then the switch in
Accessibility, brought it back.

On an Nvidia Shield (Android 11, 4K HDR10 projector behind a receiver, 2026-12-29), before and after the film's surface was
hidden until Play:

| What | Before | After |
| --- | --- | --- |
| Output on a 4K HDR film's page, its film prepared | goes to HDR after 6 to 9 s | stays SDR (2 films, 7 openings of 14 to 33 s) |
| Play to sound, film prepared | 0.11 and 0.14 s | 0.10 to 0.11 s, 3 times |
| Play to HDR | already on | 0.15 to 0.16 s |

Also there, after the change: pause, a skip, Home during a film, an episode without HDR, and another app over a prepared and
over a playing episode, with the picture and the place kept each time.

The frame rate on the same Shield (2026-12-29 and 30), its own rate being 59.94 Hz, with test files and one film:

| What | Result |
| --- | --- |
| Before: Matroska files of 23.976 and 25 | 59.94 Hz throughout |
| 23.976, 24, 25, 50 | 23.976, 24, 50, 50 Hz, and 59.94 again on leaving |
| 29.97, and a file that does not say its rate | 59.94 Hz, no wait |
| Play to the new mode, then to the film | 0.4 to 1.9 s, once 3.1 s, then 2 s |
| Play to the picture on the projector, by eye | 11 s for a rate change, none for HDR alone; under 10 s on leaving |
| A film right after another | no change, starts at once |
| A film 3 s after leaving one | starts after 14.5 s, one change |
| Leaving 6 s after a change | own rate back 15 s after it, one change, no HDCP error |
| A 4K HDR film with TrueHD, from the home card | 23.976 Hz, HDR and sound through, 59.94 Hz on leaving |

The mic button on the same Shield (2027-01-01), with a small app made for it, in French:

| What | Result |
| --- | --- |
| The button, with the setting changed | opens that app, not Google's assistant, 3 times of 3 |
| Press to an open microphone | 0.08 to 0.11 s, 0.76 s the first time |
| The first press, whose first words came before the microphone was open | nothing understood |
| "Je voudrais rechercher un film", "qu'as-tu à me proposer comme série" | understood whole, 0.1 s after the last word |
| OK instead of the button | the same |
| Google's assistant, the setting put back | hears and answers as before |

**After a restart this Shield drops services**, Google's voice service among them: its assistant then opens and hears nothing.
Secretary binds both its own and that one again ("When the device starts too slowly", above).

Secretary itself there the same night, with the real remote: the home twice in a row, the search, and a film that waited and
went on after Back. The setting was Secretary's on its screen and Google's again in the YouTube app. The first build had the
assistant listen unseen over a film: `html.avplay` (`player.css`) and `html.yt-behind` (`youtube.css`) hide all but the
player, so whatever opens over one has to be let through there. The workbench does not apply those two rules.

Not checked yet: the repair of the Home button after a restart that really struck it, and on a Chromecast; the mic button on
a child's profile, over a YouTube video, after Secretary was killed on the screen, and on a Chromecast; spoken replies on
Android; long sessions, subtitles, the next episode (keeping the rate was tried with test files only), a link that drops
during a film with sound, the frame rate on a Chromecast, Dolby Vision on a screen that has it, passthrough by ear, casting
from a phone with Secretary as the home.
