// The group of a channel: those there are, some by name, or one typed on Secretary's keyboard.
import { tr, useKeys, useLanguage } from "@secretary/tv-kit";
import { InfoPanel, ListCard, Scroller } from "@secretary/tv-kit/src/glass/index.ts";
import type { Subscription } from "@secretary/youtube";
import { useMemo, useRef, useState } from "preact/hooks";
import { SearchKeyboard, useTyping } from "../keyboard.tsx";
import { usePanelHeader } from "../panel-header.tsx";
import { clamp, keyAt, type SearchFocus, type SearchLens, step, typeKey } from "../search-nav.ts";
import { groupLabel, groupNamed, groupsIn, READY_GROUPS } from "./channel-lists.ts";
import { PAD, type ScreenProps } from "./parts.tsx";

const LIST = { y: 312, w: 760, h: 76, stride: 90 } as const;

export function GroupScreen({ active, lib, header, back, flash, of }: ScreenProps & { of: Subscription; flash(m: string): void }) {
  useLanguage();
  const ph = usePanelHeader(header, -1);
  const now = useMemo(() => lib.notes().get(of.id)?.group ?? "", []);
  const used = useMemo(() => groupsIn(lib.channels(), lib.notes()), []);
  // Done on the phone: on to the line that makes the group.
  const { text, setText, ime, mic, speak } = useTyping("", "A new group", active, () => setFocus({ area: "recent", i: 0 }));
  const typed = groupNamed(text, used);
  // What is typed comes first; before that, no group, the ones in use, then some more by name.
  const names = typed ? [typed, ...used.filter((g) => g !== typed)] : ["", ...used, ...READY_GROUPS.filter((g) => !used.includes(g))];
  const lastKey = useRef({ row: 0, col: 0 });
  const [picked, setFocus] = useState<SearchFocus>({ area: "recent", i: Math.max(0, names.indexOf(now)) });
  if (picked.area === "keys") lastKey.current = { row: picked.row, col: picked.col };
  const lens: SearchLens = { results: 0, recent: names.length, buttons: 0, home: 0, lastKey: lastKey.current, lastResult: 0 };
  const focus = clamp(picked, lens);
  const at = focus.area === "recent" ? focus.i : 0;
  const mine = active && ph.head === null;

  useKeys(active, (key, e) => {
    if (ph.key(key)) return;
    if (key === "Back") return back();
    if (key === "SearchVoice") return speak();
    if (key === "Enter") {
      const k = keyAt(focus);
      if (k) return setText((t) => typeKey(t, k));
      // The OK that opened it is still held.
      if (e.repeat || focus.area !== "recent") return;
      const g = names[focus.i];
      lib.setGroup(of.id, g);
      flash(g ? tr("{name} is in {group}", { name: of.name, group: groupLabel(g) }) : tr("{name} is in no group", { name: of.name }));
      return back();
    }
    if (key !== "Left" && key !== "Right" && key !== "Up" && key !== "Down") return false;
    const next = step(focus, key, lens);
    if (next.area === "header") ph.enter();
    else setFocus(next);
  });
  return (
    <>
      {ph.view}
      <InfoPanel x={PAD} y={150} w={1200} kicker={tr("Group")} title={of.name} meta={typed ? tr("OK on the first line makes the group") : tr("Pick a group, or type a new one")} />
      <Scroller x={PAD} y={LIST.y} w={LIST.w} h={1080 - LIST.y - 20} axis="y" offset={Math.max(0, at - 5) * LIST.stride}>
        {names.map((g, i) => (
          <ListCard key={g || "none"} x={0} y={i * LIST.stride} w={LIST.w} h={LIST.h} frost={false} class="yt-group" title={g ? groupLabel(g) : tr("No group")} meta={g === now ? "✓" : undefined} focused={mine && focus.area === "recent" && focus.i === i} />
        ))}
      </Scroller>
      <SearchKeyboard text={text} ime={ime} mic={mic} hint={tr("A new group")} focus={mine ? focus : { area: "header", i: 0 }} />
    </>
  );
}
