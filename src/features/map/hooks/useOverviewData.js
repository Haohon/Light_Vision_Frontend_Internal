import { MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES } from '../mapViewSettings';
import { asArray } from '../../../api/client';
import { startTransition, useCallback, useEffect, useRef } from 'react';
import { withDisplayPositions } from '../lanternAreas';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useOverviewData({
  appliedOverviewPointsRef,
  hasDetailOverview,
  isDetailFromSessionSlot,
  lanterns,
  mapMovingRef,
  overview,
  parliamentTransitionLanternsRef,
  parliamentVisualTarget,
  pendingOverviewRef,
  selectedParliament,
  setOverviewIncidents,
  setOverviewLanterns,
  setOverviewSummary,
  setOverviewZones,
  setParliamentVisualTarget,
  visualSelectedParliament,
}) {
  // First-reveal guards, keyed on the area being revealed rather than set once
  // for the whole session: switching parliament makes the next scoped snapshot
  // a first reveal again, and it has to land at normal priority for the same
  // reason the very first one does. See commitOverviewSnapshotForScope.
  const hasRevealedOverviewRef = useRef(false);
  const revealedDetailScopeRef = useRef(null);

  const applyOverviewSnapshot = useCallback(
    (nextOverview) => {
      if (!nextOverview) return;
      const nextPoints = asArray(nextOverview.points);
      if (appliedOverviewPointsRef.current !== nextPoints) {
        appliedOverviewPointsRef.current = nextPoints;
        setOverviewLanterns(withDisplayPositions(nextPoints));
      }
      const nextIncidents = asArray(nextOverview.incidents);
      const nextZones = asArray(nextOverview.zones);
      const nextSummary = nextOverview.summary || {};
      setOverviewIncidents((current) => (current === nextIncidents ? current : nextIncidents));
      setOverviewZones((current) => (current === nextZones ? current : nextZones));
      setOverviewSummary((current) => (current === nextSummary ? current : nextSummary));
    },
    [
      appliedOverviewPointsRef,
      setOverviewIncidents,
      setOverviewLanterns,
      setOverviewSummary,
      setOverviewZones,
    ],
  );

  const commitOverviewSnapshot = useCallback(
    (nextOverview) => {
      if (!nextOverview) return;
      startTransition(() => applyOverviewSnapshot(nextOverview));
    },
    [applyOverviewSnapshot],
  );

  /*
  |--------------------------------------------------------------------------
  | Commit an overview, choosing the priority the way the click path does
  |--------------------------------------------------------------------------
  | React 18 transitions are interruptible and LOW priority. From the moment a
  | parliament is selected the heartbeat snapshot commits its own transition as
  | often as every MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS (1.5s), and rebuilding a
  | large parliament's lantern features takes about that long -- so two
  | transitions can race indefinitely, each heartbeat tick abandoning the
  | in-flight reveal before it finishes. The city-wide issue-only bootstrap is
  | small enough to slip through between ticks, which is why the failure always
  | looks the same: fault sprites on bare ground, no glow, no shadows, no
  | healthy lanterns.
  |
  | `selectParliament` already avoids this for the request it issues itself
  | (see the long note beside its applyOverviewSnapshot call). That was never
  | enough on its own, because it is only reached when the area has no cached
  | detail: with a session slot or a warm query the branch is skipped entirely
  | and the real snapshot arrives through one of the paths below instead. That
  | is why switching between areas -- especially back to one already visited --
  | could still land on the fallback, while a first visit looked fine.
  |
  | So the decision lives here instead of at the call sites: the first scoped
  | snapshot for the area now being revealed is committed at normal priority,
  | where React cannot drop it in favour of a heartbeat transition. Everything
  | after it -- the 30s poll, live patches, the same area re-committing --
  | stays a transition on purpose. Deferring an incremental refresh under load
  | is the right trade once something correct is already on screen.
  */
  const commitOverviewSnapshotForScope = useCallback(
    (nextOverview) => {
      if (!nextOverview) return;
      const scopeKey = visualSelectedParliament || '__city__';
      const isFirstPaint = !hasRevealedOverviewRef.current;
      const isFirstDetailReveal = hasDetailOverview && revealedDetailScopeRef.current !== scopeKey;
      if (!isFirstPaint && !isFirstDetailReveal) {
        commitOverviewSnapshot(nextOverview);
        return;
      }
      hasRevealedOverviewRef.current = true;
      // Only claim the scope once its OWN detail snapshot is what is being
      // committed. Marking it on the bootstrap would spend the area's one
      // high-priority commit on the very fallback this exists to replace --
      // and the session slot is such a fallback too: claimed on it, the live
      // response could only commit as a transition, and a starved transition
      // left the slot on screen (21 Oct).
      if (hasDetailOverview && !isDetailFromSessionSlot) revealedDetailScopeRef.current = scopeKey;
      applyOverviewSnapshot(nextOverview);
    },
    [
      applyOverviewSnapshot,
      commitOverviewSnapshot,
      hasDetailOverview,
      isDetailFromSessionSlot,
      visualSelectedParliament,
    ],
  );

  useEffect(() => {
    if (!overview) return;
    // `overview` already falls back to the city-wide issue-only bootstrap
    // (see useMapData) while the selected parliament's detail request is in
    // flight, so committing it immediately shows the correctly-scoped subset
    // of THAT parliament's lanterns right away instead of leaving the
    // previous parliament's full lantern set (and its glow) on screen for the
    // ~4.5s detail fetch. The detail response then seamlessly upgrades this
    // to the full lantern set once it lands, via the same effect re-running.
    // Hold the snapshot while Mapbox is animating. Re-rendering thousands of
    // lantern points mid-flight is what makes a parliament zoom stutter; the
    // camera-settle path commits whatever is pending here.
    if (MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES && mapMovingRef.current) {
      pendingOverviewRef.current = overview;
      return;
    }
    // A REFRESH of the area already on screen waits for the camera too, even
    // with lanterns painted before the flight. Reopening an area whose cached
    // snapshot is past its stale time refetches it, the answer lands about
    // 200 ms after the click, and that is now mid-flight: measured on Bukit
    // Bintang (13 Nov), a 311 ms rebuild and a second upload of every lantern
    // in the middle of the zoom. The area's own data is already drawn, so
    // nothing is lost by holding it; the camera-settle paths commit
    // pendingOverviewRef. A first reveal is never held.
    const scopeKey = visualSelectedParliament || '__city__';
    if (
      mapMovingRef.current &&
      hasDetailOverview &&
      revealedDetailScopeRef.current === scopeKey &&
      appliedOverviewPointsRef.current?.length
    ) {
      pendingOverviewRef.current = overview;
      return;
    }
    // Priority is decided by scope, not by call site: this effect carries the
    // reveal on a refresh (no click) and on any selection whose detail was
    // already cached (the click path's own fetch branch is skipped then).
    commitOverviewSnapshotForScope(overview);
  }, [
    appliedOverviewPointsRef,
    commitOverviewSnapshotForScope,
    hasDetailOverview,
    overview,
    mapMovingRef,
    pendingOverviewRef,
    visualSelectedParliament,
  ]);

  useEffect(() => {
    if (!parliamentVisualTarget) {
      parliamentTransitionLanternsRef.current = null;
      return undefined;
    }
    if (
      selectedParliament !== parliamentVisualTarget ||
      !hasDetailOverview ||
      lanterns === parliamentTransitionLanternsRef.current
    )
      return undefined;

    // Keep the neutral transition points until the scoped parliament snapshot
    // has actually reached the rendered lantern state. Clearing on query
    // completion alone can expose one frame of the old issue-only red points.
    const animationFrame = window.requestAnimationFrame(() => {
      setParliamentVisualTarget((current) => (current === selectedParliament ? null : current));
    });
    return () => window.cancelAnimationFrame(animationFrame);
  }, [
    hasDetailOverview,
    lanterns,
    parliamentVisualTarget,
    selectedParliament,
    parliamentTransitionLanternsRef,
    setParliamentVisualTarget,
  ]);

  return {
    applyOverviewSnapshot,
    commitOverviewSnapshotForScope,
  };
}
