// The channels the profile follows: all of them, one group, the quiet ones, or ideas for more. OK on a group changes the
// order of its channels; a long OK on a channel puts it in a group, quiets it or leaves it.
import { tr, trn, useKeys, useLanguage, useOkHold } from "@secretary/tv-kit";
import { BirdLoader, InfoPanel, Tabs } from "@secretary/tv-kit/src/glass/index.ts";
import type { Channel, Subscription, Video } from "@secretary/youtube";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { groupLabel, groupsIn, newestOf, sorted, steady } from "./channel-lists.ts";
import { CHANNEL, CHANNEL_COLS as COLS, ChannelCard, useFaces, useSubject } from "./channel-parts.tsx";
import { nearWatched, SUBJECTS } from "./ideas.ts";
import { nextOf, type Sort, SORTS } from "./library.ts";
import { type ChannelsFocus, type ChannelsLens, stepChannels } from "./nav.ts";
import { ago, Grid, gridWindow, PAD, PAGE_W, type TabProps, useLibrary } from "./parts.tsx";
import { INFO_Y, ROWS_Y } from "./tabs.tsx";

const LINE_H = 84;
const STRIDE = CHANNEL.h + CHANNEL.gap;
/** Rows of channels drawn from the one in view on. */
const BELOW = 5;

const sortName = (s: Sort): string => (s === "new" ? tr("newest video first") : s === "name" ? tr("by name") : tr("most watched first"));

/** `bring`: on to the channels of a Google account. */
export function Channels({ active, lib, api, channel, channelMenu, search, back, up, videos, bring }: TabProps & { videos: readonly Video[]; bring(): void }) {
  const lang = useLanguage();
  const rev = useLibrary(lib, active);
  const { all, notes, newest, faces, history, sort } = useMemo(
    () => ({ all: lib.channels(), notes: lib.notes(), newest: newestOf(videos), faces: lib.faces(), history: lib.history(), sort: lib.prefs().sort }),
    [rev, videos],
  );
  const groups = useMemo(
    () => [
      { id: "all", label: tr("All") },
      ...groupsIn(all, notes).map((g) => ({ id: `in ${g}`, label: groupLabel(g) })),
      ...(all.some((c) => notes.get(c.id)?.quiet) ? [{ id: "quiet", label: tr("Quiet") }] : []),
      { id: "ideas", label: tr("Ideas") },
      { id: "google", label: tr("From Google") },
    ],
    [all, notes, lang],
  );
  const [picked, setPicked] = useState(() => (all.length ? "all" : "ideas"));
  // The last channel of a group can leave it.
  const at = Math.max(0, groups.findIndex((g) => g.id === picked));
  const group = groups[at].id;
  const ideas = group === "ideas";

  const subjects = useMemo(() => [...(history.length ? [{ key: "near", label: tr("Close to what you watched") }] : []), ...SUBJECTS.map((s) => ({ key: s.key, label: groupLabel(s.key) }))], [history.length > 0, lang]);
  const [subjectAt, setSubjectAt] = useState(0);
  const subject = subjects[Math.min(subjectAt, subjects.length - 1)].key;
  const asked = useSubject(api.ideas, active && ideas && subject !== "near", ideas && subject !== "near" ? subject : null);
  const [close, setClose] = useState<Subscription[] | null>(null);
  useEffect(() => {
    if (!active || !ideas || subject !== "near" || close) return;
    let live = true;
    void nearWatched(api, history, new Set(all.map((c) => c.id))).then((l) => live && setClose(l));
    return () => {
      live = false;
    };
  }, [active, ideas, subject, close]);

  const [to, setTo] = useState<ChannelsFocus>({ area: "groups", i: at });
  const ordered = useMemo((): readonly (Subscription & Partial<Channel>)[] => {
    if (ideas) return (subject === "near" ? close : asked) ?? [];
    if (group === "google") return [];
    return sorted(all.filter((c) => group === "all" || (group === "quiet" ? notes.get(c.id)?.quiet : notes.get(c.id)?.group === group.slice(3))), sort, newest, history);
  }, [ideas, subject, close, asked, all, notes, group, sort, newest, history]);
  // New videos come while the remote is among the channels: they keep their places until it leaves them.
  const inside = to.area === "grid";
  const shown = useRef<{ of: string; ids: string[] }>({ of: "", ids: [] });
  const list = useMemo(() => {
    const of = `${group} ${subject} ${sort}`;
    const l = inside && shown.current.of === of ? steady(shown.current.ids, ordered) : ordered;
    shown.current = { of, ids: l.map((c) => c.id) };
    return l;
  }, [ordered, inside, group, subject, sort]);
  const waiting = ideas && (subject === "near" ? !close : asked === undefined);
  const canSort = !ideas && list.length > 1;

  const lens: ChannelsLens = { groups: groups.length, subjects: ideas ? subjects.length : 0, channels: list.length, cols: COLS, group: at, subject: subjectAt };
  const focus: ChannelsFocus =
    to.area === "grid" ? (list.length ? { area: "grid", i: Math.min(to.i, list.length - 1) } : { area: "groups", i: at }) : to.area === "subjects" && !ideas ? { area: "groups", i: at } : to.area === "groups" ? { area: "groups", i: Math.min(to.i, lens.groups - 1) } : to;
  const c = focus.area === "grid" ? list[focus.i] : undefined;

  const { from, to: end } = gridWindow(focus.area === "grid" ? focus.i : 0, list.length, COLS, BELOW);
  useFaces(api, lib, active, list.slice(from, end).filter((x) => !x.avatar && !faces.has(x.id)).map((x) => x.id));

  useOkHold(active && !!c, () => c && channel(c), () => c && channelMenu({ id: c.id, name: c.name }));
  useKeys(active, (key, e) => {
    if (key === "ChannelDown" || key === "Search") return search();
    if (key === "Back") return back();
    if (key === "Enter") {
      if (c || e.repeat) return;
      if (group === "google") return bring();
      if (canSort && focus.area === "groups") return lib.setPrefs({ sort: nextOf(SORTS, sort) });
      key = "Down";
    }
    if (key !== "Left" && key !== "Right" && key !== "Up" && key !== "Down") return false;
    const next = stepChannels(focus, key, lens);
    if (next === "up") return up();
    setTo(next);
    // The group under the remote is the one shown, as on the tabs.
    if (next.area === "groups") setPicked(groups[next.i].id);
    if (next.area === "subjects") setSubjectAt(next.i);
  });

  const followed = useMemo(() => new Set(all.map((x) => x.id)), [all]);
  const linesOf = (x: Subscription & Partial<Channel>): string[] => {
    if (ideas) return [x.subscribers ?? "", followed.has(x.id) ? `✓ ${tr("Followed")}` : ""];
    const v = newest.get(x.id);
    const n = notes.get(x.id);
    return [v?.title ?? "", [v?.at ? ago(v.at) : "", group === "all" && n?.group ? groupLabel(n.group) : "", n?.quiet ? tr("Quiet") : ""].filter(Boolean).join(" · ")];
  };
  const said = c
    ? { title: c.name, meta: [ideas ? (c.subscribers ?? "") : "", ideas && !followed.has(c.id) ? tr("OK shows its videos, a long OK follows it") : tr("OK shows its videos, a long OK its menu")] }
    : ideas
      ? { title: tr("Channels you could follow"), meta: !waiting && !list.length ? (subject === "near" ? tr("Nothing new this time") : tr("YouTube is not answering")) : undefined }
      : group === "google"
        ? { title: tr("Your YouTube subscriptions"), meta: tr("OK brings in the channels your Google account follows") }
        : !all.length
        ? { title: tr("No channels yet"), meta: tr("Ideas has some, or choose this profile's channels in the family manager.") }
        : { title: group === "all" ? tr("Your channels") : groups[at].label, meta: [trn(list.length, "{n} channel", "{n} channels"), group === "quiet" ? tr("still followed, without their new videos") : "", ...(canSort ? [sortName(sort), tr("OK changes the order")] : [])] };
  const gridY = ROWS_Y + LINE_H * (ideas ? 2 : 1);
  return (
    <>
      <InfoPanel x={PAD} y={INFO_Y} w={PAGE_W} {...said} />
      <Tabs x={PAD} y={ROWS_Y} w={PAGE_W} items={groups.map((g) => g.label)} picked={at} focusIndex={active && focus.area === "groups" ? focus.i : -1} />
      {ideas && <Tabs x={PAD} y={ROWS_Y + LINE_H} w={PAGE_W} items={subjects.map((s) => s.label)} picked={subjectAt} focusIndex={active && focus.area === "subjects" ? focus.i : -1} />}
      {waiting && active && <BirdLoader />}
      <Grid
        x={PAD}
        y={gridY}
        w={PAGE_W}
        n={list.length}
        cols={COLS}
        stride={STRIDE}
        below={BELOW}
        at={focus.area === "grid" ? focus.i : 0}
        tile={(i) => {
          const x = list[i];
          return <ChannelCard key={x.id} x={(i % COLS) * (CHANNEL.w + CHANNEL.gap)} y={Math.floor(i / COLS) * STRIDE} name={x.name} face={x.avatar ?? faces.get(x.id)} lines={linesOf(x)} quiet={!ideas && notes.get(x.id)?.quiet} focused={active && focus.area === "grid" && focus.i === i} />;
        }}
      />
    </>
  );
}
