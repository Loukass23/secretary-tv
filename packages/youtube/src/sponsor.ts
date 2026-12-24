// The parts of a video that sell something, from SponsorBlock (sponsor.ajay.app): marked by its viewers, free to use with
// its name shown (data CC BY-NC-SA 4.0). It is asked for every video whose hash starts alike, about ninety at a time, so
// it does not learn which one is watched.
import { isVideoId } from "./feed.ts";

const API = "https://sponsor.ajay.app/api/skipSegments";
/** Paid spots, the channel's own goods, and "like and subscribe". */
export const SPONSOR_KINDS = ["sponsor", "selfpromo", "interaction"] as const;
export type SponsorKind = (typeof SPONSOR_KINDS)[number];

export interface Segment {
  start: number;
  end: number;
  kind: SponsorKind;
}

const TTL_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 6_000;
/** Marked on a cut of another length, a segment would skip the wrong part. */
const SAME_LENGTH_SEC = 3;
const MIN_SEC = 1;

/** The segments of one video in an answer for many, in order, those that touch as one. */
export function parseSegments(body: unknown, id: string, durSec = 0): Segment[] {
  const mine = Array.isArray(body) ? body.find((v) => v?.videoID === id) : undefined;
  if (!Array.isArray(mine?.segments)) return [];
  const list = (mine.segments as Record<string, unknown>[])
    .flatMap((s): Segment[] => {
      const [start, end] = Array.isArray(s?.segment) ? (s.segment as unknown[]) : [];
      if (typeof start !== "number" || typeof end !== "number" || !(start >= 0) || !(end - start >= MIN_SEC)) return [];
      if (s.actionType !== "skip" || !SPONSOR_KINDS.includes(s.category as SponsorKind)) return [];
      const marked = typeof s.videoDuration === "number" ? s.videoDuration : 0;
      if (durSec && marked && Math.abs(marked - durSec) > SAME_LENGTH_SEC) return [];
      if (durSec && start >= durSec) return [];
      return [{ start, end: durSec ? Math.min(end, durSec) : end, kind: s.category as SponsorKind }];
    })
    .sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  for (const s of list) {
    const last = out.at(-1);
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface Sponsors {
  /** Nothing when nobody marked the video, or the service does not answer: the video then plays through. */
  find(id: string, durSec?: number): Promise<Segment[]>;
}

export function createSponsors({ fetch: f = fetch, now = Date.now, hash = sha256 }: { fetch?: typeof fetch; now?: () => number; hash?: (s: string) => Promise<string> } = {}): Sponsors {
  /** Answers by hash start, for a video opened again. */
  const kept = new Map<string, { at: number; body: unknown }>();
  return {
    async find(id, durSec) {
      if (!isVideoId(id)) return [];
      try {
        const start = (await hash(id)).slice(0, 4);
        let have = kept.get(start);
        if (!have || now() - have.at > TTL_MS) {
          const q = new URLSearchParams({ categories: JSON.stringify(SPONSOR_KINDS), actionTypes: '["skip"]' });
          const res = await f(`${API}/${start}?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
          // 404: nobody marked any of them.
          if (!res.ok && res.status !== 404) return [];
          have = { at: now(), body: res.ok ? await res.json() : [] };
          if (kept.size >= 20) kept.delete(kept.keys().next().value!);
          kept.set(start, have);
        }
        return parseSegments(have.body, id, durSec);
      } catch {
        return [];
      }
    },
  };
}

/** Where to go on from `pos`: the end of the segment it is in, unless that one was skipped before (the viewer went back). */
export function skipFrom(segments: readonly Segment[], pos: number, skipped: ReadonlySet<Segment>): Segment | null {
  return segments.find((s) => pos >= s.start && pos < s.end - 0.5 && !skipped.has(s)) ?? null;
}
