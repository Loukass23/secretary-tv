import { render } from "preact";
import { watchAlerts } from "./alerts-store.ts";
import { App } from "./app.tsx";
import { joinIn, refresh, saveNow } from "./data.ts";
import { watchInstall, watchVersion } from "./install.tsx";
import { applyLanguage } from "./language.ts";
import { entry, readLists } from "./lists-store.ts";
import { go, place, startNav } from "./nav.ts";
import { startRemote } from "./remote.ts";
import { readImages } from "./screens/profiles.tsx";
import { owner } from "./session.ts";
import "./style.css";

declare const __BUILT__: boolean;

joinIn(readLists, entry);
applyLanguage();
startNav(Boolean(owner));
render(<App />, document.getElementById("app")!);
readImages();
if (owner) {
  startRemote();
  watchAlerts();
  // A notification was tapped while the app is open (public/sw.js).
  navigator.serviceWorker?.addEventListener("message", (e) => typeof e.data?.to === "string" && e.data.to.startsWith("#/") && go(e.data.to));
  void refresh();
  // What was changed on a page goes out when the page is left, or the app.
  place.subscribe(saveNow);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveNow());
  // Back in the hand: what was watched meanwhile shows. Not at every glance.
  let last = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" || Date.now() - last < 60_000) return;
    last = Date.now();
    void refresh();
  });
}
watchInstall();
watchVersion();
if (__BUILT__ && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
