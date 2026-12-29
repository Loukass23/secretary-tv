// What a setting does, beside Settings' list (HubOverlay.tsx): a small live mock of its effect, its one line, and its
// values with the one set lit. Plain DOM and flat fills only, no images: the mocks cost a few nodes each and move only
// by transform and opacity (hub.css), and nothing moves under Reduce motion (`data-sg-motion="reduced"`).
import { DISPLAY_FONTS, type DisplayFont, TEXT_SIZES, type TextSize, TYPE_STYLES, type TypeStyle } from "@secretary/tv-kit/src/glass/tokens.ts";
import { Progress } from "@secretary/tv-kit/src/glass/index.ts";
import { tr } from "@secretary/tv-kit";
import type { ComponentChildren, JSX } from "preact";
import { nightLayer } from "../lib/night.ts";
import { nightNow } from "../lib/nightswitch.ts";
import { type abilities, pictureRules, tvAbilities } from "../lib/picture.ts";
import { rankSources } from "../lib/rules.ts";
import { ACCENT_THEMES, type DashboardSettings, type SpoilerMode } from "../lib/settings.ts";
import type { Stream } from "../lib/streams.ts";

export interface PreviewLine {
  /** The setting's id (lib/settings.ts SETTING_ITEMS), or a line of Sources, Apps or Advanced. */
  key: string;
  title: string;
  /** What it does, in one short line. */
  sub: string;
  /** Its current value. */
  value: string;
  on?: boolean;
  choices?: { items: readonly string[]; at: number };
  /** A slider, 0 to 1. */
  meter?: number;
}

const SHOW = "The Quiet Harbour";

/** The faces of one type style, on this element only: its tokens as `--sg-*` custom properties. */
function typeVars(style: TypeStyle): JSX.CSSProperties {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(TYPE_STYLES[style].tokens)) out[`--sg-${k}`] = v;
  return out as JSX.CSSProperties;
}

/** The page's type style with the display face `font`, on this element only. */
function fontVars(style: TypeStyle, font: DisplayFont): JSX.CSSProperties {
  return { ...(typeVars(style) as Record<string, string>), "--sg-font-display": DISPLAY_FONTS[font].family } as JSX.CSSProperties;
}

/** A title's caption as the screens set it: kicker, name, numbers and a button, in the faces of the page or of `style`. */
function Caption({ style, size, vars }: { style?: TypeStyle; size?: TextSize; vars?: JSX.CSSProperties }) {
  // A text size is shown at its own scale, beside the other one, so its sizes are set here rather than by the page.
  const f = size ? TEXT_SIZES[size].factor : 0;
  const px = (n: number) => (f ? { fontSize: `${Math.round(n * f)}px` } : undefined);
  return (
    <div class="set-cap" style={vars ?? (style ? typeVars(style) : undefined)}>
      {/* The face itself, large: Studio and Bold set titles in the display face, Classic in the TV's own. */}
      {(style || vars) && <b class="set-cap-aa">Aa 12</b>}
      <span class="set-cap-kicker" style={px(21)}>{tr("Drama · Show")}</span>
      {/* Three faces side by side leave a narrow column: the short name there, so it reads on one line. */}
      <b class="set-cap-title" style={px(38)}>{style || vars ? tr("Harbour") : tr(SHOW)}</b>
      <span class="set-cap-num" style={px(24)}>{tr("8.4 · 2019 · 3 seasons")}</span>
      <span class="set-cap-btn" style={px(24)}>{tr("Play")}</span>
    </div>
  );
}

/** A 16:9 still drawn in flat shapes: sky, sun and hill. */
function Still({ tone }: { tone: number }) {
  return (
    <i class={`set-still set-tone-${tone}`}>
      <i class="set-still-sun" />
      <i class="set-still-hill" />
    </i>
  );
}

/** An episode tile as a show's page draws it under spoiler protection (lib/titlepage.ts episodeLook). */
function Episode({ n, name, look, tone }: { n: number; name: string; look: "clear" | "blur" | "hide"; tone: number }) {
  return (
    <div class={`set-ep is-${look}`}>
      {look === "hide" ? <i class="set-still set-still-none">{n}</i> : look === "blur" ? <i class={`set-still set-still-soft set-tone-${tone}`} /> : <Still tone={tone} />}
      <b>
        E{n} · {name}
      </b>
      {look === "clear" && <small>{tr("A storm keeps the ferry in port for the night.")}</small>}
      {look === "blur" && (
        <small class="set-ep-bars">
          <i />
          <i />
        </small>
      )}
    </div>
  );
}

/** A player frame, for the settings that act while a title plays. */
function Player({ children }: { children?: ComponentChildren }) {
  return (
    <div class="set-player">
      <Still tone={2} />
      {children}
    </div>
  );
}

/** What the TV can play, each ability lit or crossed out. */
export function Abilities({ list }: { list: ReturnType<typeof abilities> }) {
  return (
    <div class="set-pv">
      <div class="set-stage">
        <div class="set-able">
          {list.map(({ name, has }) => (
            <span key={name} class={has ? "is-on" : ""}>
              <b>{name}</b>
              <small>{has ? tr("Yes") : tr("No")}</small>
            </span>
          ))}
        </div>
      </div>
      <b class="set-pv-title">{tr("This TV supports")}</b>
      <small class="set-pv-sub">{tr("What the TV itself says it can do")}</small>
    </div>
  );
}

/** One release in five copies, to show the order the settings put them in. The names are read as any source's are. */
const COPIES: readonly (Stream & { say: string })[] = [
  { name: "2160p DV Atmos", say: "4K · Dolby Vision · Atmos" },
  { name: "2160p AAC 2.0", say: "4K · {stereo}" },
  { name: "2160p HDR10 DDP 5.1", say: "4K · HDR10 · 5.1" },
  { name: "1080p AAC 2.0", say: "1080p · {stereo}" },
  { name: "1080p DDP 5.1", say: "1080p · 5.1" },
].map((c) => ({ ...c, title: "", url: c.name }));

/** The copies in the order autoplay would try them on this TV, with the settings as they are: the ranking itself. */
function Order({ s }: { s: DashboardSettings }) {
  const list = rankSources(COPIES, pictureRules(s.picture, tvAbilities()));
  return (
    <div class="set-order">
      {list.map((c, i) => (
        <span key={c.name} class={i === 0 ? "is-on" : ""}>
          <b>{i + 1}</b>
          {c.say.replace("{stereo}", tr("stereo"))}
        </span>
      ))}
      <em>{tr("The same film in five copies: the order they are tried in")}</em>
    </div>
  );
}

function Stage({ line, s }: { line: PreviewLine; s: DashboardSettings }) {
  const g = s.general;
  switch (line.key) {
    case "general.typeStyle":
      return (
        <div class="set-cols">
          {(Object.keys(TYPE_STYLES) as TypeStyle[]).map((t) => (
            <div key={t} class={`set-col${t === g.typeStyle ? " is-on" : ""}`}>
              <Caption style={t} />
              <em>{tr(TYPE_STYLES[t].label)}</em>
            </div>
          ))}
        </div>
      );
    case "general.displayFont":
      // The same caption in each face, with the page's type style deciding where the face shows.
      return (
        <div class="set-cols">
          {(Object.keys(DISPLAY_FONTS) as DisplayFont[]).map((f) => (
            <div key={f} class={`set-col${f === g.displayFont ? " is-on" : ""}`}>
              <Caption vars={fontVars(g.typeStyle, f)} />
              <em>{tr(DISPLAY_FONTS[f].label)}</em>
            </div>
          ))}
        </div>
      );
    case "general.textSize":
      return (
        <div class="set-cols">
          {(Object.keys(TEXT_SIZES) as TextSize[]).map((t) => (
            <div key={t} class={`set-col${t === g.textSize ? " is-on" : ""}`}>
              <Caption size={t} />
              <em>{tr(TEXT_SIZES[t].label)}</em>
            </div>
          ))}
        </div>
      );
    case "general.reduceMotion":
      // The home's focus, walking along a row of cards: the focused one pushes in about 4% while the others step back
      // and the glow behind slides under it (launcher style.css .nest-col.is-picked). Reduced: the ring alone.
      return (
        <div class={`set-row${g.reduceMotion ? " is-calm" : ""}`}>
          <i class="set-row-glow" />
          {[0, 1, 2, 3].map((k) => (
            <i key={k} class={`set-card set-tone-${k}`} style={{ animationDelay: `${k * 1.2}s` }} />
          ))}
          <em>{g.reduceMotion ? tr("Focus shows by its ring; nothing grows or slides") : tr("Cards push in as focus reaches them")}</em>
        </div>
      );
    case "home.appsAs": {
      const below = s.home.appsAs === "shelf";
      const apps = Array.from({ length: 6 }, (_, k) => <i key={k} />);
      return (
        <div class="set-home">
          <div class="set-home-row">
            {[0, 1, 2].map((k) => (
              <i key={k} class={`set-card set-tone-${k}`} />
            ))}
            {!below && <span class="set-home-apps">{apps}</span>}
          </div>
          {below && <span class="set-home-shelf">{apps}</span>}
          <em>{below ? tr("The apps are always in view, under the cards") : tr("The apps are one card of the row")}</em>
        </div>
      );
    }
    case "playback.spoilerProtection": {
      const mode: SpoilerMode = s.playback.spoilerProtection;
      const look = mode === "off" ? "clear" : mode;
      return (
        <div class="set-eps">
          <Episode n={1} name={tr("Landfall")} look="clear" tone={1} />
          <Episode n={2} name={tr("The Long Night")} look={look} tone={2} />
          <Episode n={3} name={tr("Low Tide")} look={look} tone={3} />
          <em>{tr("Episode 1 watched; 2 and 3 not yet")}</em>
        </div>
      );
    }
    case "general.accentTheme":
      return (
        <div class="set-accent">
          <span class="set-cap-btn is-lit">{tr("Play")}</span>
          <i class="set-bar">
            <i />
          </i>
          <span class="set-badge">4K</span>
          <div class="set-swatches">
            {Object.entries(ACCENT_THEMES).map(([k, a]) => (
              <span key={k} class={k === g.accentTheme ? "is-on" : ""}>
                <i style={{ background: a.hex }} />
                {tr(a.label)}
              </span>
            ))}
          </div>
        </div>
      );
    case "picture.hdr":
    case "picture.dolbyVision":
    case "picture.quality":
    case "picture.sound":
      return <Order s={s} />;
    case "night.mode":
    case "night.level":
    case "night.warm":
    case "night.films": {
      // Its own layer over a film; not while night mode is on, when the whole screen has it already.
      const n = s.night;
      const film = line.key !== "night.films" || n.films;
      const shown = film && !nightNow(n).on && !(line.key === "night.mode" && n.mode === "off");
      return (
        <Player>
          {shown && <i class="set-night" style={nightLayer(n.level, n.warm)} />}
          {line.key === "night.films" && <span class="set-toast">{n.films ? tr("Films are darker too") : tr("Films stay as they are")}</span>}
        </Player>
      );
    }
    case "general.clockFormat":
      return (
        <div class="set-clock">
          <b>{g.clockFormat === "24h" ? "21:45" : "9:45 PM"}</b>
          <em>{tr("In the header, at the right")}</em>
        </div>
      );
    case "general.bootAnimation":
      return (
        <div class={`set-boot is-${g.bootAnimation}`}>
          {g.bootAnimation === "instant" ? <em>{tr("Opens straight on the home screen")}</em> : <b class="set-boot-mark">Secretary</b>}
        </div>
      );
    case "domotics.moodBackground":
      return (
        <div class={`set-mood${s.domotics.moodBackground ? " is-on" : ""}`}>
          <i class="set-card set-tone-3" />
          <em>{s.domotics.moodBackground ? tr("The background takes the poster's colour") : tr("The background stays neutral")}</em>
        </div>
      );
    case "playback.autoSkip":
      return <Player>{s.playback.autoSkip ? <span class="set-toast">{tr("Intro skipped")}</span> : <span class="set-pill">{tr("Skip intro")}</span>}</Player>;
    case "playback.pausePanel":
      return (
        <Player>
          {s.playback.pausePanel ? (
            <div class="set-pause">
              <b>{tr(SHOW)}</b>
              <small>{tr("S1 · E3 · 18 min left")}</small>
            </div>
          ) : (
            <span class="set-pill">❚❚</span>
          )}
        </Player>
      );
    case "playback.resumeAtOnce":
      // OK on a Continue watching tile, then where it lands: the player at the saved time, or the title's page.
      return (
        <div class="set-flow">
          <div class="set-flow-tile">
            <Still tone={1} />
            <i class="set-flow-bar" />
            <small>{tr("Continue watching")} · OK</small>
          </div>
          <b class="set-flow-arrow">→</b>
          {s.playback.resumeAtOnce ? (
            <div class="set-flow-to">
              <Player>
                <div class="set-upnext">
                  <small>{tr("Playing from {time}", { time: "23:14" })}</small>
                  <b>E3 · {tr("Night Ferry")}</b>
                </div>
              </Player>
              <small>{tr("Plays at once")}</small>
            </div>
          ) : (
            <div class="set-flow-to">
              <div class="set-flow-page">
                <b>{tr(SHOW)}</b>
                <i class="set-flow-btn">▶ {tr("Resume E{n}", { n: 3 })}</i>
                <i class="set-flow-btn is-dim">{tr("Start over")}</i>
              </div>
              <small>{tr("Opens the page first")}</small>
            </div>
          )}
        </div>
      );
    case "playback.upNextCountdown":
      return (
        <Player>
          <div class="set-upnext">
            <small>{tr("Up next")}</small>
            <b>E4 · {tr("Low Tide")}</b>
            <small>{s.playback.upNextCountdown === "off" ? tr("OK starts it") : tr("Starts in {time}", { time: line.value })}</small>
          </div>
        </Player>
      );
    default:
      return (
        <div class="set-plain">
          <b>{line.title}</b>
          <em class={line.on ? "is-lit" : ""}>{line.value}</em>
        </div>
      );
  }
}

/** What a preview shows: the same for the same line, value and settings, so Settings can keep it between keys. */
export function previewKey(line: PreviewLine): string {
  return `${line.key}\u0000${line.title}\u0000${line.sub}\u0000${line.value}\u0000${line.on ?? ""}\u0000${line.choices ? `${line.choices.at}:${line.choices.items.join("\u0001")}` : ""}`;
}

/** The preview panel's content for one line. */
export function SettingPreview({ line, settings }: { line: PreviewLine; settings: DashboardSettings }) {
  const choices = line.choices ?? (line.on != null ? { items: [tr("Off"), tr("On")], at: line.on ? 1 : 0 } : undefined);
  return (
    <div class="set-pv">
      <div class="set-stage">
        <Stage line={line} s={settings} />
      </div>
      <b class="set-pv-title">{line.title}</b>
      {line.sub && <small class="set-pv-sub">{line.sub}</small>}
      {line.meter != null ? (
        <div class="set-chips set-meter">
          <b>‹</b>
          <Progress size="l" at={line.meter} />
          <b>›</b>
          <span class="set-value">{line.value}</span>
        </div>
      ) : choices ? (
        <div class="set-chips">
          {choices.items.map((c, i) => (
            <span key={c} class={`set-chip${i === choices.at ? " is-on" : ""}`}>
              {c}
            </span>
          ))}
        </div>
      ) : (
        line.value && <span class="set-chips set-value">{line.value}</span>
      )}
    </div>
  );
}
