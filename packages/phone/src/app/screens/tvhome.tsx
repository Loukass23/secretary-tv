// The cards of the TV's home, put in order and taken off from the phone (docs/phone.md, "The TV's home").
import { findFolder, loadNuvioCollections } from "@secretary/catalog-kit/src/lib/nuviocollections.ts";
import { tr, trn } from "@secretary/tv-kit/src/i18n.ts";
import { isManaged, type Raw, rawId } from "../collections.ts";
import { edits, homeCards, mayEdit, tvHome, version } from "../data.ts";
import { setCard, setOrder } from "../home-store.ts";
import { Icon, type IconName } from "../icons.tsx";
import { useStore } from "../store.ts";
import { DragList, Empty, Picture } from "../ui.tsx";
import { Bar, SaveMark, SaveNote } from "./collections.tsx";

/** The TV's own cards: their names here and what is on them. */
const OWN: Record<string, { icon: IconName; name: () => string; sub?: () => string }> = {
  continue: { icon: "play", name: () => tr("Continue watching"), sub: () => tr("Everything left halfway") },
  weather: { icon: "weather", name: () => tr("Weather") },
  calendar: { icon: "days", name: () => tr("Calendar") },
  recent: { icon: "clock", name: () => tr("Recent"), sub: () => tr("The assistant's last answers") },
  cinema: { icon: "film", name: () => tr("Cinema") },
  shows: { icon: "tv", name: () => tr("Shows") },
  anime: { icon: "spark", name: () => tr("Anime") },
  youtube: { icon: "video", name: () => "YouTube" },
  home: { icon: "lights", name: () => tr("Lights"), sub: () => tr("With SmartThings on the TV") },
  reminders: { icon: "bell", name: () => tr("Reminders") },
  apps: { icon: "apps", name: () => tr("Apps") },
};

export function TvHomePage() {
  useStore(version);
  useStore(homeCards.shown);
  if (!mayEdit()) return <><Bar title={tr("TV home")} /><Empty title={tr("Not on a child's profile")}><p>{tr("The family manager arranges a child's profile.")}</p></Empty></>;
  const all = loadNuvioCollections();
  const rows = tvHome();
  // A copy has the name of the manager's: which is which.
  const mine = new Set((edits.shown.get() ?? []).filter((c): c is Raw => rawId(c) !== "").filter((c) => !isManaged(c)).map(rawId));
  return (
    <>
      <Bar title={tr("TV home")}><SaveMark store={homeCards} /></Bar>
      <div class="page-pad">
        <p class="quiet">{tr("The cards from left to right, on every TV this profile uses. The assistant always comes first.")}</p>
        <SaveNote store={homeCards} />
        <DragList
          label={tr("Cards")}
          rows={rows.map((r) => {
            const own = OWN[r.key];
            const c = own ? undefined : all.find((x) => `nuvio:${x.id}` === r.key);
            const cover = c?.folders.find((f) => f.coverImageUrl);
            const name = own ? own.name() : r.label;
            return {
              key: r.key, name,
              node: (
                <button type="button" class={`line${r.on ? "" : " is-away"}`} role="switch" aria-checked={r.on} onClick={() => homeCards.change(setCard(r.key, !r.on))}>
                  {own ? <span class="thumb is-icon"><Icon name={own.icon} size={22} /></span> : <span class="thumb"><Picture src={cover && c && findFolder(all, c.id, cover.id)?.folder.coverImageUrl} name={c?.folders[0]?.coverEmoji ?? ""} /></span>}
                  <span class="line-text">
                    <b>{name}</b>
                    {(own ? own.sub : c) && <small>{own ? own.sub!() : [trn(c!.folders.length, "{n} folder", "{n} folders"), mine.has(c!.id) && tr("yours")].filter(Boolean).join(" · ")}</small>}
                  </span>
                  <i class="switch" />
                </button>
              ),
            };
          })}
          onOrder={(keys) => homeCards.change(setOrder(keys))}
        />
      </div>
    </>
  );
}
