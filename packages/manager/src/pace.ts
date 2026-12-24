// Asks Nuvio no faster than it likes to be asked (docs/nuvio-cloud.md, "YouTube channels": about a hundred requests within
// seconds got the whole home refused for a while). Everything the manager sends to Nuvio goes through one of these, in the
// order it was asked. A request Nuvio refuses with 429 was not carried out, a write neither, so it is sent again.

const WINDOW_MS = 10_000;
/** Requests in any ten seconds. A change to one profile takes about thirty, so that much goes out at once. */
export const PACE_MAX = 40;
const SLOWEST = 10;
/** How long to be quiet after a refusal that does not say, twice as long after each one that follows. */
const QUIET_MS = 15_000;
const QUIET_MAX_MS = 60_000;
/** After this many refusals of one request, the refusal is the answer. */
const TRIES = 4;
/** Without a refusal for this long, the usual pace again. */
const FORGIVEN_MS = 10 * 60_000;

export function createPace({ fetch: f = fetch, now = Date.now, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), log = () => {} }: {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
} = {}): typeof fetch {
  /** When the last requests went out, the oldest first. */
  const sent: number[] = [];
  let max = PACE_MAX;
  let quietUntil = -Infinity;
  let refusedAt = -Infinity;
  let inARow = 0;
  let line: Promise<unknown> = Promise.resolve();

  /** Waits for its place in the line, then until it may go. One at a time, so that nobody overtakes. */
  function turn(signal?: AbortSignal | null): Promise<void> {
    const mine = line.then(async () => {
      for (;;) {
        signal?.throwIfAborted();
        const t = now();
        if (t - refusedAt > FORGIVEN_MS) [max, inARow] = [PACE_MAX, 0];
        while (sent.length && t - sent[0] >= WINDOW_MS) sent.shift();
        // With a slower pace than before, more than the newest one has to leave the window.
        const full = sent.length >= max ? sent[sent.length - max] + WINDOW_MS - t : 0;
        const wait = Math.max(quietUntil - t, full);
        if (!(wait > 0)) break;
        await sleep(wait);
      }
      sent.push(now());
    });
    line = mine.catch(() => {});
    return mine;
  }

  return async (input, init) => {
    for (let tries = 1; ; tries++) {
      await turn(init?.signal);
      const began = now();
      const res = await f(input, init);
      if (res.status !== 429) {
        if (began >= quietUntil) inARow = 0;
        return res;
      }
      // Several were on their way when Nuvio had enough: that is one refusal, not one for each.
      if (began > refusedAt) {
        const said = Number(res.headers.get("retry-after")) * 1000;
        const quiet = said > 0 ? Math.min(said, 2 * QUIET_MAX_MS) : Math.min(QUIET_MS * 2 ** inARow, QUIET_MAX_MS);
        inARow++;
        refusedAt = now();
        quietUntil = refusedAt + quiet;
        max = Math.max(SLOWEST, Math.floor(max / 2));
        log(`Nuvio asks for fewer requests: quiet for ${Math.round(quiet / 1000)} s`);
      }
      if (tries >= TRIES) return res;
      await res.body?.cancel().catch(() => {});
    }
  };
}
