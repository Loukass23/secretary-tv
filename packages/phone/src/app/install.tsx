// Putting the app on the phone's home screen (docs/phone.md, "Installing"): one tap where the browser offers it (Chrome and
// its kin), the steps in words on an iPhone, which has no such offer. And the word that a newer version is there.
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { readJson, writeJson } from "@secretary/tv-kit/src/storage.ts";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { saveNow } from "./data.ts";
import { Icon } from "./icons.tsx";
import { createStore, useStore } from "./store.ts";
import { Button, Sheet } from "./ui.tsx";

declare const __BUILT__: boolean;

/** Chrome's own offer, kept until it is taken. */
const offer = createStore<{ prompt(): Promise<void> } | null>(null);
const done = createStore(false);
export const installed = (): boolean => done.get() || matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
/** An iPad says it is a Mac, and has a screen to touch. */
export const isApple = (ua = navigator.userAgent, touch = navigator.maxTouchPoints): boolean => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);

export function watchInstall(): void {
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    offer.set(e as unknown as { prompt(): Promise<void> });
  });
  addEventListener("appinstalled", () => (offer.set(null), done.set(true)));
}

const AWAY = "phone.installAway";
/** Put away, it does not come back by itself: Me still has it. */
const away = createStore(false);

export function Steps() {
  const step = (n: string, more?: ComponentChildren) => <li><span>{n}{more}</span></li>;
  return (
    <ol class="steps">
      {step(tr("Tap Share in Safari. Newer iPhones have it behind the three dots."), <i class="key-pic"><Icon name="share" size={20} /></i>)}
      {step(tr("Scroll down and tap “Add to Home Screen”."), <i class="key-pic"><Icon name="addBox" size={20} /></i>)}
      {step(tr("Tap “Add”, then open Secretary from its new icon."))}
    </ol>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title={tr("Install Secretary")} sub={tr("It opens on its own, without the browser around it")} onClose={onClose}>
      <div class="stack">
        <Steps />
        <p class="quiet">{tr("The installed app does not know what Safari knows: sign in there once more, and type the TV's letters to connect it.")}</p>
      </div>
    </Sheet>
  );
}

const take = () => void offer.get()?.prompt().finally(() => offer.set(null));

/** On Home, until the app is installed or this is put away. */
export function InstallCard() {
  const o = useStore(offer);
  useStore(done);
  const gone = useStore(away) || readJson<boolean>(AWAY) === true;
  const [how, setHow] = useState(false);
  if (gone || installed() || !(o || isApple())) return null;
  return (
    <aside class="install">
      <img src="/icon-192.png" alt="" width="52" height="52" />
      <span>
        <b>{tr("Keep Secretary on this phone")}</b>
        <small>{tr("Its own icon, the whole screen, and shortcuts")}</small>
      </span>
      <Button icon="close" quiet label={tr("Not now")} onClick={() => (writeJson(AWAY, true), away.set(true))} />
      <Button primary onClick={() => (o ? take() : setHow(true))}>{o ? tr("Install") : tr("Show me how")}</Button>
      {how && <Help onClose={() => setHow(false)} />}
    </aside>
  );
}

/** On Me, for as long as it is not installed. */
export function InstallLine() {
  const o = useStore(offer);
  useStore(done);
  const [how, setHow] = useState(false);
  if (installed() || !(o || isApple())) return null;
  return (
    <>
      <h2>{tr("On the home screen")}</h2>
      <Button icon="plus" onClick={() => (o ? take() : setHow(true))}>{tr("Install Secretary")}</Button>
      {how && <Help onClose={() => setHow(false)} />}
    </>
  );
}

/** An iPhone's installed app starts signed out, whatever Safari was: so it is installed first. */
export const installFirst = (): boolean => isApple() && !installed();
export function InstallFirst({ onGoOn }: { onGoOn: () => void }) {
  return (
    <div class="gate">
      <img class="crest" src="/icon-192.png" alt="" width="112" height="112" />
      <h1>Secretary</h1>
      <p>{tr("Install it first, then sign in there: an installed app does not share Safari's sign-in.")}</p>
      <Steps />
      <Button quiet onClick={onGoOn}>{tr("Go on in the browser")}</Button>
    </div>
  );
}

// --- A newer version --------------------------------------------------------------------------------------------------

const newer = createStore(false);
const EVERY_MS = 30 * 60_000;
export const scriptIn = (html: string): string | undefined => /\/assets\/index-[\w-]+\.js/.exec(html)?.[0];

/** The app is as new as its last start. One that stays open looks now and then whether the page names another script. */
export function watchVersion(): void {
  if (!__BUILT__) return;
  const mine = scriptIn(document.documentElement.outerHTML);
  let last = Date.now();
  const look = async () => {
    if (document.visibilityState === "hidden" || newer.get() || Date.now() - last < EVERY_MS / 6) return;
    last = Date.now();
    const now = await fetch("/", { cache: "no-store" }).then((r) => (r.ok ? r.text() : ""), () => "");
    const theirs = scriptIn(now);
    if (mine && theirs && theirs !== mine) newer.set(true);
  };
  document.addEventListener("visibilitychange", () => void look());
  setInterval(() => void look(), EVERY_MS);
}

export function NewVersion() {
  if (!useStore(newer)) return null;
  return (
    <div class="mini is-note" role="status">
      <b class="line-text">{tr("A new version is ready")}</b>
      <Button primary onClick={() => (saveNow(), setTimeout(() => location.reload(), 400))}>{tr("Restart")}</Button>
    </div>
  );
}
