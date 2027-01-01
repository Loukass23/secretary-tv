// Secretary's one search (screens 6 and 14 of the 2026-11-24 review), opened from the header's search button, the
// remote's Search key and CH-, from the home screen and from inside the catalog alike. The shared header on top; a
// compact keyboard in a glass panel on the right; the results fill the rest and follow the typing (live-search.ts:
// throttled, stale answers dropped). Only the result rows around focus are rendered. Below the keys, a code lets the
// phone app type into the field (keyboard.tsx).
import { tr, trn, useKeys } from "@secretary/tv-kit";
import { Header, type HeaderButton, type HeaderPerson, InfoPanel, ListCard, POSTER, PosterTile, Scroller } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ratingLabel } from "@secretary/catalog-kit/src/lib/cinemeta.ts";
import { PHONE_URL } from "./config.ts";
import { badgeFor, posterUrl, type SearchResult } from "./apps.ts";
import { HEADER_ORDER } from "./home.tsx";
import { parseWatchIntent } from "@secretary/assistant";
import { liveSearch, type LiveSearchState } from "@secretary/assistant/src/live-search.ts";
import { HEADER_PROFILE, HEADER_SEARCH } from "./nest-nav.ts";
import { PANEL, SearchKeyboard, useTyping } from "./keyboard.tsx";
import { recentSearches } from "@secretary/catalog-kit/src/lib/recent-searches.ts";
import { backFrom, clamp, keyAt, RESULT_COLS, type SearchFocus, type SearchLens, START, step, typeKey } from "./search-nav.ts";

const PAD = 80;
/** The results, left of the panel. */
const GRID = { x: PAD, y: 270, w: PANEL.x - PAD - 60 } as const;
const ROW_STRIDE = POSTER.h + POSTER.gap;
const COL_STRIDE = POSTER.w + POSTER.gap;
const RECENT = { y: 278, w: 680, h: 80, stride: 94 } as const;

const RECENT_SEARCHES = recentSearches("sectv:recent-searches:v1");
const SEARCH_BUTTON = HEADER_ORDER.indexOf(HEADER_SEARCH);

export interface SearchScreenProps {
  time: string;
  person: HeaderPerson;
  /** The home screen's header buttons (home.tsx headerButtons), in their order. */
  buttons: readonly HeaderButton[];
  /** One search request; abort it when `signal` fires. */
  find(query: string, signal: AbortSignal): Promise<readonly SearchResult[]>;
  initialQuery?: string;
  /** Opened with the microphone key: it listens at once. */
  voice?: boolean;
  /** Each change of the typed text, so the next visit opens on it. */
  onQuery?(text: string): void;
  /** OK on a result. */
  onOpen(hit: SearchResult): void;
  /** OK on a header item other than search, as nest-nav numbers them. */
  onHeader(i: number): void;
  /** Back (one press, whatever is typed), and CH+. */
  onClose(): void;
}

/** "Mets Pat Patrouille" searches for Pat Patrouille; what names no title is searched as it was said. */
const titleSaid = (said: string) => (parseWatchIntent(said)?.term ?? said).replace(/[.?!]+$/, "").trim();

const EMPTY: LiveSearchState<SearchResult> = { query: "", results: [], answered: "", searching: false, failed: false };

export function SearchScreen({ time, person, buttons, find, initialQuery = "", voice = false, onQuery, onOpen, onHeader, onClose }: SearchScreenProps) {
  // Done on the phone: on to what was found.
  const toResults = useRef(() => {});
  // In English: the phone has its own words for what a field is for (tv-kit typing.ts).
  // All said: on to what was found, once it is there.
  const [going, setGoing] = useState(false);
  const { text, setText, ime, mic, speak } = useTyping(initialQuery, "Search films, shows and anime", true, () => toResults.current(), {
    said: () => setGoing(true),
    words: titleSaid,
  });
  useEffect(() => void (voice && speak()), []);
  const [found, setFound] = useState<LiveSearchState<SearchResult>>(EMPTY);
  const [focus, setFocus] = useState<SearchFocus>(START);
  const [recent, setRecent] = useState<string[]>(RECENT_SEARCHES.load);
  const lastKey = useRef({ row: 0, col: 0 });
  const lastResult = useRef(0);
  if (focus.area === "keys") lastKey.current = { row: focus.row, col: focus.col };
  if (focus.area === "results") lastResult.current = focus.i;

  const findRef = useRef(find);
  findRef.current = find;
  const onQueryRef = useRef(onQuery);
  onQueryRef.current = onQuery;
  const search = useMemo(() => liveSearch<SearchResult>({ find: (q, s) => findRef.current(q, s), onChange: setFound }), []);
  useEffect(() => () => search.dispose(), []);
  useEffect(() => {
    search.set(text);
    onQueryRef.current?.(text);
  }, [text]);

  const showRecent = !text.trim() && recent.length > 0;
  const results = text.trim() ? found.results : [];
  toResults.current = () => results.length > 0 && setFocus({ area: "results", i: 0 });
  useEffect(() => {
    if (!going || found.searching || found.answered !== text.trim()) return;
    setGoing(false);
    toResults.current();
  }, [going, found, text]);
  const lens: SearchLens = {
    results: results.length,
    recent: showRecent ? recent.length + 1 : 0,
    buttons: buttons.length,
    home: SEARCH_BUTTON,
    lastKey: lastKey.current,
    lastResult: lastResult.current,
  };
  useEffect(() => {
    const next = clamp(focus, lens);
    if (next !== focus) setFocus(next);
  }, [lens.results, lens.recent]);

  const remember = (term: string) => setRecent((list) => RECENT_SEARCHES.add(list, term));

  useKeys(true, (key) => {
    // Back to the remote: the results wait for nobody any more.
    setGoing(false);
    if (key === "ChannelUp") return void onClose();
    if (key === "ChannelDown" || key === "Search") return void setFocus({ area: "keys", ...lastKey.current });
    if (key === "SearchVoice") return void speak();
    if (key === "Back") {
      if (backFrom(focus) === "keys") return void setFocus({ area: "keys", ...lastKey.current });
      return void onClose();
    }
    if (key === "Enter") {
      if (focus.area === "header") {
        if (focus.i === SEARCH_BUTTON) return void setFocus({ area: "keys", ...lastKey.current });
        return void onHeader(focus.i < 0 ? HEADER_PROFILE : HEADER_ORDER[focus.i]);
      }
      const k = keyAt(focus);
      if (k) return void setText((t) => typeKey(t, k));
      if (focus.area === "recent") {
        if (focus.i < recent.length) {
          const term = recent[focus.i];
          remember(term);
          setText(term);
          return void setFocus({ area: "keys", ...lastKey.current });
        }
        setRecent(RECENT_SEARCHES.clear());
        return void setFocus(START);
      }
      if (focus.area === "results") {
        const hit = results[focus.i];
        if (!hit) return;
        remember(text);
        return void onOpen(hit);
      }
      return;
    }
    if (key === "Left" || key === "Right" || key === "Up" || key === "Down") {
      const next = step(focus, key, lens);
      if (next !== focus) setFocus(next);
      return;
    }
    return false;
  });

  const q = text.trim();
  const focused = focus.area === "results" ? results[focus.i] : undefined;
  const caption = captionFor(q, found, results.length, showRecent, focused, PHONE_URL !== "");

  // The grid scrolls a row at a time, keeping the focused row in view, and draws only the rows around it.
  const atRow = Math.floor((focus.area === "results" ? focus.i : lastResult.current) / RESULT_COLS);
  const offset = Math.max(0, atRow - 1) * ROW_STRIDE;
  const fromRow = Math.max(0, atRow - 2);
  const toRow = atRow + 3;
  const shown = results.slice(fromRow * RESULT_COLS, toRow * RESULT_COLS);

  return (
    <>
      <Header
        time={time}
        person={person}
        buttons={buttons.map((b, k) => (k === SEARCH_BUTTON ? { ...b, badge: true } : b))}
        focus={focus.area === "header" ? (focus.i < 0 ? "person" : focus.i) : null}
      />

      <InfoPanel x={PAD} y={150} w={GRID.w} kicker={caption.kicker} title={caption.title} meta={caption.meta} lines={1} />

      {showRecent &&
        [...recent, tr("Clear recent searches")].map((term, i) => (
          <ListCard
            key={`${i}:${term}`}
            x={PAD}
            y={RECENT.y + i * RECENT.stride}
            w={RECENT.w}
            h={RECENT.h}
            frost={false}
            class={i === recent.length ? "nest-recent-clear" : undefined}
            title={term}
            focused={focus.area === "recent" && focus.i === i}
          />
        ))}

      {results.length > 0 && (
        <Scroller x={GRID.x} y={GRID.y} w={GRID.w} h={1080 - GRID.y - 30} axis="y" offset={offset}>
          {shown.map((hit, k) => {
            const i = fromRow * RESULT_COLS + k;
            return (
              <PosterTile
                key={`${hit.type}:${hit.title.id}`}
                x={(i % RESULT_COLS) * COL_STRIDE}
                y={Math.floor(i / RESULT_COLS) * ROW_STRIDE}
                src={posterUrl(hit.title)}
                badge={badgeFor(hit)}
                focused={focus.area === "results" && focus.i === i}
              />
            );
          })}
        </Scroller>
      )}

      <SearchKeyboard text={text} ime={ime} mic={mic} hint={tr("Type a title")} focus={focus} />
    </>
  );
}

const KIND = { movie: "Film", series: "Show", anime: "Anime" } as const;

function captionFor(
  q: string,
  found: LiveSearchState<SearchResult>,
  count: number,
  showRecent: boolean,
  focused: SearchResult | undefined,
  phone = false,
): { kicker: string; title: string; meta?: string[] } {
  if (!q) {
    return showRecent
      ? { kicker: tr("Recent searches"), title: tr("Search films, shows and anime") }
      : { kicker: tr("Search"), title: tr("Search films, shows and anime"), meta: [phone ? tr("Type on the keyboard, or on your phone") : tr("Type on the keyboard")] };
  }
  if (q.length < 2) return { kicker: tr("Search"), title: tr("Keep typing…") };
  if (count > 0) {
    const said = trn(count, "{n} result", "{n} results");
    const kicker = found.searching ? tr("{results} · updating", { results: said }) : said;
    if (focused) return { kicker, title: focused.title.name, meta: [tr(KIND[focused.type]), focused.title.year ?? "", ratingLabel(focused.title.rating)] };
    return { kicker, title: tr("Results for “{query}”", { query: found.answered }) };
  }
  if (found.searching) return { kicker: tr("Searching…"), title: tr("“{query}”", { query: q }) };
  if (found.failed) return { kicker: tr("Search"), title: tr("Search is not answering"), meta: [tr("Check the TV's internet connection, then type again")] };
  return { kicker: tr("No results"), title: tr("Nothing found for “{query}”", { query: q }) };
}
