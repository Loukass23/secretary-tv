import { typeLabel } from "@secretary/catalog-kit/src/lib/animeguard.ts";
import { defaultEpisode, episodeLabel, episodesOf, hasAired, seasonsOf } from "@secretary/catalog-kit/src/lib/episodes.ts";
import { hasRatings, titleRatings } from "@secretary/catalog-kit/src/lib/mdblist.ts";
import type { Rating } from "@secretary/mdblist";
import { localeTag, tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useMemo, useState } from "preact/hooks";
import { askLists, onTv } from "../actions.tsx";
import { type CatalogType, details, episodeKey, going, inLibrary, isTitleWatched, markEpisodes, markTitle, mayEdit, type Title, toggleSaved, version, type Video, watchedEpisodes } from "../data.ts";
import { Icon } from "../icons.tsx";
import { inLists } from "../lists-store.ts";
import { back, carriedTitle } from "../nav.ts";
import { current, picked, tvs } from "../remote.ts";
import { useStore } from "../store.ts";
import { metaLine } from "../tiles.tsx";
import { backdropOf, Button, Empty, Line, Picture, posterOf, say, Sheet, Spinner, useLight, usePress } from "../ui.tsx";

const day = (iso?: string) => {
  const t = Date.parse(iso ?? "");
  return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString(localeTag(), { day: "numeric", month: "short", year: "numeric" });
};
const seasonName = (n: number) => (n === 0 ? tr("Specials") : tr("Season {n}", { n }));

function Episode({ v, seen, next, part, onPlay, onMenu }: { v: Video; seen: boolean; next: boolean; part: number; onPlay: () => void; onMenu: () => void }) {
  const press = usePress(onMenu, onMenu);
  const aired = hasAired(v);
  return (
    <li class={`${aired ? "" : "is-later"}${next ? " is-next" : ""}`}>
      <button type="button" class="ep" {...press}>
        <span class="ep-art">
          <Picture src={v.thumbnail} name={String(v.episode)} />
          {seen && <span class="tick"><Icon name="check" size={14} /></span>}
          {part > 0 && <i class="bar"><b style={{ width: `${part * 100}%` }} /></i>}
        </span>
        <span class="ep-text">
          <b>{v.episode}. {v.name}</b>
          <small>{aired ? day(v.released) : tr("Airs {day}", { day: day(v.released) })}</small>
          {v.overview && (seen || next) && <p>{v.overview}</p>}
        </span>
      </button>
      {aired && <Button icon="play" quiet label={tr("Play {episode} on the TV", { episode: episodeLabel(v) })} onClick={onPlay} />}
    </li>
  );
}

export function TitlePage({ type, id }: { type: CatalogType; id: string }) {
  useStore(version);
  useStore(tvs);
  useStore(picked);
  const have = carriedTitle(type, id);
  const [t, setT] = useState<Title | undefined>(have);
  const [state, setState] = useState<"loading" | "done" | "none">("loading");
  const [season, setSeason] = useState<number | null>(null);
  const [menu, setMenu] = useState<Video | "season" | null>(null);
  const [ratings, setRatings] = useState<readonly Rating[]>([]);
  const [whole, setWhole] = useState(false);
  useEffect(() => {
    let live = true;
    details(type, id, have).then(
      (d) => {
        if (!live) return;
        if (d) setT(d);
        setState(d ? "done" : "none");
      },
      () => live && setState("none"),
    );
    return () => {
      live = false;
    };
  }, [type, id]);
  const real = t?.id ?? id;
  useEffect(() => {
    if (state !== "done" || !hasRatings(real)) return;
    let live = true;
    void titleRatings(type, real).then((r) => live && setRatings(r));
    return () => {
      live = false;
    };
  }, [state, real]);
  const art = t && backdropOf(t);
  useLight(art);
  const videos = t?.videos ?? [];
  const seen = watchedEpisodes(real);
  const progress = going().find((e) => e.title.id === real);
  const start = useMemo(() => defaultEpisode(videos, progress?.episode && videos.find((v) => episodeKey(v) === episodeKey(progress.episode!))?.id, Date.now(), seen), [videos, progress?.episode?.id, seen.size]);
  const seasons = useMemo(() => seasonsOf(videos), [videos]);
  const shown = season ?? start?.season ?? seasons[0] ?? 1;
  const list = episodesOf(videos, shown);
  const aired = list.filter((v) => hasAired(v));
  const seasonSeen = aired.length > 0 && aired.every((v) => seen.has(episodeKey(v)));
  const tv = current();
  const film = type === "movie";

  // Not described, and on a child's profile not allowed: nothing of it shows.
  if (!t || (state === "none" && !have)) {
    return (
      <>
        <header class="over"><Button icon="back" label={tr("Back")} onClick={back} /></header>
        {state === "loading" ? <Spinner /> : <Empty title={tr("This title has no page here")} />}
      </>
    );
  }
  const saved = inLibrary(type, real);
  const watched = isTitleWatched(real);
  const playing = film ? undefined : start ?? undefined;
  const resume = progress && progress.posSec > 0;
  const play = playing ? `${resume ? tr("Resume") : tr("Play")} ${episodeLabel(playing)}` : resume ? tr("Resume") : tr("Play");
  const say2 = (on: boolean) => say(on ? tr("Marked as watched") : tr("Marked as not watched"));
  const people = [["director", t.director], ["cast", t.cast?.slice(0, 6)]] as const;
  return (
    <>
      <header class="over"><Button icon="back" label={tr("Back")} onClick={back} /></header>
      <section class="hero is-title">
        <div class="hero-art"><Picture key={art} src={art} name="" eager /></div>
        <div class="hero-text">
          {t.logo ? <h1 class="logo"><img src={t.logo} alt={t.name} referrerpolicy="no-referrer" onError={(e) => (e.currentTarget.replaceWith(t.name))} /></h1> : <h1>{t.name}</h1>}
          <p>{metaLine(t, [tr(typeLabel(type, t))])}</p>
        </div>
      </section>
      <div class="page-pad">
        <div class="do">
          <Button primary icon="play" disabled={Boolean(tv && !tv.here) || (!film && state === "done" && !playing)} onClick={() => void onTv(type, t, true, playing)}>
            {tv ? `${play} · ${tv.name}` : play}
          </Button>
          <div class="do-more">
            <button type="button" aria-pressed={saved} onClick={() => say(toggleSaved(type, t) ? tr("Added to My List") : tr("Removed from My List"))}><Icon name={saved ? "check" : "plus"} /><span>{tr("My List")}</span></button>
            <button type="button" aria-pressed={watched} onClick={() => (markTitle(type, t, !watched), say2(!watched))}><Icon name="eye" /><span>{watched ? tr("Watched") : tr("Mark watched")}</span></button>
            {mayEdit() && <button type="button" aria-pressed={inLists(real).length > 0} onClick={() => askLists.set({ type, title: t })}><Icon name="list" /><span>{tr("Lists")}</span></button>}
            <button type="button" disabled={!tv?.here} aria-label={tr("Open on the TV")} onClick={() => void onTv(type, t, false)}><Icon name="tv" /><span>{tr("On the TV")}</span></button>
          </div>
          {tv && !tv.here && <p class="quiet">{tr("Open Secretary on {tv} to play there.", { tv: tv.name })}</p>}
        </div>
        {ratings.length > 0 && <ul class="ratings">{ratings.map((r) => <li key={r.source}><small>{r.source}</small><b>{r.value}</b></li>)}</ul>}
        {t.description && <button type="button" class={`story${whole ? " is-whole" : ""}`} aria-expanded={whole} onClick={() => setWhole(!whole)}>{t.description}</button>}
        {!!t.genre?.length && <p class="quiet">{t.genre.slice(0, 4).join(" · ")}</p>}
        {state === "loading" && <Spinner />}
        {!film && seasons.length > 0 && (
          <section class="eps">
            <header>
              {seasons.length > 1 ? (
                <label class="pick">
                  <span class="sr">{tr("Season")}</span>
                  <select value={shown} onChange={(e) => setSeason(Number(e.currentTarget.value))}>{seasons.map((s) => <option key={s} value={s}>{seasonName(s)}</option>)}</select>
                  <Icon name="down" size={18} />
                </label>
              ) : <h2>{seasonName(seasons[0])}</h2>}
              <Button icon="more" quiet label={tr("More")} onClick={() => setMenu("season")} />
            </header>
            <ol>
              {list.map((v) => {
                const here = progress?.episode && episodeKey(progress.episode) === episodeKey(v) && progress.durSec > 0;
                return <Episode key={v.id} v={v} seen={seen.has(episodeKey(v))} next={v.id === start?.id} part={here ? progress!.posSec / progress!.durSec : 0} onPlay={() => void onTv(type, t, true, v)} onMenu={() => setMenu(v)} />;
              })}
            </ol>
          </section>
        )}
        {people.map(([what, names]) => names?.length ? <p class="people" key={what}><small>{what === "director" ? tr("Directed by") : tr("With")}</small>{names.join(", ")}</p> : null)}
      </div>
      {menu === "season" && (
        <Sheet title={seasonName(shown)} sub={t.name} onClose={() => setMenu(null)}>
          <Line icon="eye" title={seasonSeen ? tr("Mark the season as not watched") : tr("Mark the season as watched")} disabled={!aired.length} onClick={() => (setMenu(null), markEpisodes(type, t, aired, !seasonSeen), say2(!seasonSeen))} />
        </Sheet>
      )}
      {menu && menu !== "season" && (
        <Sheet title={menu.name || episodeLabel(menu)} sub={`${t.name} · ${episodeLabel(menu)}`} art={menu.thumbnail ?? posterOf(t)} onClose={() => setMenu(null)}>
          {menu.overview && <p class="story is-whole">{menu.overview}</p>}
          {tv && hasAired(menu) && <Line icon="play" title={tr("Play on {tv}", { tv: tv.name })} disabled={!tv.here} sub={tv.here ? undefined : tr("Secretary is not open there")} onClick={() => (setMenu(null), void onTv(type, t, true, menu))} />}
          <Line icon="eye" title={seen.has(episodeKey(menu)) ? tr("Mark as not watched") : tr("Mark as watched")} onClick={() => { const on = !seen.has(episodeKey(menu)); setMenu(null); markEpisodes(type, t, [menu], on); say2(on); }} />
        </Sheet>
      )}
    </>
  );
}
