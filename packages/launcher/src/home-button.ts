// Secretary as the device's home, on Android (docs/android.md, "Home button"): the shell's service opens it on the Home
// key, and this is the page's side of it. On a Samsung TV nothing here answers.
import { androidInfo, isAndroid, onAndroid, postAndroid } from "@secretary/tv-kit";

let home = false;
const read = () => {
  home = androidInfo()?.home === true;
};
if (isAndroid()) {
  read();
  // Switched on or off in the device's settings, which cover Secretary meanwhile.
  document.addEventListener("visibilitychange", () => document.visibilityState !== "hidden" && read());
}

/** Whether the Home button opens Secretary: then there is nothing to leave it for. */
export const isHome = (): boolean => home;

/** Home was pressed, here or in another app. */
export const onHomeButton = (fn: () => void): (() => void) => onAndroid("home", fn);

/** On a child's profile holding Home does not open the device's own home (HomeService.kt). */
export const tellKids = (on: boolean): void => postAndroid("kids", { on });
