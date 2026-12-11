/*
|--------------------------------------------------------------------------
| Live scrubbing on the Historical rail (user, 4 Dec 2026)
|--------------------------------------------------------------------------
| The map follows the cursor while the pointer is still held down, not only
| when it is released. What a position costs decides how soon it is shown:
|
|   already in the cache    shown at once, at most every SCRUB_CACHED_GAP_MS
|   needs a request         shown once the pointer rests on it for
|                           SCRUB_SETTLE_MS, or every SCRUB_FETCH_GAP_MS while
|                           it keeps moving
|
| Issue-map requests are never aborted (useHistoricalMode): a sweep that asked
| for every hour it crossed would queue them all on the browser's six HTTP/1.1
| connections, ahead of the hour the pointer finally stops on. The gaps keep a
| sweep to a few requests, while cached hours -- normally the whole night once
| the neighbour prefetch has run -- still change under the pointer.
|--------------------------------------------------------------------------
*/

export const SCRUB_CACHED_GAP_MS = 80;
export const SCRUB_FETCH_GAP_MS = 400;
export const SCRUB_SETTLE_MS = 150;

/**
 * @param {object} options
 * @param {(hour: number, minute: number) => void} options.commit  moves the map
 * @param {(hour: number, minute: number) => boolean} options.isCached
 * Timer and clock are injectable so the schedule can be tested without waiting.
 */
export function createHistoricalScrubber({
  commit,
  isCached,
  now = () => Date.now(),
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  let pending = null;
  let timer = null;
  let lastCommitAt = -Infinity;

  const stopTimer = () => {
    if (timer === null) return;
    clearTimer(timer);
    timer = null;
  };

  const flush = () => {
    stopTimer();
    const next = pending;
    pending = null;
    if (!next) return;
    lastCommitAt = now();
    commit(next.hour, next.minute);
  };

  const scrub = (hour, minute = 0) => {
    pending = { hour, minute };
    stopTimer();
    const cached = Boolean(isCached?.(hour, minute));
    const wait = (cached ? SCRUB_CACHED_GAP_MS : SCRUB_FETCH_GAP_MS) - (now() - lastCommitAt);
    if (wait <= 0) {
      flush();
      return;
    }
    // A pointer resting on an uncached position shows it before the gap ends.
    timer = setTimer(flush, cached ? wait : Math.min(wait, SCRUB_SETTLE_MS));
  };

  // A real commit (release, arrow keys, step buttons) supersedes a pending one.
  const cancel = () => {
    stopTimer();
    pending = null;
  };

  return { scrub, flush, cancel };
}
