// The TV: a keyboard for whatever takes text on it, and the controls of what plays there.
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { whyNot } from "../actions.tsx";
import { Icon } from "../icons.tsx";
import { ask, current, pick, picked, type Tv, tvs } from "../remote.ts";
import { Pad, Watching, WhoIsWatching } from "./pad.tsx";
import { PairHelp } from "./pair.tsx";
import type { PlayerAct, Playing } from "../../relay/protocol.ts";
import { useStore } from "../store.ts";
import { Button, Empty, Line, Picture, say, Segmented, Sheet, Spinner, useLight } from "../ui.tsx";

export const clock = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ""}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** Where it is by now: the TV says so every few seconds, and the phone counts in between. */
export function useNow(p: Playing | null | undefined, at: number): number {
  const [, draw] = useState(0);
  const moving = Boolean(p?.playing && !p.waiting);
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => draw((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [moving]);
  if (!p) return 0;
  return Math.min(p.dur || Infinity, p.pos + (moving ? (Date.now() - at) / 1000 : 0));
}

const act = async (tv: string, a: PlayerAct) => {
  const r = await ask(tv, { do: "player", ...a });
  if (!r.ok) say(whyNot(r.why));
};

/** What plays there, small, above the tabs. */
export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const list = useStore(tvs);
  useStore(picked);
  const mine = current();
  const tv = mine?.state?.playing ? mine : (list.find((t) => t.state?.playing) ?? null);
  const p = tv?.state?.playing;
  const pos = useNow(p, tv?.at ?? 0);
  if (!tv || !p) return null;
  return (
    <div class="mini">
      <button type="button" class="mini-open" onClick={() => (pick(tv.id), onOpen())}>
        <span class="thumb"><Picture src={p.art} name="" eager /></span>
        <span class="line-text"><b>{p.title}</b><small>{[p.sub, tv.name].filter(Boolean).join(" · ")}</small></span>
      </button>
      <Button icon={p.playing ? "pause" : "play"} quiet label={p.playing ? tr("Pause") : tr("Play")} disabled={!p.dur && !p.playing} onClick={() => void act(tv.id, { act: "toggle" })} />
      {p.dur > 0 && <i class="bar"><b style={{ width: `${(pos / p.dur) * 100}%` }} /></i>}
    </div>
  );
}

function Player({ tv, p }: { tv: Tv; p: Playing }) {
  const now = useNow(p, tv.at);
  /** Where the finger is on the bar, until the TV is there too. */
  const [held, setHeld] = useState<number | null>(null);
  const [list, setList] = useState<"audio" | "subs" | null>(null);
  useEffect(() => setHeld(null), [tv.at]);
  useLight(p.art);
  const pos = held ?? now;
  const seek = (to: number) => {
    setHeld(Math.max(0, Math.min(p.dur, to)));
    void act(tv.id, { act: "seek", to: Math.max(0, Math.min(p.dur, to)) });
  };
  const choices = list === "audio" ? p.audio : p.subs;
  /** The TV names languages in English, with the track's format after them. */
  const named = (label: string) => label.replace(/^[^·]+/, (name) => tr(name.trim()) + (label.includes("·") ? " " : ""));
  const chosen = (c: Playing["audio"]) => c?.filter((x) => x.on).map((x) => named(x.label))[0];
  return (
    <section class="player">
      <div class="player-art"><Picture key={p.art} src={p.art} name={p.title} eager /></div>
      <h1>{p.title}</h1>
      <p>{p.sub}{p.together && ` · ${tr("Watched together")}`}</p>
      {p.dur > 0 ? (
        <div class="scrub">
          <input
            type="range" min={0} max={Math.floor(p.dur)} step={1} value={Math.floor(pos)} aria-label={tr("Position")} aria-valuetext={clock(pos)} style={{ "--part": `${(pos / p.dur) * 100}%` }}
            onInput={(e) => setHeld(Number(e.currentTarget.value))} onChange={(e) => seek(Number(e.currentTarget.value))}
          />
          <span>{clock(pos)}</span>
          <span>−{clock(p.dur - pos)}</span>
        </div>
      ) : <div class="scrub is-live" role="status"><span>{p.failed ? tr("No source of it plays on the TV") : p.waiting ? tr("Loading…") : tr("Live")}</span></div>}
      <div class="keys">
        <Button icon="stop" quiet label={tr("Stop")} onClick={() => void act(tv.id, { act: "stop" })} />
        <Button icon="back10" quiet label={tr("Back 10 seconds")} disabled={!p.dur} onClick={() => seek(pos - 10)} />
        <Button icon={p.playing ? "pause" : "play"} primary label={p.playing ? tr("Pause") : tr("Play")} disabled={p.failed || (p.waiting && !p.dur)} onClick={() => void act(tv.id, { act: "toggle" })} />
        <Button icon="on10" quiet label={tr("On 10 seconds")} disabled={!p.dur} onClick={() => seek(pos + 10)} />
        <Button icon="next" quiet label={p.next ? tr("Next: {name}", { name: p.next }) : tr("Next episode")} disabled={!p.next} onClick={() => void act(tv.id, { act: "next" })} />
      </div>
      {(!!p.audio?.length || !!p.subs?.length) && (
        <div class="tracks">
          {!!p.audio?.length && <button type="button" onClick={() => setList("audio")}><Icon name="sound" size={20} /><span><small>{tr("Audio")}</small>{chosen(p.audio) ?? "–"}</span></button>}
          {!!p.subs?.length && <button type="button" onClick={() => setList("subs")}><Icon name="subs" size={20} /><span><small>{tr("Subtitles")}</small>{chosen(p.subs) ?? tr("Off")}</span></button>}
        </div>
      )}
      {list && (
        <Sheet title={list === "audio" ? tr("Audio") : tr("Subtitles")} sub={p.title} onClose={() => setList(null)}>
          {choices?.map((c) => <Line key={c.id} title={named(c.label)} on={c.on} onClick={() => (setList(null), void act(tv.id, { act: list, id: c.id }))} />)}
        </Sheet>
      )}
    </section>
  );
}

/** Types on the TV as the finger does here. With no field open there, the first letters open the TV's search. */
export function Typing({ tv }: { tv: Tv }) {
  const field = tv.state?.field ?? null;
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const s = useRef({ rev: Date.now(), sent: "", timer: 0, asked: false, last: "" });
  const now = useRef({ field, tv: tv.id });
  now.current = { field, tv: tv.id };

  // Another field there: its text is this one's, unless the phone just asked for it by typing.
  useEffect(() => {
    if (!field) return;
    if (s.current.asked) {
      s.current.asked = false;
      if (s.current.last !== field.text) send();
    } else {
      setText(field.text);
      s.current.last = field.text;
    }
  }, [field?.id]);
  // Typed there meanwhile, with the TV's own keys: shown here while nobody types on the phone.
  useEffect(() => {
    if (field && document.activeElement !== input.current) {
      setText(field.text);
      s.current.last = field.text;
    }
  }, [field?.text]);

  const send = () => {
    s.current.timer = 0;
    const { field: f, tv: id } = now.current;
    const t = s.current.last;
    if (f) return void ask(id, { do: "type", field: f.id, text: t, rev: ++s.current.rev });
    if (t.trim().length < 2 || s.current.asked) return;
    s.current.asked = true;
    void ask(id, { do: "search", text: t }).then((r) => {
      if (r.ok) return;
      s.current.asked = false;
      say(whyNot(r.why));
    });
  };
  const change = (t: string) => {
    setText(t);
    s.current.last = t;
    if (!s.current.timer) s.current.timer = window.setTimeout(send, 90);
  };
  useEffect(() => () => clearTimeout(s.current.timer), []);
  return (
    <form
      class={`typing${field ? " is-open" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        clearTimeout(s.current.timer);
        send();
        if (field) void ask(tv.id, { do: "enter", field: field.id });
        input.current?.blur();
      }}
    >
      <label for="typing">{field ? tr(field.label) : tr("Type on {tv}", { tv: tv.name })}</label>
      <div>
        <Icon name="keyboard" size={22} />
        <input id="typing" ref={input} value={text} onInput={(e) => change(e.currentTarget.value)} placeholder={field ? "" : tr("Opens the TV's search")} autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck={false} enterkeyhint="done" maxLength={500} />
        {text && <Button icon="close" quiet label={tr("Clear")} onClick={() => (change(""), input.current?.focus())} />}
      </div>
    </form>
  );
}

export function TvScreen() {
  const list = useStore(tvs);
  useStore(picked);
  /** While something plays: its controls, or the remote for the rest of the screen. */
  const [part, setPart] = useState<"playing" | "remote">("playing");
  const tv = current();
  if (!tv) {
    return (
      <div class="page-pad">
        <h1>{tr("Connect a TV")}</h1>
        <p>{tr("Then this phone types on it, opens titles there and controls what plays.")}</p>
        <PairHelp />
      </div>
    );
  }
  const st = tv.state;
  const keys = st?.can.includes("keys") ?? false;
  const player = !!st?.playing && (part === "playing" || !keys);
  return (
    <div class="page-pad tv">
      {list.length > 1 && (
        <div class="segs" role="group" aria-label={tr("TVs")}>
          {list.map((t) => <button key={t.id} type="button" aria-pressed={t.id === tv.id} onClick={() => pick(t.id)}><i class={`dot${t.here ? " is-here" : ""}`} />{t.name}</button>)}
        </div>
      )}
      {!tv.here ? (
        <>
          <h1>{tv.name}</h1>
          {tv.line ? <Empty title={tr("Secretary is not open there")}><p>{tr("Open it with the TV's remote: this page follows by itself.")}</p></Empty> : <Spinner label={tr("Looking for the TV…")} />}
        </>
      ) : !st ? <Spinner /> : (
        <>
          {st.playing && keys && <Segmented label={tr("On {tv}", { tv: tv.name })} items={[{ id: "playing", label: tr("Playing") }, { id: "remote", label: tr("Remote") }]} value={part} onPick={setPart} />}
          {player ? <Player tv={tv} p={st.playing!} /> : <Watching tv={tv} />}
          {/* With no field open, typing opens the search there: not over a film. */}
          {(st.field || !st.playing) && <Typing key={tv.id} tv={tv} />}
          {keys ? !player && <Pad tv={tv} /> : !st.playing && <p class="quiet">{tr("Nothing is playing. Pick a title on Home and play it there.")}</p>}
          <WhoIsWatching tv={tv} />
        </>
      )}
    </div>
  );
}
