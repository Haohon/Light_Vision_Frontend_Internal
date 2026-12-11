import {
  FULL_MAP_LANTERN_ZOOM,
  PARLIAMENT_STEP_SETTLE_MS,
  emptyFeatureCollection,
  getIssueAreaFeatureKey,
  isLanternPickZoom,
} from '../mapViewSettings';
import { LANTERN_INTERACTION_LAYER_IDS } from '../mapConstants';
import { getParliamentName, normalizeName } from '../lanternAreas';
import { prefetchMapDetailOverview } from '../liveMapOverviewQuery';
import { useCallback, useMemo, useRef } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useMapPointer({
  focusedIssueArea,
  focusedIssueAreaGeoJson,
  hoverFrameRef,
  hoveredIncidentFeatureKeyRef,
  hoveredIssueAreaKeyRef,
  incidentMapTooltipRef,
  isHistoricalLanternZoom,
  isHistoricalMode,
  isIncidentMode,
  issueAreaTooltipRef,
  mapMovingRef,
  mapRef,
  mapShellRef,
  parliaments,
  queryClient,
  resetSelection,
  returnToParliamentView,
  rightClickMoveCleanupRef,
  selectedAffectedRoad,
  selectedAffectedStatus,
  selectedGroup,
  selectedNode,
  selectedParliament,
  selectedParliamentData,
  setMapType,
  showFullMapIssueBars,
  showsHistoricalLanterns,
  stepBackIncidentMap,
  usesHistoricalSnapshot,
  visualSelectedParliament,
  wheelActiveRef,
}) {
  const rightClickGestureRef = useRef(null);
  // When the right-click ladder last stepped back to the parliament view. A
  // second press arriving while that camera is still flying must not read the
  // not-yet-lowered zoom and repeat the same step.
  const parliamentStepAtRef = useRef(0);
  const lastHoverQueryTimeRef = useRef(0);

  // Right-drag is Mapbox's rotate gesture, so a right press only counts as a
  // click when it neither moved nor was held: without this, finishing a rotate
  // would throw the operator back to the full map.
  const trackRightClickStart = useCallback(
    (event) => {
      if (event.button !== 2) return;
      rightClickMoveCleanupRef.current?.();
      rightClickGestureRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        startedAt: performance.now(),
        moved: false,
      };

      const handleRightPointerMove = (moveEvent) => {
        const gesture = rightClickGestureRef.current;
        if (!gesture || !(moveEvent.buttons & 2)) return;
        const distance = Math.hypot(
          moveEvent.clientX - gesture.startX,
          moveEvent.clientY - gesture.startY,
        );
        if (distance > 8) gesture.moved = true;
      };
      const stopTracking = () => {
        window.removeEventListener('pointermove', handleRightPointerMove);
        window.removeEventListener('pointerup', stopTracking);
        window.removeEventListener('pointercancel', stopTracking);
        if (rightClickMoveCleanupRef.current === stopTracking) {
          rightClickMoveCleanupRef.current = null;
        }
      };
      rightClickMoveCleanupRef.current = stopTracking;
      window.addEventListener('pointermove', handleRightPointerMove, { passive: true });
      window.addEventListener('pointerup', stopTracking, { once: true });
      window.addEventListener('pointercancel', stopTracking, { once: true });
    },
    [rightClickMoveCleanupRef],
  );

  // Right-click steps the view out one level at a time: from inside a
  // parliament it returns to that parliament's own view, and from the
  // parliament view it leaves for the full map — so getting back out to the
  // city is two presses, not one. The browser menu is suppressed either way,
  // including after a rotate, so the OS menu never lands on top of the map.
  // Plain function, like resetSelection itself: it is a DOM prop on the shell,
  // never a hook dependency, so memoising it would only force resetSelection
  // into a useCallback it does not otherwise need.
  const handleMapContextMenu = (event) => {
    event.preventDefault();
    rightClickMoveCleanupRef.current?.();
    const gesture = rightClickGestureRef.current;
    const pressDuration = gesture ? performance.now() - gesture.startedAt : 0;
    const isQuickRightClick = gesture && !gesture.moved && pressDuration <= 420;
    rightClickGestureRef.current = null;
    if (!isQuickRightClick) return;

    // Which rung to step off is read from the map itself rather than from a
    // press counter, so the ladder always starts where the operator actually
    // is: a selection inside the parliament, or a camera pushed down to
    // lantern zoom, both still count as "deeper than the parliament view".
    const currentZoom = mapRef.current?.getZoom?.();
    // Incidents keeps its own area and lantern picks; same ladder, same guard
    // against a second press while the camera is still flying back.
    if (isIncidentMode && stepBackIncidentMap) {
      const step = stepBackIncidentMap({
        zoom: currentZoom,
        stillFlying: performance.now() - parliamentStepAtRef.current < PARLIAMENT_STEP_SETTLE_MS,
      });
      parliamentStepAtRef.current = step === 'area' ? performance.now() : 0;
      return;
    }
    const isDeeperThanParliamentView = Boolean(
      selectedGroup ||
        selectedNode ||
        focusedIssueArea ||
        selectedAffectedRoad ||
        selectedAffectedStatus ||
        (Number.isFinite(currentZoom) && currentZoom >= FULL_MAP_LANTERN_ZOOM),
    );
    const parliamentStepStillFlying =
      performance.now() - parliamentStepAtRef.current < PARLIAMENT_STEP_SETTLE_MS;
    if (
      selectedParliament &&
      selectedParliamentData &&
      isDeeperThanParliamentView &&
      !parliamentStepStillFlying
    ) {
      parliamentStepAtRef.current = performance.now();
      returnToParliamentView();
      return;
    }
    parliamentStepAtRef.current = 0;
    resetSelection();
  };

  const changeMapType = (type) => {
    setMapType(type);
    if (mapRef.current) {
      if (type === '3d') {
        mapRef.current.easeTo({ pitch: 60, bearing: -17.6, duration: 1500 });
      } else {
        mapRef.current.easeTo({ pitch: 0, bearing: 0, duration: 1000 });
      }
    }
  };

  const interactiveLayerIds = useMemo(() => {
    if (isIncidentMode) {
      // The areas too: a click on one picks it (user, 7 Dec 2026).
      return ['incident-night-hit-area', 'incident-night-core', 'parliament-fill'];
    }
    const layers = ['parliament-fill'];
    if (showFullMapIssueBars) {
      layers.push('issue-area-column');
    }
    if (showsHistoricalLanterns) {
      layers.push(...LANTERN_INTERACTION_LAYER_IDS);
    } else if (isHistoricalMode) {
      layers.push('historical-issue-area-column');
      if (isHistoricalLanternZoom) {
        layers.push(
          'historical-issue-lantern-shadow',
          'historical-issue-lantern-base',
          'historical-issue-lantern-pole',
          'historical-issue-lantern-collar',
          'historical-issue-lantern-arm',
          'historical-issue-lantern-head',
          'historical-issue-lantern-glass',
        );
      }
    }
    if (focusedIssueAreaGeoJson.features.length > 0) {
      layers.push('focused-issue-area-fill');
    }
    // Always listed on the live map; whether they can be picked is decided by
    // the camera's own zoom at the moment of the click or hover
    // (isLanternPickZoom), never by isFullMapLanternZoom.
    if (!usesHistoricalSnapshot) {
      layers.push(...LANTERN_INTERACTION_LAYER_IDS);
    }
    return layers;
  }, [
    focusedIssueAreaGeoJson,
    isHistoricalLanternZoom,
    isHistoricalMode,
    isIncidentMode,
    showFullMapIssueBars,
    showsHistoricalLanterns,
    usesHistoricalSnapshot,
  ]);

  const queryInteractiveFeatures = useCallback(
    (event, forHover = false) => {
      const map = event.target;
      if (!map || !event.point) return [];

      // For hover, skip the expensive 3D fill-extrusion layers to maintain 60FPS
      const pickLanterns = isLanternPickZoom(map);
      const layersToQuery = (
        forHover
          ? interactiveLayerIds.filter((id) => !id.startsWith('lantern-3d-'))
          : interactiveLayerIds
      ).filter((id) => pickLanterns || !LANTERN_INTERACTION_LAYER_IDS.includes(id));

      const availableLayers = layersToQuery.filter((layerId) => map.getLayer(layerId));
      if (!availableLayers.length) return [];
      const radius = isHistoricalMode || isIncidentMode ? 8 : 3;
      const box = [
        [event.point.x - radius, event.point.y - radius],
        [event.point.x + radius, event.point.y + radius],
      ];
      return map.queryRenderedFeatures(box, { layers: availableLayers });
    },
    [interactiveLayerIds, isHistoricalMode, isIncidentMode],
  );

  // A pointer press lands before the click, and on touch there is no hover
  // pass at all. Warming the parliament under the pointer here means the
  // selection usually finds its snapshot already cached instead of opening on
  // an empty map.
  const prefetchParliamentAtPointer = useCallback(
    (event) => {
      if (isIncidentMode) return;
      // Inside an area of the live map a click never changes area (onClick).
      if (!usesHistoricalSnapshot && visualSelectedParliament) return;
      const parliamentFeature = queryInteractiveFeatures(event, true).find(
        (feature) => feature.layer?.id === 'parliament-fill',
      );
      if (!parliamentFeature) return;
      const parliamentKey = normalizeName(getParliamentName(parliamentFeature));
      if (!parliaments.some((parliament) => parliament.key === parliamentKey)) return;
      void prefetchMapDetailOverview(queryClient, parliamentKey);
    },
    [
      isIncidentMode,
      parliaments,
      queryClient,
      queryInteractiveFeatures,
      usesHistoricalSnapshot,
      visualSelectedParliament,
    ],
  );

  const onMouseMove = useCallback(
    (e) => {
      if (
        wheelActiveRef.current ||
        mapMovingRef.current ||
        e.target?.isMoving?.() ||
        e.target?.isZooming?.() ||
        e.target?.isRotating?.()
      )
        return;
      const canvas = e.target?.getCanvas?.();
      if (!canvas) return;
      if (hoverFrameRef.current) return;
      const pointerPoint = e.point ? { x: e.point.x, y: e.point.y } : null;
      hoverFrameRef.current = requestAnimationFrame(() => {
        hoverFrameRef.current = 0;

        // Instantly move an already-visible tooltip without reconciling React on
        // every pointer frame. Feature hit-testing remains throttled below.
        if (
          (hoveredIssueAreaKeyRef.current || hoveredIncidentFeatureKeyRef.current) &&
          pointerPoint
        ) {
          mapShellRef.current?.style.setProperty('--map-tooltip-x', `${pointerPoint.x + 18}px`);
          mapShellRef.current?.style.setProperty('--map-tooltip-y', `${pointerPoint.y + 18}px`);
        }

        // Pointer hit-testing does not need display-frame frequency. Keeping it
        // near 12fps preserves a responsive cursor while leaving more main-thread
        // time for Mapbox camera rendering.
        const now = performance.now();
        if (now - lastHoverQueryTimeRef.current < 80) return;
        lastHoverQueryTimeRef.current = now;

        const features = queryInteractiveFeatures(e, true);
        const nextCursor = features.length ? 'pointer' : '';
        if (canvas.style.cursor !== nextCursor) canvas.style.cursor = nextCursor;

        // A direct map click does not pass through the sidebar's hover handler.
        // Start loading a parliament as soon as its boundary is under the
        // pointer, so the complete node set is commonly ready by the click.
        if (!isIncidentMode && (usesHistoricalSnapshot || !visualSelectedParliament)) {
          const parliamentFeature = features.find(
            (feature) => feature.layer?.id === 'parliament-fill',
          );
          if (parliamentFeature) {
            const parliamentKey = normalizeName(getParliamentName(parliamentFeature));
            if (parliaments.some((parliament) => parliament.key === parliamentKey)) {
              void prefetchMapDetailOverview(queryClient, parliamentKey);
            }
          }
        }

        const incidentFeature = isIncidentMode
          ? features.find(
              (feature) =>
                feature.properties?.cluster ||
                feature.properties?.marker_kind === 'incident_group' ||
                feature.properties?.marker_kind === 'incident_lantern' ||
                feature.properties?.kind === 'incident_group' ||
                feature.properties?.kind === 'incident_lantern' ||
                feature.properties?.asset_id,
            )
          : null;
        const issueAreaFeature =
          !incidentFeature &&
          features.find(
            (feature) =>
              feature.layer.id === 'issue-area-column' ||
              feature.layer.id === 'historical-issue-area-column' ||
              feature.layer.id === 'focused-issue-area-fill',
          );

        if (
          pointerPoint &&
          ((!hoveredIssueAreaKeyRef.current && issueAreaFeature) ||
            (!hoveredIncidentFeatureKeyRef.current && incidentFeature))
        ) {
          mapShellRef.current?.style.setProperty('--map-tooltip-x', `${pointerPoint.x + 18}px`);
          mapShellRef.current?.style.setProperty('--map-tooltip-y', `${pointerPoint.y + 18}px`);
        }

        const incidentProperties = incidentFeature?.properties || {};
        const nextIncidentHoverKey = incidentFeature
          ? [
              incidentProperties.cluster
                ? 'cluster'
                : incidentProperties.marker_kind || incidentProperties.kind,
              incidentProperties.cluster_id ?? incidentProperties.incident_id ?? '',
              incidentProperties.asset_id ?? '',
            ].join(':')
          : '';
        if (hoveredIncidentFeatureKeyRef.current !== nextIncidentHoverKey) {
          hoveredIncidentFeatureKeyRef.current = nextIncidentHoverKey;
          incidentMapTooltipRef.current?.update(
            incidentFeature
              ? {
                  type: 'Feature',
                  geometry: incidentFeature.geometry,
                  properties: {
                    ...incidentProperties,
                    kind: incidentProperties.cluster
                      ? 'cluster'
                      : incidentProperties.marker_kind || incidentProperties.kind,
                  },
                }
              : null,
            incidentFeature && pointerPoint ? pointerPoint : null,
          );
        }

        const nextHoverKey = getIssueAreaFeatureKey(issueAreaFeature);
        if (hoveredIssueAreaKeyRef.current !== nextHoverKey) {
          hoveredIssueAreaKeyRef.current = nextHoverKey;
          const feature = issueAreaFeature
            ? {
                type: 'Feature',
                geometry: issueAreaFeature.geometry,
                properties: issueAreaFeature.properties,
              }
            : null;

          issueAreaTooltipRef.current?.update(
            feature,
            issueAreaFeature && pointerPoint ? pointerPoint : null,
          );
          if (mapRef.current) {
            const source = mapRef.current.getSource('issue-area-hover-source');
            if (source)
              source.setData(
                feature
                  ? { type: 'FeatureCollection', features: [feature] }
                  : emptyFeatureCollection,
              );
          }
        }
      });
    },
    [
      isIncidentMode,
      parliaments,
      queryClient,
      queryInteractiveFeatures,
      usesHistoricalSnapshot,
      visualSelectedParliament,
      hoverFrameRef,
      hoveredIncidentFeatureKeyRef,
      hoveredIssueAreaKeyRef,
      incidentMapTooltipRef,
      issueAreaTooltipRef,
      mapMovingRef,
      mapRef,
      mapShellRef,
      wheelActiveRef,
    ],
  );

  return {
    changeMapType,
    handleMapContextMenu,
    onMouseMove,
    prefetchParliamentAtPointer,
    queryInteractiveFeatures,
    trackRightClickStart,
  };
}
