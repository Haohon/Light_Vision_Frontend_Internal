import { useEffect, useState } from 'react';
import { nextControlChangeForAll } from '../controlProfile';
import { nextEveningSwitchBoundaryMs, nextMorningResetMs } from '../../../utils/lanternStatus';

/*
 * Shared live-map clock: advance at a profile target change and at the
 * daytime/evening display boundaries (09:00, 18:00, 19:00). This re-runs
 * timetable and operating-state counts when their time rules change, even if
 * no telemetry arrives at the boundary. `profilesKey` is the latest profile
 * set.
 */
export default function useControlClock(profilesKey) {
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    let timer = null;
    let cancelled = false;
    setClock(Date.now());
    const schedule = () => {
      const now = Date.now();
      const candidates = [
        nextControlChangeForAll(now),
        nextMorningResetMs(now),
        nextEveningSwitchBoundaryMs(now),
      ].filter((value) => Number.isFinite(value) && value > now);
      const nextMs = candidates.length ? Math.min(...candidates) : null;
      if (nextMs === null || cancelled) return;
      // Half a second past the change, so the new target is read.
      timer = window.setTimeout(
        () => {
          if (cancelled) return;
          setClock(Date.now());
          schedule();
        },
        Math.max(1000, nextMs - Date.now() + 500),
      );
    };
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [profilesKey]);
  return clock;
}
