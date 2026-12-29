// Settings › Automation, SmartThings (lines Secretary adds to the catalog's Settings, catalog-kit host.ts): the detailed setup
// the Mood panel's moods are built from, one line each beside a preview of what it does. The light effects and their
// switches (Poster colour and Match lights among them), then the mood editor (one mood at a time: its lights, each
// effect, the picture mode and the sound system, saved as `nest.moods`), then the routines (shown as moods or not, and
// which runs on Play and after the film), then every light by room, switched from here.
import type { HostSettingRow, HostSettingsPart } from "@secretary/catalog-kit/src/host.ts";
import { groupByRoom, lightCommands, pictureTv, type StDevice, type StRoom, type StScene } from "@secretary/smartthings";
import { tr } from "@secretary/tv-kit";
import { EFFECTS, EffectPreview, ranAgo } from "./light-effects.tsx";
import { lightCount } from "./light-count.ts";
import { type LightFx, lightFx, setLightFx } from "./light-fx.ts";
import { type MovieScenes, movieScenes, picturePair, setMovieScenes } from "./home-control.ts";
import {
  allMoods,
  cycle,
  editMood,
  type FilmPart,
  lightsChoices,
  type Mood,
  type MoodLights,
  moodRoutines,
  moodStage,
  pictureChoices,
  resetMood,
  sameLights,
  SWITCH_STEPS,
  toggleMoodRoutine,
  withPart,
} from "./moods.ts";

/** What the lines switch through: Secretary's SmartThings client, or the workbench's fake. */
export interface SmartThingsSetup {
  devices: readonly StDevice[];
  scenes: readonly StScene[];
  rooms: readonly StRoom[];
  command(id: string, commands: ReturnType<typeof lightCommands>): Promise<unknown>;
  /** Ask for a fresh poll after a switch (SmartThings settles in a second or two). */
  onChange(): void;
  now?: () => number;
}

const PART_LABEL = { movie: "Runs on Play", restore: "Runs after the film" } as const;
const PARTS: readonly FilmPart[] = ["none", "movie", "restore"];

const partOf = (picked: MovieScenes, id: string): FilmPart => (picked.movie === id ? "movie" : picked.restore === id ? "restore" : "none");

/** Switched here and not yet confirmed by a poll, by device id. */
const pending = new Map<string, boolean>();

function RoutinePreview({ s, inMood, part, ran }: { s: StScene; inMood: boolean; part: FilmPart; ran: string }) {
  return (
    <div class="lfx-pv">
      <div class={`lfx-stage${inMood || part !== "none" ? " is-on" : ""}`}>
        <i class="lfx-lamp is-left" />
        <i class="lfx-screen" />
        <i class="lfx-lamp is-right" />
      </div>
      <b class="lfx-title">{s.name}</b>
      <ul class="mood-does">
        <li>{inMood ? tr("Shown in Mood, after the four moods") : tr("Not shown in Mood")}</li>
        <li>{part === "movie" ? tr("Runs when a film starts playing") : part === "restore" ? tr("Runs when the film is over") : tr("Not run with films")}</li>
        <li>{ran}</li>
      </ul>
      <p class="lfx-about">{tr("OK shows or hides it in Mood. Left and Right choose its part with a film.")}</p>
    </div>
  );
}

const lit = (on: boolean) => (on ? tr("On [light]") : tr("Off [light]"));

function LightPreview({ d, on, room }: { d: StDevice; on: boolean; room: string }) {
  return (
    <div class="lfx-pv">
      <div class={`lfx-stage is-single${on ? " is-on is-warm" : ""}`}>
        <i class="lfx-lamp is-left" />
      </div>
      <b class="lfx-title">{d.name}</b>
      <ul class="mood-does">
        <li>{room}</li>
        <li>{on && d.dimmable && d.level !== undefined ? tr("On at {n}%", { n: d.level }) : lit(on)}</li>
        <li>{d.local ? tr("Through the TV's hub") : tr("Through the SmartThings cloud")}</li>
      </ul>
      <p class="lfx-about">{tr("OK switches it. Levels go by voice (\"couch light to 30%\").")}</p>
    </div>
  );
}

/** The mood the editor lines show, chosen on its first line; kept while Secretary runs. */
let editing = "cinema";

const SCENE_LABEL = { cinema: "Cinema, dimmed", music: "Music show", warm: "Warm and bright", off: "Off [lights]" } as const;

function lightsLabel(l: MoodLights, name: (id: string) => string | undefined): string {
  if ("scene" in l) return tr(SCENE_LABEL[l.scene]);
  if ("routine" in l) return name(l.routine) ?? tr("A routine");
  return tr("As they are");
}

const switchLabel = (v: boolean | undefined) => (v === undefined ? tr("As it is") : v ? tr("On") : tr("Off"));

function MoodEditPreview({ m }: { m: Mood }) {
  return (
    <div class="lfx-pv">
      <div class={`lfx-stage ${moodStage(m)}`}>
        <i class="lfx-sheen" />
        <i class="lfx-lamp is-left" />
        <i class="lfx-screen" />
        <i class="lfx-lamp is-right" />
      </div>
      <b class="lfx-title">{m.label}</b>
      <ul class="mood-does">
        {m.does.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
      <p class="lfx-about">{m.edited ? tr("Changed here. Left and Right change a line; the last line puts it back.") : tr("As Secretary sets it. Left and Right change a line.")}</p>
    </div>
  );
}

/** The mood editor: which mood, then what it does, one line each, stepped with Left and Right (OK steps forward). */
function moodRows(st: SmartThingsSetup): HostSettingRow[] {
  const moods = allMoods(st.scenes);
  const m = moods.find((x) => x.key === editing) ?? moods[0];
  editing = m.key;
  const name = (id: string) => st.scenes.find((s) => s.id === id)?.name;
  const dir = (key: "Enter" | "Left" | "Right") => (key === "Left" ? -1 : 1);
  const preview = <MoodEditPreview m={m} />;
  const lights = lightsChoices(st.scenes);
  const pictures = pictureChoices(picturePair(), pictureTv(st.devices)?.pictureModes);
  const part = (what: string) => tr("{mood}: {what}", { mood: m.label, what });
  const rows: HostSettingRow[] = [
    {
      key: "mood:pick",
      title: tr("Mood to set up"),
      sub: tr("Left and Right pick the mood"),
      value: m.edited ? tr("{mood} · Changed", { mood: m.label }) : m.label,
      on: m.edited,
      preview,
      act: (key) => void (editing = cycle(moods, moods.indexOf(m), dir(key)).key),
    },
    {
      key: "mood:lights",
      title: part(tr("lights")),
      sub: tr("A lights command or a routine"),
      value: lightsLabel(m.lights, name),
      on: !("keep" in m.lights),
      preview,
      act: (key) => void editMood(m.key, { lights: cycle(lights, lights.findIndex((c) => sameLights(c, m.lights)), dir(key)) }),
    },
  ];
  for (const e of EFFECTS) {
    const v = m.fx[e.key];
    rows.push({
      key: `mood:fx:${e.key}`,
      title: part(tr(e.label)),
      sub: tr(e.hint),
      value: switchLabel(v),
      on: v === true,
      preview,
      act: (key) => {
        const next = cycle(SWITCH_STEPS, SWITCH_STEPS.indexOf(v), dir(key));
        const fx = { ...m.fx };
        if (next === undefined) delete fx[e.key];
        else fx[e.key] = next;
        editMood(m.key, { fx });
      },
    });
  }
  rows.push({
    key: "mood:picture",
    title: part(tr("picture mode")),
    sub: tr("The TV's own picture mode"),
    value: m.picture ?? tr("As it is"),
    on: m.picture !== undefined,
    preview,
    act: (key) => void editMood(m.key, { picture: cycle(pictures, pictures.indexOf(m.picture), dir(key)) ?? null }),
  });
  if (st.devices.some((d) => d.kind === "audio")) {
    rows.push({
      key: "mood:sound",
      title: part(tr("sound system")),
      sub: tr("On or off with the mood"),
      value: switchLabel(m.sound),
      on: m.sound === true,
      preview,
      act: (key) => void editMood(m.key, { sound: cycle(SWITCH_STEPS, SWITCH_STEPS.indexOf(m.sound), dir(key)) ?? null }),
    });
  }
  if (m.edited) {
    rows.push({
      key: "mood:reset",
      title: tr("Put {mood} back", { mood: m.label }),
      sub: tr("As Secretary sets it"),
      value: "OK",
      preview,
      act: (key) => void (key === "Enter" && resetMood(m.key)),
    });
  }
  return rows;
}

/** The lines, read each time Settings draws. */
export function smartThingsRows(st: SmartThingsSetup): HostSettingRow[] {
  const fx: LightFx = lightFx();
  const rows: HostSettingRow[] = EFFECTS.map((e) => {
    const on = e.key === "enabled" ? fx.enabled : fx[e.key] && fx.enabled;
    const waits = e.key !== "enabled" && fx[e.key] && !fx.enabled;
    return {
      key: `fx:${e.key}`,
      group: tr("Light effects"),
      title: tr(e.label),
      sub: tr(e.hint),
      value: waits ? tr("On, waits for Light effects") : on ? tr("On") : tr("Off"),
      on,
      preview: <EffectPreview effect={e} fx={fx} />,
      act: () => void setLightFx({ [e.key]: !fx[e.key] }),
    };
  });
  rows.push(...moodRows(st).map((r) => ({ ...r, group: tr("Moods") })));
  const picked = movieScenes();
  const shown = moodRoutines();
  const now = st.now ?? Date.now;
  for (const s of st.scenes) {
    const part = partOf(picked, s.id);
    const inMood = shown.includes(s.id);
    rows.push({
      key: `routine:${s.id}`,
      group: tr("Routines"),
      title: s.name,
      sub: tr("A SmartThings routine"),
      value: [inMood ? tr("In Mood") : "", part === "none" ? "" : tr(PART_LABEL[part])].filter(Boolean).join(" · ") || tr("Not shown"),
      on: inMood || part !== "none",
      preview: <RoutinePreview s={s} inMood={inMood} part={part} ran={s.lastRun ? ranAgo(s.lastRun, now()) : tr("Not run yet")} />,
      act: (key) => {
        if (key === "Enter") return void toggleMoodRoutine(s.id);
        const step = PARTS[(PARTS.indexOf(part) + (key === "Right" ? 1 : PARTS.length - 1)) % PARTS.length];
        setMovieScenes(withPart(picked, s.id, step));
      },
    });
  }
  const lights = st.devices.filter((d) => d.kind === "light" || d.kind === "audio");
  for (const g of groupByRoom(lights, [...st.rooms])) {
    const room = g.id === null ? tr("No room") : g.name;
    for (const d of g.devices) {
      const on = pending.get(d.id) ?? d.on === true;
      rows.push({
        key: `light:${d.id}`,
        group: tr("Lights"),
        title: d.name,
        sub: room,
        value: `${room} · ${lit(on)}`,
        on,
        preview: <LightPreview d={d} on={on} room={room} />,
        act: (key) => {
          if (key !== "Enter") return;
          pending.set(d.id, !on);
          st.command(d.id, lightCommands(!on)).then(
            () => st.onChange(),
            () => pending.delete(d.id),
          );
        },
      });
    }
  }
  return rows;
}

/** Forgets the switches a poll has now confirmed (app.tsx calls it with each new device list). */
export function settled(devices: readonly StDevice[]): void {
  for (const d of devices) if (pending.get(d.id) === d.on) pending.delete(d.id);
}

/** What Automation gets once SmartThings is set up; its blurb counts the lights as the Home card and Mood do (light-count.ts). */
export function smartThingsPart(st: SmartThingsSetup): HostSettingsPart {
  const c = lightCount(st.devices, Object.fromEntries(pending));
  return {
    tab: "Automation",
    blurb: c.total ? tr("Light effects, routines and lights: {n} of {all} on now.", { n: c.on, all: c.total }) : undefined,
    rows: () => smartThingsRows(st),
  };
}
