# Releases and updates

A release is made with a button on GitHub, and every TV that has Secretary finds it by itself and installs it from
Settings › Updates.

## Making a release

GitHub › Actions › **Release** › Run workflow, on `main`:

| Field | What to pick |
| --- | --- |
| How much changes | `patch` for fixes, `minor` for new things, `major` for a new era: 1.4.2 becomes 1.4.3, 1.5.0 or 2.0.0 |
| What is new | Up to eight short lines with `\|` between them, shown on the TV. Left empty, the titles of the pull requests merged since the last release are used |
| Only build and sign | A dry run: everything but publishing. The files are kept with the run for you to look at |

The workflow (`.github/workflows/release.yml`) runs all of CI, takes the version after the newest `v*` tag, builds both
apps without keys, signs the APK, checks its signature and that no key is inside, and publishes:

| File | For |
| --- | --- |
| `latest.json` | What TVs read: version, build number, what is new, and each file's address, size and SHA-256 |
| `secretary-<version>-android.apk` | Android TV, installs and updates |
| `secretary-<version>-samsung.json` | Samsung TVs: the app's page in one file |
| `LICENSE`, `LICENSE-APK.md`, `GPL-3.0.txt` | The code is MIT; the APK holds a GPL-3.0 sound decoder, so it is passed on under the GPL |

Nothing in the repository changes for a release. The **build number** is minutes since 1970: it only grows, Android
refuses a lower one over a higher one, and a TV is offered a release only when its number is higher than its own. So a TV
you deployed to from your computer today is not offered yesterday's release.

### The signing key

Android installs an update only when it is signed with the key of the app that is there. Releases have to use the same
key as your own deploys (`~/.android/secretary.jks`, made by `android.mjs key`), or every TV would refuse them.

Once, on GitHub › Settings › Environments: make an environment named **`release`**, limit its deployment branches to
`main`, and give it two secrets:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | the key file as text. In PowerShell this puts it on the clipboard: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\.android\secretary.jks")) \| Set-Clipboard` |
| `ANDROID_KEYSTORE_PASSWORD` | its password, and nothing else. In the repository's folder this puts it on the clipboard: `(Select-String -Path .env.android -Pattern '^SECRETARY_ANDROID_KEYSTORE_PASSWORD=(\S+)').Matches[0].Groups[1].Value \| Set-Clipboard` |

- The workflow tries both before it builds, and says which one is wrong. Put that one in
  again and run the workflow again.
- **Keep your own copy of both.** GitHub never shows a secret again, and a lost key means uninstalling Secretary on every
  Android TV, with its sign-ins.
- `packages/android/signing-certificate.sha256` holds the certificate's fingerprint, which is public. The workflow stops
  when the APK is signed with another. Somebody else's fork needs their own key, and their own fingerprint there.
- Only the job that builds sees the key, and it cannot write to the repository. The job that publishes does not see it.

### A bad release

Make a better one: TVs only go forward. To stop it from being offered meanwhile, delete it on GitHub, or mark the one
before as the latest.

- **Samsung** goes back by itself when a new page does not start, and Settings › Updates has "Go back to the version before".
- **Android** cannot install an older version over a newer one. A deploy from your computer always has a higher number.

## Keys

A build from your computer carries the keys and addresses of your `.env` files (the list is `packages/launcher/setup.ts`),
so it is for your own TVs only. **A released build carries none**, whatever the computer that builds it has.

Your TVs keep theirs all the same: a build of your own writes them to the TV's storage when it starts (`sectv.setup`), and
a released one reads them there (`tv-kit/tizen/setup.js`, a small script at the top of the page).

- **A TV needs one deploy from your computer with this in it** before its first update from a release. Without it, the
  update works but the keys are gone until the next deploy.
- A changed or new key also needs a deploy from your computer; so does taking one away.
- Keys typed on the TV and sign-ins were always kept there, and are not touched.

`node packages/tv-kit/scripts/check-release.mjs <folder or .apk>...` looks through what was built for every value of this
computer's `.env` files, and for a page built with keys. CI and the workflow run it too.

## On the TV

Once a day, when nothing plays and no child is watching, Secretary asks for `latest.json`
(`launcher/src/updates.ts`). A newer release shows as the first line of **Settings › Updates**, with what is new beside
it; OK installs it. "Check for updates" asks at once. Children's profiles have no Settings.

### Android

`Updates.kt` downloads the APK, only from this repository's releases, compares its SHA-256 and hands it to Android's own
installer. Sign-ins, settings and lists stay.

- **The first time**, Android asks to allow installs from Secretary. Its page opens by itself; switch it on and come back.
- Android may ask to confirm an update; from Android 12 on it usually does not once Secretary installed the last one.
- Secretary closes while it is replaced. Where the Home button opens Secretary it comes back by itself; elsewhere, open it
  from its tile.

### Samsung

Samsung lets no app install a package: `tizen.package.install` needs a privilege only Samsung's own apps get. But all of
Secretary is a web page, so an update there is a new page:

1. OK downloads it, compares its SHA-256, and keeps it in the app's storage (`sectv.page`, about 0.9 MB).
2. "OK to restart" starts it. From then on, a script in the package's page (`tv-kit/tizen/page.js`) picks the newer of the
   two at every start.
3. A page that has an error and no first screen within 5 seconds, none at all within 30, or two starts cut short, gives way
   to the packaged one. Settings › Updates then says so.

Tried on a TU50CU7025 (Tizen 8): it starts as fast as the packaged page, and a broken one is gone in 7 seconds
(`docs/performance.md`, "Starting an update's page on Samsung").

What the package itself decides cannot change this way: the permissions in `tizen/config.xml.tpl`, the splash and the
scripts in `index.html`. When one of those changes in a way a new page relies on, raise `tizen.shell` in
`packages/launcher/package.json`. TVs with an older package then say that the version has to be installed from the
computer, once. A test fails when `config.xml.tpl` changes and the number does not.

## Trying an update out

`SECRETARY_UPDATES_URL` makes a build of your own look elsewhere than GitHub, for example at a folder served from your
computer. A released build ignores it.

```bash
export SECRETARY_UPDATES_URL=http://192.0.2.10:8123                    # serves /latest/download and /download/v9.9.9
cd packages/launcher && node ../tv-kit/scripts/android.mjs deploy --on chromecast

export SECRETARY_VERSION=9.9.9 SECRETARY_BUILD=$(( $(date +%s) / 60 ))   # the release to find
export SECRETARY_RELEASE_BASE=$SECRETARY_UPDATES_URL/download/v9.9.9
node ../tv-kit/scripts/android.mjs build package --release
node ../tv-kit/scripts/tizen.mjs page
cd ../.. && node packages/tv-kit/scripts/release.mjs collect <folder>
```
