import { tr } from "@secretary/tv-kit";
import type { ProviderStatus } from "@secretary/plugins";
import { inLimits, inScope, pickIndex, devicePlays, type Rules, soundSure, suits } from "./rules.ts";
import { tooHeavy } from "./speed.ts";
import { parseStreamInfo, type Stream } from "./streams.ts";

/** Settings › Playback "Start playing after": how long Play may wait for slower providers. */
export type StartAfter = "instant" | "3" | "5" | "10" | "all";

export const START_AFTER: readonly StartAfter[] = ["instant", "3", "5", "10", "all"];

export const startAfterLabel = (v: StartAfter) =>
  v === "instant" ? tr("Instantly") : v === "all" ? tr("When every provider has answered") : tr("{n} seconds", { n: v });

/** The wait in ms, or null to wait for every provider. */
export const waitMs = (v: StartAfter): number | null => (v === "all" ? null : v === "instant" ? 0 : Number(v) * 1000);

/** A source at the best resolution the device plays can start before the wait is over: nothing found later can beat it. */
const isTop = (s: Stream, rules: Rules) =>
  parseStreamInfo(s).resolution === (rules.uhd === false ? "1080p" : "4K") && devicePlays(s, rules) && soundSure(s, rules) && suits(s, rules);

export interface DecideInput {
  /** Sources found so far, in list order. */
  candidates: readonly Stream[];
  /** Where each plugin provider stands; empty when the sources do not come from plugins. */
  status: readonly ProviderStatus[];
  /** The search is over: the list is final. */
  done: boolean;
  /** Since the search started. */
  elapsedMs: number;
  /** From the setting: null waits for every provider. */
  waitMs: number | null;
  /** The source closest to the viewer's from last time (lib/sourcepref.ts); played as soon as it is found, or, when it is another
   *  release (`other`), once its provider has answered: the very one may be a moment behind. */
  remembered?: { url: string; provider?: string; other?: boolean };
  /** What the pick prefers (lib/rules.ts): recent failures last, size limits, provider order. */
  rules?: Rules;
}

/** `sheet`: sources were found but none matches Require, so the viewer picks one. */
export type Decision = { go: number; reason: string } | { wait: string } | { none: string } | { sheet: string };

/**
 * Where the remembered source is in `list`, or -1 when autoplay may not start it: Require leaves it out, or, in a party
 * (`sureSound`), not every TV plays it with a sound it names.
 */
function rememberedIndex(list: readonly Stream[], rules: Rules, remembered: { url: string } | undefined): number {
  const at = remembered ? list.findIndex((s) => s.url === remembered.url) : -1;
  if (at < 0 || !inScope(list[at], rules)) return -1;
  return !rules.sureSound || (devicePlays(list[at], rules) && soundSure(list[at], rules)) ? at : -1;
}

/**
 * Index in `list` of the source Play starts: the remembered one when autoplay may start it, else the best (the first of
 * lib/rules.ts rankSources); -1 for an empty list. The title page shows and prepares this one, so that Play finds it ready.
 */
export function plannedIndex(list: readonly Stream[], rules: Rules = {}, remembered?: { url: string }): number {
  const at = rememberedIndex(list, rules, remembered);
  return at >= 0 ? at : pickIndex(list, rules);
}

/**
 * Whether autoplay can start now, and with which source. In order: nothing found yet waits (or gives up once the
 * search is over); a remembered source plays as soon as it is there, whether or not the search is over; a finished
 * search plays its best; a remembered source is waited for while its provider is still searching; once the wait from
 * the setting has run out the best so far plays; before that, only a source nothing can beat (4K, inside the size
 * limits, not too heavy for the connection) starts early, unless the setting waits for every provider. "Best" is the first of lib/rules.ts rankSources.
 */
export function decide({ candidates, status, done, elapsedMs, waitMs, remembered, rules = {} }: DecideInput): Decision {
  if (!candidates.length) return done ? { none: "no sources" } : { wait: "nothing found yet" };
  const at = rememberedIndex(candidates, rules, remembered);
  const waitOver = waitMs != null && elapsedMs >= waitMs;
  const searching = !done && !waitOver && status.some((p) => p.id === remembered?.provider && p.state === "searching");
  if (at >= 0 && !(searching && remembered?.other)) return { go: at, reason: "the remembered source is here" };
  const best = pickIndex(candidates, rules);
  // The ranking puts sources that match Require first: when even the first does not, none does.
  const scoped = inScope(candidates[best], rules);
  if (done) return scoped ? { go: best, reason: "every provider answered" } : { sheet: "nothing autoplay may pick" };
  if (searching) return { wait: "the remembered source's provider is still searching" };
  if (waitOver) {
    return scoped
      ? { go: best, reason: `waited ${Math.round(elapsedMs / 100) / 10} s` }
      : { wait: "waiting for a source autoplay may pick" };
  }
  // "When every provider has answered" means exactly that, even with a 4K source in hand.
  if (waitMs == null) return { wait: "waiting for every provider" };
  const top = candidates[best];
  if (scoped && isTop(top, rules) && inLimits(top, rules) && !tooHeavy(top, rules.load) && !rules.isDead?.(top)) return { go: best, reason: "a source at the best resolution is here" };
  return { wait: "waiting for a better source" };
}
