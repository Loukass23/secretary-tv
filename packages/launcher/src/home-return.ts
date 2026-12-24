// Home on a Samsung TV: no app may take the key, it always opens Smart Hub. What Secretary can do is come back by itself:
// while an app it opened is in front, it asks the TV which app is on the screen, and brings itself to the front once that
// is Smart Hub. A TV that does not say is watched for Smart Hub's view starting instead, and every TV for the app being
// left, by its own service on port 8001 (docs/launcher.md, "Coming back after an app"). The page has to keep running
// behind the app (tizen/config.xml.tpl). Those last two signals are free-my-tv's findings on 2024 TVs; the code is
// Secretary's own. The rules are apart from the TV, so they are unit tested.

/** What the rules ask of the TV. */
export interface ReturnTv {
  /** Whether the app shows: null when the service does not know it, undefined when it gave no answer. */
  shows(): Promise<boolean | null | undefined>;
  /** Whether Smart Hub is up; null while that cannot be told. */
  hubUp(): Promise<boolean | null>;
  /** The input the TV is on: another one than at the start means the viewer went there. */
  source(): string;
  hidden(): boolean;
  comeBack(): void;
  /** Runs `fn` again and again until the returned way to stop is called. */
  every(fn: () => void): () => void;
}

/** How often the TV is asked: often enough for Home to feel answered, seldom enough to cost a film nothing. */
const ROUND_MS = 1000;

/** Looks this many times for the app to come up or to answer, then leaves it. */
const PATIENCE = 50;

/** Watches the app just opened, and comes back once it was left; returns the way to stop. */
export function watchReturn(tv: ReturnTv): () => void {
  const from = tv.source();
  let [live, away, waits, asks, asking, looking] = [true, false, 0, 0, false, false];
  let seen = false;
  let known = true;
  let gone = 0;
  let hubWas: boolean | null = null;
  const stop = () => {
    live = false;
    end();
  };
  const left = () => {
    stop();
    // The remote's own source button: what the viewer wanted is on the screen.
    if (tv.source() === from) tv.comeBack();
  };
  const ask = (): void => {
    if (!live || asking || !known || (!seen && asks >= PATIENCE)) return;
    asks++;
    asking = true;
    void tv.shows().then((on) => {
      asking = false;
      if (!live) return;
      if (on === null) known = false;
      else if (on) [seen, gone] = [true, 0];
      else if (on === false && seen && tv.hidden()) {
        // Twice, so one stray answer in a film brings nothing over it; and at once, as some apps say it for a second only.
        if (++gone >= 2) left();
        else ask();
      }
    });
  };
  const end = tv.every(() => {
    if (!live) return;
    if (!tv.hidden()) {
      // Back here already, or the app never came up.
      if (away || ++waits > PATIENCE) stop();
      return;
    }
    away = true;
    if (!looking) {
      looking = true;
      void tv.hubUp().then((up) => {
        looking = false;
        if (!live || up === null) return;
        // Its coming counts: one that was up already as the app opened says nothing.
        if (up && hubWas === false && tv.hidden()) return left();
        hubWas = up;
      });
    }
    ask();
  });
  return stop;
}

/** The service knows these apps by their Smart Hub number, not by the id that opens them. */
const HUB_NUMBER: Record<string, string> = {
  "org.tizen.netflix-app": "3201907018807",
  "org.tizen.primevideo": "3201910019365",
  "MCmYXNxgcu.DisneyPlus": "3201901017640",
  "9Ur5IzDKqV.TizenYouTube": "111299001912",
  "rJeHak5zRg.Spotify": "3201606009684",
  "5b8c3eb16b.BeamCTVDev": "3202301029760",
  "OGLLvqej7u.CrunchyrollWebApp": "3202302030097",
};
/** Smart Hub, as the app on the screen, and the view it starts at a press of Home on some TVs. */
const HUB = "com.samsung.tv.csfs";
const HUB_VIEW = "com.samsung.tv.homeupdateview";

type Tizen = {
  application?: {
    getCurrentApplication(): { appInfo: { id: string } };
    getAppsContext(ok: (l: { appId: string }[]) => void, err: () => void): void;
    launchAppControl(c: unknown, id: string, ok: (() => void) | null, err: () => void): void;
    launch(id: string): void;
  };
  ApplicationControl?: new (op: string, uri: null, mime: null, cat: null, data: unknown[]) => unknown;
  tvwindow?: { getSource?(): { type: string; number: number } };
};
const tizen = () => (globalThis as { tizen?: Tizen }).tizen;

/** The id of the app on the screen, or null on a TV that does not say. Not a documented call; it needs no privilege. */
function front(): string | null {
  try {
    const id = (globalThis as { webapis?: { appcommon?: { getForegroundAppId?(): unknown } } }).webapis?.appcommon?.getForegroundAppId?.();
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

/** One question to the TV's own service: whether that app shows. */
// XMLHttpRequest, not fetch: in a hidden page its answer comes at once, and a second reading has to (watchReturn).
const showing = (id: string): Promise<boolean | null | undefined> =>
  new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("GET", `http://127.0.0.1:8001/api/v2/applications/${encodeURIComponent(HUB_NUMBER[id] ?? id)}`);
    x.timeout = 1500;
    x.onload = () => {
      try {
        const { visible } = JSON.parse(x.responseText) as { visible?: unknown };
        resolve(x.status === 200 && typeof visible === "boolean" ? visible : null);
      } catch {
        resolve(null);
      }
    };
    x.onerror = x.ontimeout = () => resolve(undefined);
    x.send();
  });

/** Smart Hub's view among what runs: for a TV that does not say what is on the screen. */
const viewUp = (): Promise<boolean | null> =>
  new Promise((resolve) => {
    try {
      tizen()!.application!.getAppsContext((l) => resolve(l.some((c) => c.appId === HUB_VIEW)), () => resolve(null));
    } catch {
      resolve(null);
    }
  });

const tvFor = (id: string): ReturnTv => ({
  shows: () => showing(id),
  async hubUp() {
    const now = front();
    if (now === null) return viewUp();
    // The app is still on its way: neither.
    if (now === tizen()?.application?.getCurrentApplication().appInfo.id) return null;
    if (now !== HUB) return false;
    // Read again after a question to the TV, some 50 ms: passing by is not coming up.
    await showing(id);
    return front() === HUB;
  },
  source() {
    try {
      const s = tizen()?.tvwindow?.getSource?.();
      return s ? `${s.type}:${s.number}` : "";
    } catch {
      return "";
    }
  },
  hidden: () => document.visibilityState === "hidden",
  comeBack() {
    const t = tizen();
    try {
      const self = t!.application!.getCurrentApplication().appInfo.id;
      // An app control, which the manifest answers without loading the page again (reload="disable"). `null`, as the TV
      // refuses `undefined` for a callback.
      const ctl = new t!.ApplicationControl!("http://tizen.org/appcontrol/operation/default", null, null, null, []);
      t!.application!.launchAppControl(ctl, self, null, () => t!.application!.launch(self));
    } catch (err) {
      console.warn("[home] could not come back", err);
    }
  },
  // A worker keeps the time: behind another app the TV runs the page's own timers 2 to 6 s late, a worker's on time.
  every(fn) {
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ROUND_MS})`], { type: "text/javascript" }));
      const w = new Worker(url);
      w.onmessage = fn;
      return () => {
        w.terminate();
        URL.revokeObjectURL(url);
      };
    } catch {
      const t = setInterval(fn, ROUND_MS);
      return () => clearInterval(t);
    }
  },
});

let stop: (() => void) | null = null;
/** An app was opened from here, on a Samsung TV: come back when it is left. `null` only ends the last watch. */
export function returnFrom(id: string | null): void {
  stop?.();
  stop = id ? watchReturn(tvFor(id)) : null;
}
