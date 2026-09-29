import { useEffect, useState } from 'react';

// Background bookkeeping that must never land on a frame the camera is using.
export const runWhenIdle = (task) => {
  if (typeof window === 'undefined') return;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(task, { timeout: 3000 });
    return;
  }
  window.setTimeout(task, 0);
};

/*
| Becomes true one idle frame after `active`, plus `delayMs`.
|
| Returning to the Live Map from another module re-mounts every query this page
| owns, and TanStack revalidates all of them in the same tick. Measured against
| the staging API, that tick carries a 4.4 MB overview, a 330 KB / 38k-row
| heartbeat snapshot and the bulk SELMOS telemetry -- three main-thread JSON
| parses, each followed by a rebuild of the lantern collection -- and they land
| on the very frames the recycled Mapbox instance is re-adding its sources on.
| (react-map-gl's `reuseMaps` keeps the map alive across the navigation, but its
| <Source> children still remove and re-add every layer on unmount/remount, so
| the 40k-feature upload is paid again regardless.)
|
| Within ~25s of leaving, every one of those queries is still fresh and none of
| them refetch, which is why a quick there-and-back felt fine and two minutes on
| Statistics did not.
|
| The overview has to revalidate immediately -- it is what the map draws. The
| two bridges below are enrichment (heartbeat freshness, and drawer telemetry
| that is not on screen yet), so they wait for the first idle frame instead of
| competing for it, and they are staggered so their two parses cannot share one.
*/
export const useDeferredUntilIdle = (active, delayMs = 0) => {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!active) {
      setReady(false);
      return undefined;
    }
    let cancelled = false;
    let timer = 0;
    runWhenIdle(() => {
      if (cancelled) return;
      if (!delayMs) {
        setReady(true);
        return;
      }
      timer = window.setTimeout(() => {
        if (!cancelled) setReady(true);
      }, delayMs);
    });
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [active, delayMs]);

  return ready;
};
