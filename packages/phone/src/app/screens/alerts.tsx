// Notifications of new episodes: what they are before they are turned on, then the hour and the shows.
import { episodeLabel } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { currentLang, localeTag, tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useMemo, useState } from "preact/hooks";
import { comingOne, type Episode, newOnes, noteOf } from "../../relay/airing.ts";
import { onTv } from "../actions.tsx";
import { alerts, type Dated, learnNames, setAlerts, shows, tryOut, turnOff, turnOn, way, withDates } from "../alerts-store.ts";
import { version, watchedEpisodes } from "../data.ts";
import { Icon } from "../icons.tsx";
import { isApple, Steps } from "../install.tsx";
import { openTitle } from "../nav.ts";
import { useStore } from "../store.ts";
import { backdropOf, Button, Empty, Line, Picture, posterOf, say, Spinner, Toggle } from "../ui.tsx";
import { Bar, NotHere } from "./collections.tsx";

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Today", "Thursday", "3 January": as one would say it. */
export function dayWords(at: number, now = Date.now()): string {
  const days = Math.round((midnight(at) - midnight(now)) / DAY);
  if (days === 0) return tr("Today");
  if (days === 1) return tr("Tomorrow");
  if (days === -1) return tr("Yesterday");
  if (Math.abs(days) < 7) return cap(new Date(at).toLocaleDateString(localeTag(), { weekday: "long" }));
  return new Date(at).toLocaleDateString(localeTag(), { day: "numeric", month: "long", ...(Math.abs(days) > 300 && { year: "numeric" }) });
}
export const hourWords = (hour: number): string => new Date(2026, 0, 1, hour).toLocaleTimeString(localeTag(), { hour: "numeric", minute: "2-digit" });

/** What one looks like, with a show of the profile's own. */
function Example({ show, hour }: { show?: Dated; hour: number }) {
  const e = show && (show.episodes.filter((x) => x.at <= Date.now()).at(-1) ?? show.episodes[0]);
  const note = noteOf([{ name: show?.title.name || tr("A show of yours"), episodes: [e ?? { season: 2, episode: 4 }] }], currentLang() === "fr" ? "fr" : "en")!;
  return (
    <div class="notice" aria-label={tr("What it looks like")} role="img">
      <img src="/icon-192.png" alt="" width="40" height="40" />
      <span class="line-text">
        <small>Secretary · {hourWords(hour)}</small>
        <b>{note.title}</b>
        <span>{note.body}</span>
      </span>
      {show && <span class="thumb"><Picture src={posterOf(show.title)} name="" eager /></span>}
    </div>
  );
}

/** What came out this week and is not watched. */
function Out({ show, episodes }: { show: Dated; episodes: Episode[] }) {
  const e = episodes[0];
  return (
    <div class="going">
      <button type="button" class="going-art" onClick={() => openTitle(show.type, show.title)} aria-label={show.title.name}>
        <Picture src={backdropOf(show.title)} name={show.title.name} />
      </button>
      <span class="going-play"><Button icon="play" label={tr("Play {episode} on the TV", { episode: episodeLabel(e) })} onClick={() => void onTv(show.type, show.title, true, e)} /></span>
      <b>{show.title.name}</b>
      <small>{[episodes.length > 1 ? trn(episodes.length, "{n} episode", "{n} episodes") : episodeLabel(e), dayWords(episodes[episodes.length - 1].at)].join(" · ")}</small>
    </div>
  );
}

function Hour({ hour }: { hour: number }) {
  return (
    <label class="line is-pick">
      <Icon name="clock" size={22} />
      <span class="line-text"><b>{tr("Every day at")}</b></span>
      <em>{hourWords(hour)}</em>
      <Icon name="down" size={18} />
      <select value={String(hour)} onChange={(e) => setAlerts({ hour: Number(e.currentTarget.value) })}>
        {Array.from({ length: 24 }, (_, h) => <option key={h} value={String(h)}>{hourWords(h)}</option>)}
      </select>
    </label>
  );
}

function Blocked() {
  return (
    <div class="note">
      <h2>{tr("Your phone holds them back")}</h2>
      <p>{isApple() ? tr("In the iPhone's Settings: Notifications, Secretary, then allow them.") : tr("Hold Secretary's icon, then: App info, Notifications, and allow them.")}</p>
      <p class="quiet">{tr("This page follows by itself.")}</p>
    </div>
  );
}

/** The phone's own answer changes outside the app: looked at again when it comes back. */
function useWay() {
  const [w, setW] = useState(way);
  useEffect(() => {
    const look = () => setW(way());
    document.addEventListener("visibilitychange", look);
    let said: PermissionStatus | null = null;
    navigator.permissions?.query({ name: "notifications" }).then((p) => ((said = p), p.addEventListener("change", look)), () => {});
    return () => {
      document.removeEventListener("visibilitychange", look);
      said?.removeEventListener("change", look);
    };
  }, []);
  return [w, () => setW(way())] as const;
}

export function AlertsPage() {
  useStore(version);
  const a = useStore(alerts);
  const [w, look] = useWay();
  const list = w === "child" ? [] : shows();
  const which = list.map((s) => s.id).join();
  const [dated, setDated] = useState<Dated[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void withDates(list).then((d) => live && setDated(d));
    return () => {
      live = false;
    };
  }, [which]);
  // What the notification calls them: Nuvio knows a show in progress by its number alone.
  useEffect(() => void (a.on && dated && learnNames(dated)), [a.on, dated]);
  const now = Date.now();
  const rows = useMemo(() => {
    const next = (d: Dated) => comingOne(d.episodes, now)?.at ?? Infinity;
    return dated?.map((d, i) => [d, i] as const).sort(([x, i], [y, j]) => (next(x) === next(y) ? i - j : next(x) - next(y))).map(([d]) => d);
  }, [dated]);
  const out = (rows ?? [])
    .filter((d) => !a.off.includes(d.id))
    .map((show) => ({ show, episodes: newOnes(show.episodes, now - WEEK, now).filter((e) => !watchedEpisodes(show.id).has(`${e.season}:${e.episode}`)) }))
    .filter((o) => o.episodes.length)
    .sort((x, y) => y.episodes[y.episodes.length - 1].at - x.episodes[x.episodes.length - 1].at);

  const turn = async (on: boolean) => {
    if (!on) return void turnOff();
    setBusy(true);
    const said = await Notification.requestPermission().catch(() => "default");
    look();
    if (said === "granted") await turnOn().catch(() => say(tr("Secretary's site does not answer. Try again in a moment.")));
    else if (said === "default") say(tr("Your phone was not asked. Try again."));
    setBusy(false);
  };
  const send = async () => {
    setBusy(true);
    const did = await tryOut().catch(() => "no");
    setBusy(false);
    say(did === "ok" ? tr("On its way") : did === "busy" ? tr("One moment: the last one was only just sent") : tr("Nothing could be sent. Try again in a moment."));
  };

  if (w === "child") return <><Bar title={tr("Notifications")} /><NotHere /></>;
  if (w === "none") return <><Bar title={tr("Notifications")} /><Empty title={tr("This browser cannot notify")}><p>{tr("On Android, Chrome can. On an iPhone, Secretary has to be on the home screen.")}</p></Empty></>;
  const on = a.on && w === "ready";
  return (
    <>
      <Bar title={tr("Notifications")} />
      <div class="page-pad alerts">
        {!on && (
          <>
            <Example show={rows?.find((d) => d.episodes.length)} hour={a.hour} />
            <h2>{tr("New episodes, once a day")}</h2>
            <p>{tr("Of the shows you watch and those in My List. One notification for all of them, and none on a day without any.")}</p>
            {w === "install" ? (
              <div class="note">
                <p>{tr("An iPhone lets only installed apps notify. Put Secretary on the home screen first, then open this page there.")}</p>
                <Steps />
              </div>
            ) : w === "blocked" ? <Blocked /> : (
              <Button primary icon="bell" busy={busy} onClick={() => void turn(true)}>{tr("Turn on")}</Button>
            )}
            <p class="quiet">{tr("Secretary's site keeps the shows' numbers, the hour, your time zone and language, and where to reach this phone. Not your name, nor what you watched.")}</p>
          </>
        )}
        {on && (
          <>
            <div class="group">
              <Toggle icon="bell" title={tr("New episodes")} on onChange={() => void turn(false)} />
              <Hour hour={a.hour} />
              <Line icon="phone" title={tr("Send one now")} sub={tr("To see that it arrives")} disabled={busy} onClick={() => void send()} />
            </div>
            {out.length > 0 && (
              <section class="row is-flush">
                <header><h2>{tr("Out this week")}</h2></header>
                <div class="strip">{out.map((o) => <Out key={o.show.id} {...o} />)}</div>
              </section>
            )}
            <section>
              <h2>{tr("Shows")}</h2>
              <p class="quiet">{tr("Those you watch and those in My List. One you start later is added by itself.")}</p>
              {!rows ? <Spinner /> : rows.length ? (
                <div class="group">
                  {rows.map((d) => {
                    const yes = !a.off.includes(d.id);
                    const e = comingOne(d.episodes, now);
                    return (
                      <button key={d.id} type="button" class={`line is-title${yes ? "" : " is-away"}`} role="switch" aria-checked={yes} onClick={() => setAlerts({ off: yes ? [...a.off, d.id] : a.off.filter((x) => x !== d.id) })}>
                        <span class="thumb"><Picture src={posterOf(d.title)} name="" /></span>
                        <span class="line-text">
                          <b>{d.title.name}</b>
                          <small>{e ? `${dayWords(e.at)} · ${episodeLabel(e)}` : tr("No date yet")}</small>
                        </span>
                        <i class="switch" />
                      </button>
                    );
                  })}
                </div>
              ) : <p>{tr("None yet: start a show, or add one to My List.")}</p>}
            </section>
          </>
        )}
      </div>
    </>
  );
}
