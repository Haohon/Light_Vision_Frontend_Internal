import {
  CAMERA_IDLE_FALLBACK_MS,
  getFullMapCameraOptions,
  KL_DEFAULT_BOUNDS,
  RESET_CAMERA_DURATION_MS,
  emptyFeatureCollection,
  smoothCameraEasing,
} from '../mapViewSettings';
import { startTransition, useCallback } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useSelectionReset({
  applyOverviewSnapshot,
  bootstrapOverview,
  cameraPaddingRef,
  cancelCameraSettle,
  cancelPendingGroupSelectionCommit,
  cancelPendingLanternNavigation,
  fitToAllLanterns,
  fitToSelectedParliament,
  isHistoricalMode,
  live3dZoomModeRef,
  mapMovingRef,
  mapRef,
  mapShellRef,
  parliamentSelectionFrameRef,
  pendingOverviewRef,
  pendingParliamentSelectionRef,
  resetCommitFrameRef,
  resetSourceCleanupRef,
  selectParliament,
  selectedParliamentData,
  setActiveIssueColorFilter,
  setActiveIssueFilter,
  setFocusedIssueArea,
  setHistoricalMapStatuses,
  setHistoricalViewport,
  setHoveredNode,
  setIsFullMapLanternZoom,
  setIsLanternDetailExpanded,
  setIsLive3dLanternZoom,
  setIsResetSourceHold,
  setOpenDataSections,
  setParliamentFlightActive,
  setParliamentVisualTarget,
  setSearchQuery,
  setSelectedAffectedRoad,
  setSelectedAffectedStatus,
  setSelectedFreshness,
  setSelectedGroup,
  setSelectedMapStatuses,
  setSelectedNode,
  setSelectedOffReason,
  setSelectedParliament,
  setSelectedWarning,
  usesHistoricalSnapshot,
  zoomModeRef,
}) {
  const returnToAllAreas = useCallback(() => {
    if (selectedParliamentData) {
      // Reuse the deferred deselection path. Clearing the 3k+ scoped point
      // source before starting the camera was the main back-navigation hitch.
      selectParliament(selectedParliamentData);
      return;
    }
    startTransition(() => {
      setParliamentVisualTarget(null);
      setSelectedParliament(null);
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setIsLanternDetailExpanded(false);
      setOpenDataSections((current) => ({ ...current, lanterns: false }));
    });
    fitToAllLanterns(800);
  }, [
    fitToAllLanterns,
    selectParliament,
    selectedParliamentData,
    setIsLanternDetailExpanded,
    setOpenDataSections,
    setParliamentVisualTarget,
    setSelectedAffectedRoad,
    setSelectedAffectedStatus,
    setSelectedGroup,
    setSelectedNode,
    setSelectedParliament,
  ]);

  // First rung of the right-click ladder: drop whatever is selected inside the
  // parliament and refit its bounds, keeping the parliament itself selected.
  // Deliberately not resetSelection's deferred/source-hold path -- the scoped
  // lantern source stays mounted here, so there is nothing to tear down and
  // re-tile; only the camera moves.
  const returnToParliamentView = useCallback(() => {
    cancelPendingLanternNavigation();
    cancelPendingGroupSelectionCommit();
    cancelCameraSettle();
    setHoveredNode(null);
    startTransition(() => {
      setSelectedGroup(null);
      setSelectedAffectedRoad(null);
      setSelectedAffectedStatus(null);
      setSelectedNode(null);
      setFocusedIssueArea(null);
      setIsLanternDetailExpanded(false);
      setOpenDataSections((current) => ({ ...current, lanterns: false }));
    });
    fitToSelectedParliament();
  }, [
    cancelCameraSettle,
    cancelPendingGroupSelectionCommit,
    cancelPendingLanternNavigation,
    fitToSelectedParliament,
    setFocusedIssueArea,
    setHoveredNode,
    setIsLanternDetailExpanded,
    setOpenDataSections,
    setSelectedAffectedRoad,
    setSelectedAffectedStatus,
    setSelectedGroup,
    setSelectedNode,
  ]);

  const resetSelection = () => {
    cancelPendingLanternNavigation();
    cancelPendingGroupSelectionCommit();
    setHoveredNode(null);
    cancelCameraSettle();
    if (resetSourceCleanupRef.current) {
      const pendingCleanup = resetSourceCleanupRef.current;
      if (pendingCleanup.type === 'idle') window.cancelIdleCallback(pendingCleanup.id);
      else window.clearTimeout(pendingCleanup.id);
      resetSourceCleanupRef.current = null;
    }
    const map = mapRef.current;

    const commitResetState = () => {
      resetCommitFrameRef.current = 0;
      zoomModeRef.current = false;
      startTransition(() => {
        // At the full-map camera these detailed sources are already outside
        // their visible zoom range. Retain their current data for this UI
        // commit so Mapbox does not remove/re-tile thousands of features on
        // the same frame that resets both panels.
        setIsResetSourceHold(true);
        setParliamentVisualTarget(null);
        setIsFullMapLanternZoom(false);
        setIsLive3dLanternZoom(false);
        setSelectedParliament(null);
        setSelectedGroup(null);
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setSelectedNode(null);
        setFocusedIssueArea(null);
        setIsLanternDetailExpanded(false);
        setSearchQuery('');
        // Back at the KL view every filter goes too (user, 22 Oct): a status
        // or control row picked in an area (e.g. Node fault) left the city
        // filtered after the right-click home. The same set as the panel's
        // Clear, plus Historical's rows and the city issue filters.
        setSelectedMapStatuses([]);
        setSelectedOffReason(null);
        setSelectedFreshness(null);
        setSelectedWarning(null);
        setHistoricalMapStatuses([]);
        setActiveIssueFilter('all');
        setActiveIssueColorFilter(null);
        setOpenDataSections((current) => ({
          ...current,
          summary: true,
          control: false,
          device: false,
          site: false,
          lifecycle: false,
          alerts: false,
          blackout: false,
          affected: false,
          lanterns: false,
        }));
        if (isHistoricalMode) setHistoricalViewport(KL_DEFAULT_BOUNDS);
      });

      const releaseResetSources = () => {
        resetSourceCleanupRef.current = null;
        startTransition(() => {
          if (!usesHistoricalSnapshot && bootstrapOverview) {
            applyOverviewSnapshot(bootstrapOverview);
          }
          setIsResetSourceHold(false);
        });
      };
      if ('requestIdleCallback' in window) {
        resetSourceCleanupRef.current = {
          type: 'idle',
          id: window.requestIdleCallback(releaseResetSources, { timeout: 700 }),
        };
      } else {
        resetSourceCleanupRef.current = {
          type: 'timer',
          id: window.setTimeout(releaseResetSources, 80),
        };
      }
    };

    const applyReset = () => {
      // A detail refresh queued while the camera was moving belongs to the old
      // scope and must not overwrite the city snapshot after reset.
      pendingOverviewRef.current = null;
      if (!map) {
        commitResetState();
        return;
      }
      if (resetCommitFrameRef.current) {
        window.cancelAnimationFrame(resetCommitFrameRef.current);
      }
      // Let Mapbox present its final camera frame before React replaces the
      // detailed sources and both side-panel trees.
      resetCommitFrameRef.current = window.requestAnimationFrame(() => {
        resetCommitFrameRef.current = window.requestAnimationFrame(commitResetState);
      });
    };

    if (!map) {
      applyReset();
      return;
    }

    // Clear only the hover payload. Keep every visible point/extrusion source
    // intact so zooming out never makes lanterns or bars disappear.
    ['issue-area-hover-source'].forEach((sourceId) => {
      try {
        map.getSource(sourceId)?.setData(emptyFeatureCollection);
      } catch (_) {
        // A source can be replaced while a previous interaction settles.
      }
    });

    mapMovingRef.current = true;
    zoomModeRef.current = false;
    live3dZoomModeRef.current = false;
    mapShellRef.current?.classList.add('map-camera-moving');
    if (parliamentSelectionFrameRef.current) {
      window.clearTimeout(parliamentSelectionFrameRef.current);
      parliamentSelectionFrameRef.current = 0;
    }
    pendingParliamentSelectionRef.current = { apply: applyReset };

    const duration = RESET_CAMERA_DURATION_MS;
    map.easeTo({
      ...getFullMapCameraOptions(map, cameraPaddingRef.current),
      duration,
      easing: smoothCameraEasing,
      essential: true,
    });

    const commitWhenCameraStops = () => {
      if (pendingParliamentSelectionRef.current?.apply !== applyReset) return;
      if (map.isMoving?.()) {
        parliamentSelectionFrameRef.current = window.setTimeout(
          commitWhenCameraStops,
          CAMERA_IDLE_FALLBACK_MS,
        );
        return;
      }
      pendingParliamentSelectionRef.current = null;
      applyReset();
      mapMovingRef.current = false;
      mapShellRef.current?.classList.remove('map-camera-moving');
      setParliamentFlightActive(false);
      parliamentSelectionFrameRef.current = 0;
    };
    parliamentSelectionFrameRef.current = window.setTimeout(
      commitWhenCameraStops,
      duration + CAMERA_IDLE_FALLBACK_MS + 500,
    );
  };

  return {
    resetSelection,
    returnToAllAreas,
    returnToParliamentView,
  };
}
