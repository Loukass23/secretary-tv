import { render } from "preact";
import { App } from "./app.tsx";
import { refresh } from "./data.ts";
import { applyLanguage } from "./language.ts";
import { startNav } from "./nav.ts";
import { startRemote } from "./remote.ts";
import { install } from "./screens/me.tsx";
import { readImages } from "./screens/profiles.tsx";
import { owner } from "./session.ts";
import "./style.css";

declare const __BUILT__: boolean;

applyLanguage();
startNav(Boolean(owner));
render(<App />, document.getElementById("app")!);
readImages();
if (owner) {
  startRemote();
  void refresh();
  // Back in the hand: what was watched meanwhile shows. Not at every glance.
  let last = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" || Date.now() - last < 60_000) return;
    last = Date.now();
    void refresh();
  });
}
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  install.set(e as unknown as { prompt(): Promise<void> });
});
if (__BUILT__ && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
