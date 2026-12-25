import { episodeLabel } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useMemo, useState } from "preact/hooks";
import { onTv } from "../actions.tsx";
import { type CatalogType, collections, going, kidsMode, kinds, known, offline, refresh, rows, saved, tickedIds, type Title, type UnifiedResumeEntry, version } from "../data.ts";
import { Icon } from "../icons.tsx";
import { go, goTab, openTitle } from "../nav.ts";
import { current, picked, tvs } from "../remote.ts";
import { me } from "../session.ts";
import { useStore } from "../store.ts";
import { FolderTile, GoingTile, ListRow, metaLine, Poster, Row, useFilled } from "../tiles.tsx";
import { Avatar, backdropOf, Button, Empty, Picture, Segmented, Spinner, useLight } from "../ui.tsx";
import { images } from "./profiles.tsx";

const KIND: Record<CatalogType, () => string> = { movie: () => tr("Films"), series: () => tr("Shows"), anime: () => tr("Anime") };

/** The TV at the top right: which one, and whether Secretary is open on it. */
function TvChip() {
  useStore(tvs);
  useStore(picked);
  const tv = current();
  return (
    <button type="button" class={`chip${tv?.here ? " is-here" : ""}`} onClick={() => goTab("tv")}>
      {tv ? <i /> : <Icon name="tv" size={18} />}
      <span>{tv ? tv.name : tr("Connect a TV")}</span>
    </button>
  );
}

/** The first thing in progress, else the last one saved, over its artwork. */
function Hero({ kind, on }: { kind?: CatalogType; on: boolean }) {
  const e = going(kind)[0];
  const it = e ?? saved(kind)[0];
  return it ? <HeroTitle key={it.title.id} type={it.type} title={it.title} e={e} on={on} /> : <div class="hero is-bare" />;
}

function HeroTitle({ type, title, e, on }: { type: CatalogType; title: Title; e?: UnifiedResumeEntry; on: boolean }) {
  const it = { type, title: useFilled(type, title) };
  const src = backdropOf(it.title);
  useLight(src, on);
  useStore(tvs);
  const tv = current();
  const part = e && e.durSec > 0 ? Math.min(1, e.posSec / e.durSec) : 0;
  return (
    <section class="hero">
      <div class="hero-art"><Picture key={src} src={src} name="" eager /></div>
      <div class="hero-text">
        <small class="kicker">{e ? tr("Continue watching") : tr("My List")}</small>
        <h1>{it.title.name}</h1>
        <p>{e?.episode ? [episodeLabel(e.episode), e.episode.name].filter(Boolean).join(" · ") : metaLine(it.title)}</p>
        {part > 0 && <i class="bar"><b style={{ width: `${part * 100}%` }} /></i>}
        <div class="hero-do">
          {tv && <Button primary icon="play" disabled={!tv.here} onClick={() => void onTv(it.type, it.title, true, e?.episode)}>{e ? tr("Resume on the TV") : tr("Play on the TV")}</Button>}
          <Button primary={!tv} onClick={() => openTitle(it.type, it.title)}>{tr("Details")}</Button>
        </div>
      </div>
    </section>
  );
}

export function Home({ on }: { on: boolean }) {
  const v = useStore(version);
  const off = useStore(offline);
  const pictures = useStore(images);
  const [kind, setKind] = useState<CatalogType | "all">("all");
  const kids = kidsMode();
  const p = me();
  const of = kind === "all" ? undefined : kind;
  const data = useMemo(() => ({ going: going(of), saved: saved(of), collections: collections(of), ticked: tickedIds(), kinds: kinds() }), [v, of]);
  if (!known()) {
    return off ? (
      <Empty title={tr("Nuvio does not answer")}>
        <p>{tr("Check the phone's connection.")}</p>
        <Button primary onClick={() => void refresh()}>{tr("Try again")}</Button>
      </Empty>
    ) : <Spinner />;
  }
  const more = data.going.slice(1);
  return (
    <>
      <header class="top">
        <button type="button" class="top-me" onClick={() => go("#/profiles")} aria-label={tr("Switch profile")}>
          <Avatar name={p?.name ?? "?"} color={p?.color} img={p && (p.avatarUrl ?? (p.avatarId ? pictures.get(p.avatarId) : undefined))} size={38} />
        </button>
        <TvChip />
      </header>
      <Hero kind={of} on={on} />
      {!kids && data.kinds.length > 1 && (
        <div class="stick">
          <Segmented label={tr("What to show")} value={kind} onPick={setKind} items={[{ id: "all", label: tr("For you") }, ...data.kinds.map((k) => ({ id: k, label: KIND[k]() }))]} />
        </div>
      )}
      {off && <p class="quiet pad">{tr("No connection: this is what the phone last knew.")}</p>}
      {more.length > 0 && <Row title={tr("Continue watching")}>{more.map((e) => <GoingTile key={e.title.id} entry={e} />)}</Row>}
      {data.saved.length > 0 && <Row title={tr("My List")}>{data.saved.slice(0, 40).map((e) => <Poster key={e.title.id} type={e.type} title={e.title} ticked={data.ticked.has(e.title.id)} />)}</Row>}
      {data.collections.map((c) => (
        <Row key={c.id} title={c.title}>{c.folders.map((f) => <FolderTile key={f.id} collection={c} folder={f} />)}</Row>
      ))}
      {of ? rows(of).map((r) => <ListRow key={`${r.kind}:${r.id}`} def={r} title={tr(r.title)} />) : !kids && data.kinds.map((k) => {
        // One list of each kind here; the rest are behind its name above.
        const first = rows(k)[0];
        return first && <ListRow key={k} def={first} title={`${KIND[k]()} · ${tr(first.title)}`} />;
      })}
      {kids && !data.collections.length && !data.going.length && !data.saved.length && <Empty title={tr("Nothing here yet.")}><p>{tr("A child's profile shows only the lists the family manager gave it.")}</p></Empty>}
    </>
  );
}
