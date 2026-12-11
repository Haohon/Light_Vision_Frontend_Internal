import {
  CAMERA_IDLE_FALLBACK_MS,
  FULL_MAP_LANTERN_ZOOM,
  isCameraHeavyLayer,
} from '../mapViewSettings';
import { HISTORICAL_LANTERN_MIN_ZOOM } from '../historicalMapView';
import { KL_CENTER, LIVE_3D_LANTERN_MIN_ZOOM } from '../mapConstants';
import { startTransition, useCallback, useEffect, useRef } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useMapCamera({
  cameraIdleListenerRef,
  cameraLayerRestoreTimerRef,
  cameraLayerVisibilityRef,
  cameraSettleTimerRef,
  cancelCameraSettle,
  cancelPendingGroupSelectionCommit,
  clearIncidentMapHover,
  clearIssueAreaHover,
  commitOverviewSnapshotForScope,
  commitPendingLanternNavigation,
  heartbeatCommitTimerRef,
  hoverFrameRef,
  isHistoricalMode,
  lanternNavigationTimerRef,
  latestHeartbeatSnapshotRef,
  live3dZoomModeRef,
  mapMovingRef,
  mapRef,
  mapShellRef,
  parliamentLanternRevealTimerRef,
  parliamentSelectionFrameRef,
  pendingHeartbeatsRef,
  pendingLanternNavigationRef,
  pendingOverviewRef,
  pendingParliamentCameraFallbackRef,
  pendingParliamentSelectionRef,
  queueHeartbeatSnapshot,
  resetCommitFrameRef,
  resetSourceCleanupRef,
  rightClickMoveCleanupRef,
  setIsFullMapLanternZoom,
  setIsHistoricalLanternZoom,
  setIsLive3dLanternZoom,
  setParliamentFlightActive,
  syncDetailedViewportBounds,
  syncHistoricalViewport,
  usesHistoricalSnapshot,
  wheelTimeoutRef,
  zoomModeRef,
}) {
  const historicalLanternZoomModeRef = useRef(KL_CENTER.zoom >= HISTORICAL_LANTERN_MIN_ZOOM);

  const suspendCameraHeavyLayers = useCallback(
    (map) => {
      if (!map?.getStyle) return;
      if (cameraLayerRestoreTimerRef.current) {
        window.clearTimeout(cameraLayerRestoreTimerRef.current);
        cameraLayerRestoreTimerRef.current = null;
      }
      const savedVisibility = cameraLayerVisibilityRef.current;
      map.getStyle()?.layers?.forEach((layer) => {
        if (!isCameraHeavyLayer(layer.id) || savedVisibility.has(layer.id)) return;
        try {
          savedVisibility.set(layer.id, map.getLayoutProperty(layer.id, 'visibility') || 'visible');
          map.setLayoutProperty(layer.id, 'visibility', 'none');
        } catch (_) {
          savedVisibility.delete(layer.id);
        }
      });
    },
    [cameraLayerRestoreTimerRef, cameraLayerVisibilityRef],
  );

  const resumeCameraHeavyLayers = useCallback(
    (map) => {
      if (cameraLayerRestoreTimerRef.current) {
        window.clearTimeout(cameraLayerRestoreTimerRef.current);
      }
      cameraLayerRestoreTimerRef.current = window.setTimeout(() => {
        cameraLayerRestoreTimerRef.current = null;
        if (map?.isMoving?.()) return;
        cameraLayerVisibilityRef.current.forEach((visibility, layerId) => {
          try {
            if (map.getLayer(layerId)) {
              map.setLayoutProperty(layerId, 'visibility', visibility);
            }
          } catch (_) {
            // A style switch may replace a saved layer before restoration.
          }
        });
        cameraLayerVisibilityRef.current.clear();
      }, 80);
    },
    [cameraLayerRestoreTimerRef, cameraLayerVisibilityRef],
  );

  const syncFullMapZoomMode = useCallback(
    (map) => {
      if (usesHistoricalSnapshot) return;
      const camera = map?.getZoom ? map : map?.target;
      const zoom = Number(camera?.getZoom?.() ?? KL_CENTER.zoom);
      const nextIsLanternZoom = zoom >= FULL_MAP_LANTERN_ZOOM - 0.35;
      const shouldEnter = zoom >= FULL_MAP_LANTERN_ZOOM;
      const shouldStay = zoomModeRef.current && nextIsLanternZoom;
      const next = shouldEnter || shouldStay;
      if (zoomModeRef.current !== next) {
        zoomModeRef.current = next;
        startTransition(() => {
          setIsFullMapLanternZoom(next);
        });
      }
    },
    [usesHistoricalSnapshot, setIsFullMapLanternZoom, zoomModeRef],
  );

  const syncLive3dZoomMode = useCallback(
    (map) => {
      if (usesHistoricalSnapshot) return;
      const zoom = Number(map?.getZoom?.() ?? map?.target?.getZoom?.() ?? KL_CENTER.zoom);
      const shouldEnter = zoom >= LIVE_3D_LANTERN_MIN_ZOOM;
      const shouldStay = live3dZoomModeRef.current && zoom >= LIVE_3D_LANTERN_MIN_ZOOM - 0.35;
      const next = shouldEnter || shouldStay;
      if (live3dZoomModeRef.current !== next) {
        live3dZoomModeRef.current = next;
        startTransition(() => {
          setIsLive3dLanternZoom(next);
        });
      }
    },
    [usesHistoricalSnapshot, live3dZoomModeRef, setIsLive3dLanternZoom],
  );

  // Historical mode keeps its own threshold: below it the map shows aggregate
  // issue columns, above it every lantern is drawn as a 3D pole.
  const syncHistoricalLanternZoomMode = useCallback(
    (map) => {
      if (!isHistoricalMode) return;
      const zoom = Number(map?.getZoom?.() ?? map?.target?.getZoom?.() ?? KL_CENTER.zoom);
      const shouldEnter = zoom >= HISTORICAL_LANTERN_MIN_ZOOM;
      const shouldStay =
        historicalLanternZoomModeRef.current && zoom >= HISTORICAL_LANTERN_MIN_ZOOM - 0.35;
      const next = shouldEnter || shouldStay;
      if (historicalLanternZoomModeRef.current !== next) {
        historicalLanternZoomModeRef.current = next;
        startTransition(() => {
          setIsHistoricalLanternZoom(next);
        });
      }
    },
    [isHistoricalMode, setIsHistoricalLanternZoom],
  );

  // Entering/leaving the historical timeline does not move the camera, so the
  // gate has to be evaluated against the zoom the map already sits at.
  useEffect(() => {
    if (!isHistoricalMode) return;
    syncHistoricalLanternZoomMode(mapRef.current);
  }, [isHistoricalMode, syncHistoricalLanternZoomMode, mapRef]);

  // Coming back to Live with the place kept (liveHistoricalCarry.js, user
  // 30 Nov 2026) does not move the camera either, so no settle runs: Live's
  // own gates -- poles, 3D poles and the area they are built for -- are read
  // off the zoom the map already sits at, or the lanterns stay hidden until
  // the operator nudges the map.
  useEffect(() => {
    if (usesHistoricalSnapshot) return;
    const map = mapRef.current;
    if (!map?.getZoom) return;
    syncFullMapZoomMode(map);
    syncLive3dZoomMode(map);
    if (live3dZoomModeRef.current) syncDetailedViewportBounds(map);
  }, [
    usesHistoricalSnapshot,
    syncFullMapZoomMode,
    syncLive3dZoomMode,
    syncDetailedViewportBounds,
    live3dZoomModeRef,
    mapRef,
  ]);

  const handleMoveStart = useCallback(
    (event) => {
      if (event?.initialCameraFit) return;
      mapMovingRef.current = true;
      suspendCameraHeavyLayers(event?.target);
      const canvas = event?.target?.getCanvas?.();
      if (canvas?.style.cursor) canvas.style.cursor = '';
      if (heartbeatCommitTimerRef.current) {
        window.clearTimeout(heartbeatCommitTimerRef.current);
        heartbeatCommitTimerRef.current = null;
        pendingHeartbeatsRef.current = latestHeartbeatSnapshotRef.current;
      }
      clearIssueAreaHover();
      clearIncidentMapHover();
      cancelCameraSettle();
      mapShellRef.current?.classList.add('map-camera-moving');
    },
    [
      cancelCameraSettle,
      clearIncidentMapHover,
      clearIssueAreaHover,
      suspendCameraHeavyLayers,
      heartbeatCommitTimerRef,
      latestHeartbeatSnapshotRef,
      mapMovingRef,
      mapShellRef,
      pendingHeartbeatsRef,
    ],
  );

  const handleMoveEnd = useCallback(
    (event) => {
      if (event?.initialCameraFit) return;
      cancelCameraSettle();
      const map = event.target;
      let settled = false;
      const hasDeferredCameraCommit = Boolean(
        pendingParliamentSelectionRef.current || pendingLanternNavigationRef.current,
      );
      if (!hasDeferredCameraCommit) {
        // Ordinary drags should look responsive as soon as the pointer is
        // released; data/viewport work can still wait for Mapbox idle below.
        mapMovingRef.current = false;
        mapShellRef.current?.classList.remove('map-camera-moving');
        setParliamentFlightActive(false);
      }

      const finishCameraSettle = () => {
        if (settled) return;
        settled = true;
        cancelCameraSettle();

        syncFullMapZoomMode(event.target);
        syncLive3dZoomMode(event.target);
        syncHistoricalLanternZoomMode(event.target);
        if (live3dZoomModeRef.current) {
          syncDetailedViewportBounds(event.target);
        }

        const pendingSelection = pendingParliamentSelectionRef.current;
        if (pendingSelection) {
          pendingParliamentSelectionRef.current = null;
          if (parliamentSelectionFrameRef.current) {
            window.clearTimeout(parliamentSelectionFrameRef.current);
            parliamentSelectionFrameRef.current = 0;
          }
          pendingSelection.apply();
        }

        commitPendingLanternNavigation();
        // Both commits above can clear the lantern-zoom flag (a selection
        // committed with the camera already at pole zoom); read it back from
        // the camera, which has stopped, so it is never left off down there.
        syncFullMapZoomMode(event.target);
        const pendingHeartbeats = pendingHeartbeatsRef.current;
        pendingHeartbeatsRef.current = null;
        const pendingOverview = pendingOverviewRef.current;
        if (pendingOverview) {
          pendingOverviewRef.current = null;
          commitOverviewSnapshotForScope(pendingOverview);
        }

        mapMovingRef.current = false;
        mapShellRef.current?.classList.remove('map-camera-moving');
        setParliamentFlightActive(false);
        resumeCameraHeavyLayers(map);
        if (pendingHeartbeats) queueHeartbeatSnapshot(pendingHeartbeats);
      };

      if (isHistoricalMode) syncHistoricalViewport(map);
      // A parliament selection waiting on this flight is applied the moment
      // the camera stops. Its data is already in hand, and waiting for `idle`
      // (or the fallback) only kept the operator looking at the in-flight
      // stand-ins for longer (user, 13 Nov: "load directly, without this
      // loading scene").
      if (pendingParliamentSelectionRef.current) {
        finishCameraSettle();
        return;
      }
      // `idle` means visible tiles and label placement are complete. A bounded
      // fallback prevents a slow/missing tile from delaying interaction.
      const idleHandler = () => finishCameraSettle();
      cameraIdleListenerRef.current = { map, handler: idleHandler };
      map.once('idle', idleHandler);
      cameraSettleTimerRef.current = window.setTimeout(finishCameraSettle, CAMERA_IDLE_FALLBACK_MS);
    },
    [
      cancelCameraSettle,
      commitOverviewSnapshotForScope,
      commitPendingLanternNavigation,
      isHistoricalMode,
      queueHeartbeatSnapshot,
      resumeCameraHeavyLayers,
      syncDetailedViewportBounds,
      syncFullMapZoomMode,
      syncHistoricalLanternZoomMode,
      syncHistoricalViewport,
      syncLive3dZoomMode,
      cameraIdleListenerRef,
      cameraSettleTimerRef,
      live3dZoomModeRef,
      mapMovingRef,
      mapShellRef,
      parliamentSelectionFrameRef,
      pendingHeartbeatsRef,
      pendingLanternNavigationRef,
      pendingOverviewRef,
      pendingParliamentSelectionRef,
      setParliamentFlightActive,
    ],
  );

  useEffect(
    () => () => {
      if (hoverFrameRef.current) cancelAnimationFrame(hoverFrameRef.current);
      if (parliamentSelectionFrameRef.current)
        window.clearTimeout(parliamentSelectionFrameRef.current);
      if (pendingParliamentCameraFallbackRef.current)
        window.clearTimeout(pendingParliamentCameraFallbackRef.current);
      if (parliamentLanternRevealTimerRef.current)
        window.clearTimeout(parliamentLanternRevealTimerRef.current);
      if (resetCommitFrameRef.current) window.cancelAnimationFrame(resetCommitFrameRef.current);
      if (resetSourceCleanupRef.current) {
        const pendingCleanup = resetSourceCleanupRef.current;
        if (pendingCleanup.type === 'idle') window.cancelIdleCallback(pendingCleanup.id);
        else window.clearTimeout(pendingCleanup.id);
      }
      if (lanternNavigationTimerRef.current) window.clearTimeout(lanternNavigationTimerRef.current);
      if (heartbeatCommitTimerRef.current) window.clearTimeout(heartbeatCommitTimerRef.current);
      if (wheelTimeoutRef.current) window.clearTimeout(wheelTimeoutRef.current);
      if (cameraLayerRestoreTimerRef.current)
        window.clearTimeout(cameraLayerRestoreTimerRef.current);
      cancelPendingGroupSelectionCommit();
      rightClickMoveCleanupRef.current?.();
      cancelCameraSettle();
      pendingParliamentSelectionRef.current = null;
      pendingLanternNavigationRef.current = null;
      pendingHeartbeatsRef.current = null;
      cameraLayerVisibilityRef.current.clear();
    },
    [
      cancelCameraSettle,
      cancelPendingGroupSelectionCommit,
      cameraLayerRestoreTimerRef,
      cameraLayerVisibilityRef,
      heartbeatCommitTimerRef,
      hoverFrameRef,
      lanternNavigationTimerRef,
      parliamentLanternRevealTimerRef,
      parliamentSelectionFrameRef,
      pendingHeartbeatsRef,
      pendingLanternNavigationRef,
      pendingParliamentCameraFallbackRef,
      pendingParliamentSelectionRef,
      resetCommitFrameRef,
      resetSourceCleanupRef,
      rightClickMoveCleanupRef,
      wheelTimeoutRef,
    ],
  );

  return {
    handleMoveEnd,
    handleMoveStart,
    syncFullMapZoomMode,
    syncLive3dZoomMode,
  };
}
