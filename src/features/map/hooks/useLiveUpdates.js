import { getHeartbeatTimeMs } from '../../../utils/lanternStatus';
import { getLanternIdentityKeys } from '../lanternIdentity';
import { startTransition, useCallback, useMemo, useRef, useState } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useLiveUpdates({
  controlPathOverlays,
  heartbeatCommitDelayRef,
  heartbeatCommitTimerRef,
  latestHeartbeatSnapshotRef,
  mapMovingRef,
  overviewLanterns,
  pendingHeartbeatsRef,
}) {
  const controlPathOverlaysByIdentity = useMemo(() => {
    const byIdentity = new globalThis.Map();
    controlPathOverlays.forEach((overlay) => {
      getLanternIdentityKeys(overlay.node).forEach((identity) => {
        byIdentity.set(identity.toUpperCase(), overlay);
      });
    });
    return byIdentity;
  }, [controlPathOverlays]);
  const lanterns = useMemo(() => {
    if (!controlPathOverlaysByIdentity.size) return overviewLanterns;
    let changed = false;
    const next = overviewLanterns.map((lantern) => {
      const overlay = getLanternIdentityKeys(lantern)
        .map((identity) => controlPathOverlaysByIdentity.get(identity.toUpperCase()))
        .find((candidate) => candidate?.patch);
      if (!overlay?.patch) return lantern;
      const baseReadingAt = getHeartbeatTimeMs(lantern);
      if (
        Number.isFinite(baseReadingAt) &&
        Number.isFinite(overlay.readingAt) &&
        baseReadingAt > overlay.readingAt
      )
        return lantern;
      changed = true;
      return { ...lantern, ...overlay.patch };
    });
    return changed ? next : overviewLanterns;
  }, [controlPathOverlaysByIdentity, overviewLanterns]);
  const [mapHeartbeats, setMapHeartbeats] = useState([]);
  const wheelActiveRef = useRef(false);
  const wheelTimeoutRef = useRef(0);

  const handleWheel = useCallback(() => {
    wheelActiveRef.current = true;
    mapMovingRef.current = true;
    if (wheelTimeoutRef.current) window.clearTimeout(wheelTimeoutRef.current);
    wheelTimeoutRef.current = window.setTimeout(() => {
      wheelActiveRef.current = false;
      mapMovingRef.current = false;
    }, 220);
  }, [mapMovingRef]);

  const queueHeartbeatSnapshot = useCallback(
    (snapshot) => {
      latestHeartbeatSnapshotRef.current = snapshot;
      if (mapMovingRef.current) {
        pendingHeartbeatsRef.current = snapshot;
        return;
      }
      if (heartbeatCommitTimerRef.current) return;

      heartbeatCommitTimerRef.current = window.setTimeout(() => {
        heartbeatCommitTimerRef.current = null;
        const nextSnapshot = latestHeartbeatSnapshotRef.current;
        if (!nextSnapshot) return;
        if (mapMovingRef.current) {
          pendingHeartbeatsRef.current = nextSnapshot;
          return;
        }
        startTransition(() => {
          setMapHeartbeats((current) => (current === nextSnapshot ? current : nextSnapshot));
        });
      }, heartbeatCommitDelayRef.current);
    },
    [
      heartbeatCommitDelayRef,
      heartbeatCommitTimerRef,
      latestHeartbeatSnapshotRef,
      mapMovingRef,
      pendingHeartbeatsRef,
    ],
  );

  return {
    handleWheel,
    lanterns,
    mapHeartbeats,
    queueHeartbeatSnapshot,
    wheelActiveRef,
    wheelTimeoutRef,
  };
}
