import { rowView, tr, useKeys, useLanguage } from "@secretary/tv-kit";
import { ButtonRow, Glass, GlassRoot, Kicker, MediaTile, Progress, Segmented } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useMemo, useState } from "preact/hooks";
import { backgroundUrl, posterUrl, ratingLabel } from "../lib/cinemeta.ts";
import {
  type SagaDef,
  computeSagaView,
  formatRemainingRuntime,
  isSagaPinned,
  sagaWords,
  type TimelineOrderMode,
  togglePinSaga,
} from "../lib/sagas.ts";
import { loadWatchedIds, toggleTitleWatched } from "../lib/resume.ts";
import type { ClockFormat } from "../lib/settings.ts";
import type { CatalogType, Title } from "../lib/types.ts";
import { HeroLayers, useBase, useHeroArt } from "./art.tsx";
import "./timeline.css";

const PAD = 80;
const STEP_W = 200;
const STEP_H = 300;
const STEP_STRIDE = STEP_W + 50;
/** The numbered dots sit above the posters, on the line that joins the steps. */
const BUBBLE_H = 64;
const STEPS_Y = 250;
const SEG = { x: 1040, y: 52, w: 560, h: 68 };
const WHY = { x: PAD, y: 702, w: 1120, h: 330 };
const ABOUT = { x: 1230, y: 702, w: 610, h: 330 };

function formatClock(fmt: ClockFormat): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: fmt === "12h",
  });
}

interface Props {
  collection: SagaDef;
  active: boolean;
  clockFormat?: ClockFormat;
  initialFocusTitleId?: string;
  onOpenTitle(type: CatalogType, title: Title, autoPlay?: boolean): void;
  onStateChange(): void;
  onBack(): void;
}

export function SagaTimeline({
  collection,
  active,
  clockFormat = "24h",
  initialFocusTitleId,
  onOpenTitle,
  onStateChange,
  onBack,
}: Props) {
  const [orderMode, setOrderMode] = useState<TimelineOrderMode>("chronological");
  const [watchedIds, setWatchedIds] = useState<string[]>(() => loadWatchedIds());
  const [pinned, setPinned] = useState<boolean>(() =>
    isSagaPinned(collection.type, collection.id),
  );
  const [clockText, setClockText] = useState(() => formatClock(clockFormat));

  const lang = useLanguage();
  const say = sagaWords(collection);
  const view = useMemo(
    () => computeSagaView(collection, orderMode, watchedIds),
    [collection, orderMode, watchedIds, lang],
  );

  // Focus zones:
  // zone "steps" (default): navigating Left/Right across timeline steps
  // zone "order": top-right segmented pill bar (0 = Chronological, 1 = Release)
  // zone "actions": bottom .porque action pills (0 = Play Step, 1 = Open Details, 2 = Toggle Watched, 3 = Pin to Discover)
  const [zone, setZone] = useState<"order" | "steps" | "actions">("steps");
  const [stepIdx, setStepIdx] = useState<number>(() => {
    if (initialFocusTitleId) {
      const idx = view.steps.findIndex((s) => s.id === initialFocusTitleId);
      if (idx >= 0) return idx;
    }
    return view.nextStepIndex;
  });
  const [orderCol, setOrderCol] = useState<number>(0);
  const [actionCol, setActionCol] = useState<number>(0);

  useEffect(() => {
    setClockText(formatClock(clockFormat));
    const t = setInterval(() => setClockText(formatClock(clockFormat)), 30_000);
    return () => clearInterval(t);
  }, [clockFormat]);

  // Refresh watched state when view becomes active again (e.g. returning from Detail/Player).
  useEffect(() => {
    if (!active) return;
    setWatchedIds(loadWatchedIds());
    setPinned(isSagaPinned(collection.type, collection.id));
  }, [active, collection.id, collection.type]);

  // Clamp stepIdx if collection changes.
  useEffect(() => {
    if (stepIdx >= view.steps.length) {
      setStepIdx(Math.max(0, view.steps.length - 1));
    }
  }, [view.steps.length, stepIdx]);

  const focusedStep = view.steps[stepIdx] ?? view.steps[0];
  const base = useBase(collection.type);
  // The focused step's art becomes the backdrop once focus rests on it.
  const hero = useHeroArt(focusedStep?.id, focusedStep ? backgroundUrl(focusedStep.titleObj) : undefined, active);

  const handleToggleWatched = () => {
    if (!focusedStep) return;
    toggleTitleWatched(focusedStep.id, collection.type);
    setWatchedIds(loadWatchedIds());
    onStateChange();
  };

  const handleTogglePin = () => {
    const next = togglePinSaga(collection.type, collection.id);
    setPinned(next);
    onStateChange();
  };

  const switchOrder = (mode: TimelineOrderMode) => {
    const currentId = focusedStep?.id;
    setOrderMode(mode);
    setOrderCol(mode === "chronological" ? 0 : 1);
    if (currentId) {
      const recomputed = computeSagaView(collection, mode, watchedIds);
      const nextIdx = recomputed.steps.findIndex((s) => s.id === currentId);
      if (nextIdx >= 0) setStepIdx(nextIdx);
    }
  };

  useKeys(active, (key) => {
    if (key === "Back") {
      onBack();
      return;
    }

    if (zone === "order") {
      if (key === "Down") {
        setZone("steps");
        return;
      }
      if (key === "Left") {
        switchOrder("chronological");
        return;
      }
      if (key === "Right") {
        switchOrder("release");
        return;
      }
      if (key === "Enter") {
        switchOrder(orderCol === 0 ? "chronological" : "release");
        setZone("steps");
        return;
      }
      return false;
    }

    if (zone === "steps") {
      if (key === "Left") {
        setStepIdx((i) => Math.max(0, i - 1));
        return;
      }
      if (key === "Right") {
        setStepIdx((i) => Math.min(view.steps.length - 1, i + 1));
        return;
      }
      if (key === "Up") {
        setOrderCol(orderMode === "chronological" ? 0 : 1);
        setZone("order");
        return;
      }
      if (key === "Down") {
        setActionCol(0);
        setZone("actions");
        return;
      }
      if (key === "Enter") {
        if (focusedStep) {
          onOpenTitle(focusedStep.catalogType, focusedStep.titleObj, false);
        }
        return;
      }
      return false;
    }

    // zone === "actions"
    if (key === "Up") {
      setZone("steps");
      return;
    }
    if (key === "Left") {
      setActionCol((c) => Math.max(0, c - 1));
      return;
    }
    if (key === "Right") {
      setActionCol((c) => Math.min(3, c + 1));
      return;
    }
    if (key === "Enter") {
      if (!focusedStep) return;
      if (actionCol === 0) {
        onOpenTitle(focusedStep.catalogType, focusedStep.titleObj, true);
      } else if (actionCol === 1) {
        onOpenTitle(focusedStep.catalogType, focusedStep.titleObj, false);
      } else if (actionCol === 2) {
        handleToggleWatched();
      } else if (actionCol === 3) {
        handleTogglePin();
      }
      return;
    }
    return false;
  });

  const { shift, from, to } = rowView(stepIdx, view.steps.length, STEP_STRIDE, STEP_W, 1920 - 2 * PAD, PAD);

  // The line through the step numbers: filled up to the next unwatched step, or all the way when done.
  const totalTrackWidth = Math.max(1, (view.steps.length - 1) * STEP_STRIDE);
  const completedIdx = view.watchedCount >= view.totalCount ? view.steps.length - 1 : view.nextStepIndex;
  const filledTrackWidth = Math.min(totalTrackWidth, Math.max(0, completedIdx * STEP_STRIDE));
  const actions = focusedStep
    ? [
        `▶ ${tr("Play step {n}", { n: focusedStep.stepNumber })}`,
        tr("Title details"),
        focusedStep.watched ? tr("✓ Watched") : tr("Mark watched"),
        pinned ? tr("★ Pinned to Discover") : tr("☆ Pin to Discover"),
      ]
    : [];

  return (
    <div class="timeline-glass" style={active ? undefined : "display:none"}>
      <GlassRoot mode="fake" wallpaper={base.backdrop?.wallpaper} frost={hero.frost ?? base.backdrop?.frost} class="tl">
        <HeroLayers hero={hero} shade={base.shade} />

        <div class="tl-head" style={{ left: `${PAD}px`, top: "44px" }}>
          <Kicker>
            {say(collection.kicker)} · {orderMode === "chronological" ? tr("story order") : tr("release order")}
          </Kicker>
          <h1>{say(collection.title)}</h1>
          <p>{say(collection.subtitle)}</p>
        </div>
        <Segmented
          {...SEG}
          items={[tr("Story order · 1–{n}", { n: view.totalCount }), tr("Release · {years}", { years: view.yearSpan })]}
          picked={orderMode === "chronological" ? 0 : 1}
          focusIndex={zone === "order" ? orderCol : -1}
        />
        <div class="tl-clock">{clockText}</div>

        <div class="sg-clip" style={{ left: "0px", top: `${STEPS_Y - 20}px`, width: "1920px", height: "470px" }}>
          <div class="sg-scroll" style={{ transform: `translate3d(${PAD - shift}px,20px,0)` }}>
            {view.steps.length > 1 && (
              <>
                <i class="tl-line" style={{ left: `${STEP_W / 2}px`, width: `${totalTrackWidth}px` }} />
                <i class="tl-line is-done" style={{ left: `${STEP_W / 2}px`, width: `${filledTrackWidth}px` }} />
              </>
            )}
            {view.steps.slice(from, to).map((step, k) => {
              const idx = from + k;
              const state = step.watched ? " is-watched" : step.isNext ? " is-next" : "";
              return (
                <div key={step.id} class={`tl-step${state}`} style={{ left: `${idx * STEP_STRIDE}px` }}>
                  <span class="tl-dot">{step.watched ? "✓" : step.stepNumber}</span>
                  <MediaTile
                    x={0}
                    y={BUBBLE_H}
                    w={STEP_W}
                    h={STEP_H}
                    src={posterUrl(step.titleObj)}
                    badge={step.isNext ? tr("Next") : undefined}
                    focused={zone === "steps" && idx === stepIdx}
                  />
                  <b>{step.name}</b>
                  <small>
                    {step.year} · {step.runtimeMin >= 180 && step.catalogType !== "movie" ? tr("Show") : tr("{n}m", { n: step.runtimeMin })}
                  </small>
                </div>
              );
            })}
          </div>
        </div>

        {focusedStep && (
          <>
            <Glass {...WHY} class="tl-why">
              <Kicker>
                {tr("Step {n} of {all}", { n: focusedStep.stepNumber, all: view.totalCount })} · {focusedStep.eraLabel}
                {focusedStep.isNext ? ` · ${tr("up next")}` : focusedStep.watched ? ` · ${tr("watched")}` : ""}
              </Kicker>
              <h2>{focusedStep.name}</h2>
              <div class="cat-meta">
                {[ratingLabel(focusedStep.rating), focusedStep.year, `${focusedStep.runtimeMin} min`, tr(focusedStep.catalogType)]
                  .filter(Boolean)
                  .join("  ·  ")}
              </div>
              <p>{focusedStep.curatorNote}</p>
              <ButtonRow items={actions.map((label, i) => ({ id: label, label, primary: i === 0 }))} focusIndex={zone === "actions" ? actionCol : -1} />
            </Glass>

            <Glass {...ABOUT} class="tl-about">
              <Kicker>{tr("Saga progress")}</Kicker>
              <h3>{tr("{n} of {all} watched", { n: view.watchedCount, all: view.totalCount })}</h3>
              <Progress at={Math.max(0.04, view.progressPct / 100)} />
              <div class="tl-grid">
                <div>
                  <small>{tr("Next step")}</small>
                  <b>{view.watchedCount >= view.totalCount ? `${tr("Completed")} ✓` : `#${view.nextStep.stepNumber} ${view.nextStep.name}`}</b>
                </div>
                <div>
                  <small>{tr("Remaining")}</small>
                  <b>{formatRemainingRuntime(view.remainingMinutes)}</b>
                </div>
                <div>
                  <small>{tr("Era span")}</small>
                  <b>{view.yearSpan}</b>
                </div>
                <div>
                  <small>{tr("Home")}</small>
                  <b>{pinned ? tr("Pinned in Discover") : tr("Sagas")}</b>
                </div>
              </div>
            </Glass>
          </>
        )}
      </GlassRoot>
    </div>
  );
}
