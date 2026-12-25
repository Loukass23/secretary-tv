// The parts of YouTube, as tabs under the header. Left and Right change the part at once, as in Settings; Down goes into it.
import { tr } from "@secretary/tv-kit";
import { Tabs } from "@secretary/tv-kit/src/glass/index.ts";
import { PAD, PAGE_W } from "./parts.tsx";

export const TABS = ["home", "channels", "search"] as const;
export type Tab = (typeof TABS)[number];
export const isTab = (on: string): on is Tab => (TABS as readonly string[]).includes(on);

export const TABS_Y = 142;
/** What a part says of what the remote is on, and where its rows start. */
export const INFO_Y = 224;
export const ROWS_Y = 340;

const name = (t: Tab): string => (t === "home" ? tr("Home") : t === "channels" ? tr("Channels") : tr("Search"));

export const TabLine = ({ tab, focused }: { tab: Tab; focused: boolean }) => (
  <Tabs x={PAD} y={TABS_Y} w={PAGE_W} items={TABS.map(name)} picked={TABS.indexOf(tab)} focusIndex={focused ? TABS.indexOf(tab) : -1} />
);
