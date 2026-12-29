// What Secretary lends the catalog screens it hosts, beyond EmbeddedHost's basics (app.tsx).
import type { SettingTab } from "./lib/settings.ts";
import type { HeaderAt, HeaderButton, HeaderPerson } from "@secretary/tv-kit/src/glass/index.ts";

/**
 * Secretary's one header (tv-kit `Header`), for the catalog screens to draw as theirs: a title page shows it collapsed
 * to the clock and expands it when Up leaves the top of the page. Secretary keeps it current (the clock, the picture
 * and sound icons, the reminder count) and acts on OK; the screen owns `expanded` and the focus.
 */
export interface HostHeader {
  time: string;
  person?: HeaderPerson;
  /** Left to right, as on Secretary's home. */
  buttons: readonly HeaderButton[];
  /** OK on the person or a button. Most leave the catalog for Secretary (search, settings, lights...). */
  press(at: HeaderAt): void;
}

/** An app the TV has, as Settings › Home screen lists it for the Apps card (Secretary's `visibleApps`, without its own places). */
export interface HostApp {
  id: string;
  name: string;
  /** A line under the name, e.g. that it has a card of its own. */
  note?: string;
}

/** One line Secretary adds to Settings: shown and previewed like Settings' own. */
export interface HostSettingRow {
  key: string;
  title: string;
  /** The heading it is under, over the first line of each; the part's own when left out. */
  group?: string;
  /** What it does, in one short line. */
  sub: string;
  /** Its current value. */
  value: string;
  /** A switch that is on: its dot lit. */
  on?: boolean;
  /** What the preview beside the list shows for this line; without it, the line's text. */
  preview?: import("preact").ComponentChildren;
  /** OK, Left or Right on the line. Settings draws the lines again after it, so `rows()` gives the new state. */
  act?(key: "Enter" | "Left" | "Right"): void;
}

/**
 * Lines Secretary adds to one of Settings' categories (SmartThings to Automation, the phones to Accounts), after the
 * category's own and in the order given. Read each time Settings draws, so they show the TV's state now.
 */
export interface HostSettingsPart {
  tab: SettingTab;
  /** The heading over its lines. */
  group?: string;
  /** In place of the category's line under "Settings", while there is something to say ("Secretary 1.2 is out."). */
  blurb?: string;
  rows(): readonly HostSettingRow[];
  /** Calls `redraw` when the rows change on their own (a sign-in finishing on the phone); returns the unsubscribe. */
  subscribe?(redraw: () => void): () => void;
}

/** Whether this TV build has keys for voice input (`listen`) and spoken replies (`speak`), shown in Settings › Home screen. */
export interface HostVoice {
  listen: boolean;
  speak: boolean;
}

/** Active catalog screen and highlighted/open title, reported to Secretary so the assistant adapts to the page. */
export interface HostCatalogContext {
  screen: "home" | "detail" | "folder" | "timeline" | "hub" | "player";
  kind: "movie" | "series" | "anime";
  title?: {
    kind: "movie" | "series" | "anime";
    id: string;
    name: string;
    year: string;
    rating: string;
    poster?: string;
    background?: string;
    description?: string;
    resume?: boolean;
    episodeLabel?: string;
  };
  folderTitle?: string;
  sagaTitle?: string;
}
