/*
 * Idle-time background work, held off while the camera is flying.
 *
 * requestIdleCallback is not "after the flight". A camera animation leaves
 * idle gaps between its frames, and each caller here also passes a timeout
 * that forces the task to run once it expires. So a task queued just before a
 * parliament click ran in the middle of the zoom. Measured on Bukit Bintang
 * (13 Nov): the area's first-paint session write took 250 ms in the middle
 * of the flight, and the frames it held up are the stutter that was reported.
 *
 * A flight calls holdIdleWorkFor() with its own length. Until then, a task
 * whose idle slot arrives is put back, and it runs once the hold is over.
 * With no hold, it runs exactly as the plain requestIdleCallback did.
 */
let heldUntilMs = 0;

export const holdIdleWorkFor = (durationMs) => {
  const until = Date.now() + Math.max(0, Number(durationMs) || 0);
  if (until > heldUntilMs) heldUntilMs = until;
};

export const idleWorkHoldRemainingMs = () => Math.max(0, heldUntilMs - Date.now());

export const runWhenIdle = (task, { timeout = 3000 } = {}) => {
  if (typeof window === 'undefined') return;
  const schedule = () => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout });
      return;
    }
    window.setTimeout(run, 0);
  };
  const run = (deadline) => {
    const remaining = idleWorkHoldRemainingMs();
    if (remaining > 0) {
      window.setTimeout(schedule, remaining);
      return;
    }
    task(deadline);
  };
  const remaining = idleWorkHoldRemainingMs();
  if (remaining > 0) window.setTimeout(schedule, remaining);
  else schedule();
};
