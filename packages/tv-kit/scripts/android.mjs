#!/usr/bin/env node
// Android TV pipeline, the counterpart of tizen.mjs. Run from packages/launcher:
//   node ../tv-kit/scripts/android.mjs <key|build|package|test|install|launch|debug|deploy...|home on|home off|mic on|mic off> [--on <device>]
// Setup is in docs/android.md. The APK carries the owner's API keys, as the .wgt does: never share it. With --release it
// carries none (docs/releases.md); with --debug-key it is signed with a throwaway key, to see that it builds (CI).
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stamp } from "./version.mjs";

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = process.cwd();
const REPO = resolve(APP, "../..");
const SHELL = join(REPO, "packages/android");
const DIST = join(APP, "dist-android");
const ASSETS = join(SHELL, "app/src/main/assets");
const APK = join(SHELL, "app/build/outputs/apk/release/app-release.apk");
const ENV_FILE = join(REPO, ".env.android");
const PACKAGE = "tv.secretary.app";
const WIN = process.platform === "win32";
const appPkg = JSON.parse(readFileSync(join(APP, "package.json"), "utf8"));
if (appPkg.name !== "@secretary/launcher") throw new Error("run this from packages/launcher");

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name) && argv.splice(argv.indexOf(name), 1).length > 0;
/** For everyone: no keys, and .env.android read for the signing key alone. */
const release = flag("--release");
if (release) process.env.SECRETARY_RELEASE = "1";
const debugKey = flag("--debug-key");
const { version, build: number } = stamp(REPO);

// .env.android first (devices and signing), then the files a Tizen build reads, so both apps carry the same settings.
for (const name of release ? [".env.android"] : [".env.android", ".env.tizen", ".env"]) {
  const path = join(REPO, name);
  if (!existsSync(path)) continue;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

function run(cmd, args, options = {}) {
  console.log(`\n> ${[cmd, ...args].join(" ")}`);
  const res = spawnSync(cmd, args, { stdio: "inherit", cwd: APP, ...options });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} failed with exit code ${res.status}`);
}

function sdk() {
  const found = [process.env.ANDROID_HOME, WIN && join(process.env.LOCALAPPDATA ?? "", "Android/Sdk"), join(homedir(), "Library/Android/sdk"), join(homedir(), "Android/Sdk")]
    .find((p) => p && existsSync(join(p, "platform-tools")));
  if (!found) throw new Error("no Android SDK found; install Android Studio or set ANDROID_HOME");
  return found;
}

/** The JDK of JAVA_HOME, else the one inside Android Studio (its folder may carry a number). */
function jdk() {
  const java = WIN ? "bin/java.exe" : "bin/java";
  const studios = WIN && existsSync("C:/Program Files/Android") ? readdirSync("C:/Program Files/Android").map((d) => join("C:/Program Files/Android", d, "jbr")) : [];
  const found = [process.env.JAVA_HOME, ...studios, "/Applications/Android Studio.app/Contents/jbr/Contents/Home"].find((p) => p && existsSync(join(p, java)));
  if (!found) throw new Error("no JDK found; install Android Studio or set JAVA_HOME");
  return found;
}

const adbPath = () => join(sdk(), "platform-tools", WIN ? "adb.exe" : "adb");
const adb = (...args) => execFileSync(adbPath(), args, { encoding: "utf8" });

const at = argv.indexOf("--on");
const wanted = at >= 0 ? argv.splice(at, 2)[1] : undefined;
/** `home on`, `mic off`: the word after it. */
const after = (name) => (argv.includes(name) ? argv.splice(argv.indexOf(name) + 1, 1)[0] : undefined);
const how = { home: after("home"), mic: after("mic") };
/** Functions keep their names, for `cdp.mjs profile`; larger and a little slower, so not for `walk` or for use. */
const readable = flag("--readable");

/** `SECRETARY_ANDROID_DEVICES=shield=192.0.2.10:5555,chromecast=192.0.2.11:5555`; `--on shield` picks one. */
function serial() {
  const known = new Map(
    (process.env.SECRETARY_ANDROID_DEVICES ?? "").split(",").flatMap((d) => {
      const [name, address] = d.split("=").map((s) => s.trim());
      return address ? [[name, address]] : [];
    }),
  );
  const target = wanted ? (known.get(wanted) ?? wanted) : known.size === 1 ? [...known.values()][0] : undefined;
  if (target) {
    if (target.includes(":")) console.log(adb("connect", target).trim());
    return target;
  }
  const online = adb("devices").split(/\r?\n/).slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c[1] === "device").map((c) => c[0]);
  if (online.length === 1 && known.size === 0) return online[0];
  throw new Error(`name a device with --on: ${[...known.keys(), ...online].join(", ") || "none is connected (docs/android.md)"}`);
}

/** A signing key for good: an update signed with another one is refused, and reinstalling wipes the sign-ins. */
function key() {
  if (process.env.SECRETARY_ANDROID_KEYSTORE) return console.log(`a key is set already: ${process.env.SECRETARY_ANDROID_KEYSTORE}`);
  const file = join(homedir(), ".android", "secretary.jks");
  if (existsSync(file)) throw new Error(`${file} exists, but .env.android does not name it`);
  mkdirSync(dirname(file), { recursive: true });
  const password = randomBytes(18).toString("hex");
  execFileSync(
    join(jdk(), WIN ? "bin/keytool.exe" : "bin/keytool"),
    ["-genkeypair", "-keystore", file, "-storetype", "PKCS12", "-alias", "secretary", "-keyalg", "RSA", "-keysize", "4096", "-validity", "20000", "-dname", "CN=Secretary", "-storepass:env", "KEY_PASSWORD"],
    { env: { ...process.env, KEY_PASSWORD: password }, stdio: ["ignore", "ignore", "inherit"] },
  );
  const before = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
  appendFileSync(ENV_FILE, `${before && !before.endsWith("\n") ? "\n" : ""}SECRETARY_ANDROID_KEYSTORE=${file.replaceAll("\\", "/")}\nSECRETARY_ANDROID_KEYSTORE_PASSWORD=${password}\n`);
  console.log(`made ${file}; its password is in .env.android. Back both up.`);
}

function build() {
  // Voice is not in the Android version, so its key does not travel in the package.
  const env = { ...process.env, SECRETARY_TV_TARGET: "android", NEST_GROQ_API_KEY: "" };
  run("pnpm", ["exec", "vite", "build", ...(readable ? ["--minify", "false"] : [])], { env, shell: WIN });
  if (!readable) run(process.execPath, [join(KIT, "scripts/check-budget.mjs"), "dist-android"]);
}

function pack() {
  if (!existsSync(join(DIST, "index.html"))) throw new Error("dist-android has no build; run build first");
  if (!process.env.SECRETARY_ANDROID_KEYSTORE && !debugKey) throw new Error("no signing key; run `android.mjs key` once");
  rmSync(ASSETS, { recursive: true, force: true });
  cpSync(DIST, ASSETS, { recursive: true });
  const env = {
    ...process.env,
    ANDROID_HOME: sdk(),
    JAVA_HOME: jdk(),
    SECRETARY_ANDROID_VERSION: version,
    // Android only installs a higher number over a lower one (version.mjs).
    SECRETARY_ANDROID_VERSION_CODE: String(number),
  };
  if (debugKey) env.SECRETARY_ANDROID_KEYSTORE = "";
  const [cmd, args] = WIN ? ["cmd.exe", ["/c", join(SHELL, "gradlew.bat")]] : ["./gradlew", []];
  run(cmd, [...args, ":app:assembleRelease", "--console=plain", "-q"], { cwd: SHELL, env });
  console.log(`\npackaged ${APK}`);
}

/** The shell's own tests, which need no device (packages/android/app/src/test). */
function test() {
  const [cmd, args] = WIN ? ["cmd.exe", ["/c", join(SHELL, "gradlew.bat")]] : ["./gradlew", []];
  run(cmd, [...args, ":app:testDebugUnitTest", "--console=plain", "-q"], { cwd: SHELL, env: { ...process.env, ANDROID_HOME: sdk(), JAVA_HOME: jdk() } });
  console.log("\nthe shell's tests pass");
}

const install = () => run(adbPath(), ["-s", serial(), "install", "-r", APK]);
const launch = () => run(adbPath(), ["-s", serial(), "shell", "am", "start", "-n", `${PACKAGE}/.MainActivity`]);

const LONG = `${PACKAGE}/${PACKAGE}.HomeService`;
/** The same service under a second name: one of the two is on at a time (HomeState.kt, swap). */
const AGAIN = `${LONG}Again`;
/** Android writes them shortened or not. */
const ours = (s) => [LONG, AGAIN].includes(s.replace("/.", `/${PACKAGE}.`));
const get = (target, table, name) => {
  const v = adb("-s", target, "shell", `settings get ${table} ${name}`).trim();
  return v === "null" ? "" : v;
};
/** The device's shell reads the value: only what a component list is made of goes there. */
const put = (target, table, name, value) => {
  if (!/^[\w./:$]*$/.test(value)) throw new Error(`${name} holds something unexpected; nothing changed`);
  adb("-s", target, "shell", value ? `settings put ${table} ${name} '${value}'` : `settings delete ${table} ${name}`);
};

/** To change protected settings, which only a computer can give: for the mic button, and to put Home back after a bad start
 *  (and a Shield's assistant, VoiceRepair.kt). */
const PROTECTED = "android.permission.WRITE_SECURE_SETTINGS";
const holds = (target, ...permissions) => {
  const held = adb("-s", target, "shell", `dumpsys package ${PACKAGE}`);
  return permissions.every((p) => held.includes(`${p}: granted=true`));
};
/** "0" while only Home needs that permission: the mic button then stays the device's (MicButton.kt). */
const MIC_BUTTON = "secretary_mic_button";

/** Where the device keeps the screensaver it had, while Secretary's is on. */
const SAVER_BEFORE = "secretary_screensaver_before";
const SAVER = `${PACKAGE}/${PACKAGE}.Screensaver`;

const homeOn = (target) => get(target, "secure", "enabled_accessibility_services").split(":").some(ours);

/**
 * `home on`: the Home button opens Secretary (HomeService.kt), by adding its service, under both its names, to the
 * accessibility services that are on; its screensaver is the device's; it may read what other apps left halfway
 * (WatchNext.kt); and it may switch that service on again itself (HomeState.kt, swap). `home off` takes the service out, puts
 * the screensaver back and takes the permissions away. Every other service, and every app of the device, stays as it is.
 */
function home(how) {
  if (how !== "on" && how !== "off") throw new Error("home on, or home off");
  const target = serial();
  if (how === "on" && !adb("-s", target, "shell", `pm list packages ${PACKAGE}`).includes(PACKAGE)) throw new Error("Secretary is not installed there; run deploy first");
  const others = get(target, "secure", "enabled_accessibility_services").split(":").filter((s) => s && !ours(s));
  const next = how === "on" ? [...others, LONG, AGAIN] : others;
  put(target, "secure", "enabled_accessibility_services", next.join(":"));
  put(target, "secure", "accessibility_enabled", next.length ? "1" : "0");
  const saver = get(target, "secure", "screensaver_components");
  if (how === "on") {
    if (saver !== SAVER) {
      put(target, "global", SAVER_BEFORE, saver);
      put(target, "secure", "screensaver_components", SAVER);
    }
    adb("-s", target, "shell", `pm grant ${PACKAGE} android.permission.READ_TV_LISTINGS`);
    if (!holds(target, PROTECTED)) {
      put(target, "global", MIC_BUTTON, "0");
      adb("-s", target, "shell", `pm grant ${PACKAGE} ${PROTECTED}`);
    }
  } else {
    // Only when it is still Secretary's: one picked since then stays.
    if (saver === SAVER) put(target, "secure", "screensaver_components", get(target, "global", SAVER_BEFORE));
    put(target, "global", SAVER_BEFORE, "");
    adb("-s", target, "shell", `pm revoke ${PACKAGE} android.permission.READ_TV_LISTINGS`);
    // The mic button may still need it.
    if (get(target, "global", MIC_BUTTON) === "0") {
      adb("-s", target, "shell", `pm revoke ${PACKAGE} ${PROTECTED}`);
      put(target, "global", MIC_BUTTON, "");
    }
  }
  const on = homeOn(target);
  if (on !== (how === "on")) throw new Error("the device did not keep the change");
  console.log(on ? "Home opens Secretary. Hold it for the device's own home." : "Home is the device's own again.");
}

const MIC = `${PACKAGE}/.MicActivity`;
const MAY_MIC = ["android.permission.RECORD_AUDIO", PROTECTED];

/**
 * `mic on`: the remote's microphone button talks to Secretary while it is on the screen (MicButton.kt), and to the device's
 * own assistant at any other time. It gives Secretary two permissions: the microphone, and the one to change protected
 * settings, which only a computer can give and Secretary uses for that button and for Home. `mic off` takes both away, the
 * second only when Home does not need it, and gives the button back.
 */
function mic(how) {
  if (how !== "on" && how !== "off") throw new Error("mic on, or mic off");
  const target = serial();
  if (!adb("-s", target, "shell", `pm list packages ${PACKAGE}`).includes(PACKAGE)) throw new Error("Secretary is not installed there; run deploy first");
  if (how === "on") {
    for (const p of MAY_MIC) adb("-s", target, "shell", `pm grant ${PACKAGE} ${p}`);
    put(target, "global", MIC_BUTTON, "");
  } else {
    const keep = homeOn(target);
    put(target, "global", MIC_BUTTON, keep ? "0" : "");
    // The settings first: taking the microphone away closes Secretary.
    for (const p of [...MAY_MIC].reverse()) {
      if (p !== PROTECTED || !keep) adb("-s", target, "shell", `pm revoke ${PACKAGE} ${p}`);
      const now = get(target, "secure", "assistant");
      if (now === MIC || now === `${PACKAGE}/${PACKAGE}.MicActivity`) put(target, "secure", "assistant", get(target, "secure", "voice_interaction_service"));
    }
  }
  const on = holds(target, ...MAY_MIC) && get(target, "global", MIC_BUTTON) !== "0";
  if (on !== (how === "on")) throw new Error("the device did not keep the change");
  console.log(on ? "The microphone button is Secretary's while it is on the screen, from the next time it is opened." : "The microphone button is the device's own again.");
}

function debug() {
  const target = serial();
  const pid = adb("-s", target, "shell", `pidof ${PACKAGE} || true`).trim();
  if (!pid) throw new Error("Secretary is not running; run launch first");
  const port = adb("-s", target, "forward", "tcp:0", `localabstract:webview_devtools_remote_${pid}`).trim();
  console.log(`\nport: ${port}\nCDP: http://127.0.0.1:${port}/json/list`);
}

const commands = {
  key,
  build,
  package: pack,
  test,
  install,
  launch,
  debug,
  home: () => home(how.home),
  mic: () => mic(how.mic),
  deploy() {
    build();
    pack();
    install();
    launch();
  },
};

if (!argv.length || argv.some((c) => !Object.hasOwn(commands, c))) {
  console.error(`usage: node android.mjs <${Object.keys(commands).join("|")}>... [--on <device>] [--readable] [--release] [--debug-key]`);
  process.exit(1);
}
try {
  for (const command of argv) commands[command]();
} catch (err) {
  console.error(`\nandroid: ${err.message}`);
  process.exit(1);
}
