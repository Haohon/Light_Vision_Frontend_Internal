import {
  AREA_FOCUS_ZOOM,
  CAMERA_IDLE_FALLBACK_MS,
  GROUP_CAMERA_DURATION_MS,
  LANTERN_CAMERA_DURATION_MS,
  emptyFeatureCollection,
  smoothCameraEasing,
} from '../mapViewSettings';
import { LIVE_3D_LANTERN_MIN_ZOOM } from '../mapConstants';
import { MAP_LEVEL, getLevelOrientation } from '../mapCameraFraming';
import { asArray } from '../../../api/client';
import { getDeviceBounds, normalizeName } from '../lanternAreas';
import { getGroupName, getNodeZone, isDeviceInGroup } from '../lanternIdentity';
import { getLanternPosition } from '../geometry/index.js';
import { startTransition, useCallback } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useLanternSelection({
  cameraPaddingRef,
  cancelCameraSettle,
  cancelPendingGroupSelectionCommit,
  cancelPendingLanternNavigation,
  fitToAllLanterns,
  groupSelectionCommitSequenceRef,
  isHistoricalMode,
  lanternNavigationSequenceRef,
  lanternNavigationTimerRef,
  lanterns,
  mapMovingRef,
  mapRef,
  mapShellRef,
  panelLanterns,
  parliamentSelectionFrameRef,
  parliamentTransitionLanternsRef,
  parliaments,
  pendingLanternNavigationRef,
  pendingParliamentSelectionRef,
  selectParliament,
  selectedAffectedRoad,
  selectedGroup,
  selectedParliament,
  selectedParliamentData,
  setFocusedIssueArea,
  setHoveredNode,
  setIsFullMapLanternZoom,
  setIsLanternDetailExpanded,
  setOpenDataSections,
  setParliamentFlightActive,
  setParliamentVisualTarget,
  setSelectedAffectedRoad,
  setSelectedAffectedStatus,
  setSelectedFreshness,
  setSelectedGroup,
  setSelectedMapStatuses,
  setSelectedNode,
  setSelectedParliament,
  setSelectedWarning,
  setShowContextPanel,
  zoomModeRef,
}) {
  const selectGroup = useCallback(
    (group) => {
      const parliamentKey = normalizeName(
        group.parliamentName ||
          group.devices?.[0]?.parlimen ||
          group.devices?.[0]?.parliament ||
          '',
      );
      const isSelected =
        selectedGroup === group.name && (!parliamentKey || selectedParliament === parliamentKey);
      const groupDevices = asArray(group.devices).length
        ? asArray(group.devices)
        : panelLanterns.filter((device) => isDeviceInGroup(device, group.name));

      cancelPendingLanternNavigation();
      cancelCameraSettle();
      const map = mapRef.current;
      if (parliamentSelectionFrameRef.current) {
        window.clearTimeout(parliamentSelectionFrameRef.current);
        parliamentSelectionFrameRef.current = 0;
      }
      cancelPendingGroupSelectionCommit();
      pendingParliamentSelectionRef.current = null;
      setParliamentVisualTarget(null);
      if (map?.isMoving?.()) map.stop();

      const runGroupCameraTransition = (commit, navigate, duration) => {
        const commitSequence = groupSelectionCommitSequenceRef.current;
        const apply = () => {
          if (groupSelectionCommitSequenceRef.current !== commitSequence) return;
          startTransition(commit);
        };
        if (!map) {
          apply();
          return;
        }

        // Clear only the hover payload. Visible map layers and their sources stay
        // mounted for the entire transition so movement never blanks the map.
        ['issue-area-hover-source'].forEach((sourceId) => {
          try {
            map.getSource(sourceId)?.setData(emptyFeatureCollection);
          } catch (_) {
            // A source may be replaced while a previous selection settles.
          }
        });

        mapMovingRef.current = true;
        mapShellRef.current?.classList.add('map-camera-moving');
        pendingParliamentSelectionRef.current = { apply };
        navigate(map);

        const commitWhenCameraStops = () => {
          if (pendingParliamentSelectionRef.current?.apply !== apply) return;
          if (map.isMoving?.()) {
            parliamentSelectionFrameRef.current = window.setTimeout(
              commitWhenCameraStops,
              CAMERA_IDLE_FALLBACK_MS,
            );
            return;
          }
          pendingParliamentSelectionRef.current = null;
          apply();
          mapMovingRef.current = false;
          mapShellRef.current?.classList.remove('map-camera-moving');
          setParliamentFlightActive(false);
          parliamentSelectionFrameRef.current = 0;
        };
        parliamentSelectionFrameRef.current = window.setTimeout(
          commitWhenCameraStops,
          duration + CAMERA_IDLE_FALLBACK_MS + 100,
        );
      };

      if (isSelected) {
        const duration = GROUP_CAMERA_DURATION_MS;
        runGroupCameraTransition(
          () => {
            setSelectedGroup(null);
            setSelectedAffectedRoad(null);
            setSelectedAffectedStatus(null);
            setSelectedNode(null);
            setFocusedIssueArea(null);
            setIsLanternDetailExpanded(false);
            setOpenDataSections((current) => ({ ...current, lanterns: false }));
          },
          (activeMap) => {
            if (!selectedParliamentData?.bbox) return;
            // Deselecting a group steps back up to the parliament, so it takes
            // the parliament's own 2D framing.
            activeMap.fitBounds(selectedParliamentData.bbox, {
              padding: cameraPaddingRef.current,
              duration,
              ...getLevelOrientation(MAP_LEVEL.PARLIAMENT),
              easing: smoothCameraEasing,
              essential: true,
            });
          },
          duration,
        );
        return;
      }

      const bounds = getDeviceBounds(groupDevices);
      const duration = GROUP_CAMERA_DURATION_MS;
      runGroupCameraTransition(
        () => {
          if (
            parliamentKey &&
            selectedParliament !== parliamentKey &&
            parliaments.some((parliament) => parliament.key === parliamentKey)
          ) {
            setSelectedParliament(parliamentKey);
          }
          setSelectedGroup(group.name);
          setSelectedAffectedRoad(null);
          setSelectedAffectedStatus(null);
          // A group selection represents every registered member. Do not carry a
          // previous map filter into the group view and silently hide part of the
          // selected set -- freshness included, for the same reason.
          setSelectedMapStatuses([]);
          setSelectedFreshness(null);
          setSelectedWarning(null);
          setSelectedNode(null);
          setFocusedIssueArea(null);
          setIsLanternDetailExpanded(false);
          setShowContextPanel(true);
          setOpenDataSections((current) => ({ ...current, lanterns: true }));
        },
        (activeMap) => {
          if (!bounds) return;
          zoomModeRef.current = false;
          activeMap.fitBounds(bounds, {
            padding: cameraPaddingRef.current,
            duration,
            // Match the static depth an area reaches when it is opened from the
            // map, so a small area picked from the list frames identically.
            maxZoom: AREA_FOCUS_ZOOM,
            ...getLevelOrientation(MAP_LEVEL.GROUP),
            easing: smoothCameraEasing,
            essential: true,
          });
        },
        duration,
      );
    },
    [
      cancelCameraSettle,
      cancelPendingGroupSelectionCommit,
      cancelPendingLanternNavigation,
      panelLanterns,
      parliaments,
      selectedGroup,
      selectedParliament,
      selectedParliamentData,
      cameraPaddingRef,
      groupSelectionCommitSequenceRef,
      mapMovingRef,
      mapRef,
      mapShellRef,
      parliamentSelectionFrameRef,
      pendingParliamentSelectionRef,
      setFocusedIssueArea,
      setIsLanternDetailExpanded,
      setOpenDataSections,
      setParliamentFlightActive,
      setParliamentVisualTarget,
      setSelectedAffectedRoad,
      setSelectedAffectedStatus,
      setSelectedFreshness,
      setSelectedGroup,
      setSelectedMapStatuses,
      setSelectedNode,
      setSelectedParliament,
      setSelectedWarning,
      setShowContextPanel,
      zoomModeRef,
    ],
  );

  const commitPendingLanternNavigation = useCallback(
    (navigationId = null) => {
      const pending = pendingLanternNavigationRef.current;
      if (!pending || (navigationId !== null && pending.id !== navigationId)) return;
      pendingLanternNavigationRef.current = null;
      if (lanternNavigationTimerRef.current) {
        window.clearTimeout(lanternNavigationTimerRef.current);
        lanternNavigationTimerRef.current = null;
      }
      // Cleared with its ref, or the next settle could never set it back: the
      // sync only writes the state when the ref changes.
      if (pending.parliamentKey) zoomModeRef.current = false;
      startTransition(() => {
        if (pending.parliamentKey) {
          // Opened from outside its area (the navigator search, a city-wide
          // list): commit the area and group together with the lantern, the
          // way selectParliament + selectGroup would have.
          setIsFullMapLanternZoom(false);
          setSelectedParliament(pending.parliamentKey);
          setSelectedGroup(pending.groupName || null);
          setFocusedIssueArea(null);
        }
        setSelectedNode(pending.node);
        setIsLanternDetailExpanded(true);
        // Keep selectedGroup so the list stays scoped and does not expand to
        // every lantern in the parliament during an individual fly-to.
        setSelectedAffectedRoad(null);
        setSelectedAffectedStatus(null);
        setHoveredNode(null);
      });
    },
    [
      lanternNavigationTimerRef,
      pendingLanternNavigationRef,
      setFocusedIssueArea,
      setHoveredNode,
      setIsFullMapLanternZoom,
      setIsLanternDetailExpanded,
      setSelectedAffectedRoad,
      setSelectedAffectedStatus,
      setSelectedGroup,
      setSelectedNode,
      setSelectedParliament,
      zoomModeRef,
    ],
  );

  // `keepCamera` opens the detail panel without touching the camera. Clicking a
  // pole that is already on screen is a selection, not a navigation: flying to
  // it would recentre, reset the pitch/bearing the operator had dragged to, and
  // — because the fly-to clamps to LIVE_3D_LANTERN_MIN_ZOOM + 0.5 — pull the
  // view back out whenever they were already closer than that.
  const openLanternDetails = useCallback(
    (node, options = {}) => {
      const position = getLanternPosition(node);
      const map = mapRef.current;
      const keepCamera = options?.keepCamera === true;

      cancelPendingLanternNavigation();
      if (map?.isMoving?.() && !keepCamera) map.stop();

      /*
       * Open the lantern's AREA when it is not the one on screen.
       *
       * Without this a lantern picked from the navigator search while no area
       * is selected flew the camera to an empty street: the city view draws,
       * at pole zoom, only the faults under an issue column's hex cell
       * (lanternHexScope), so the chosen lantern and every neighbour were
       * filtered out and nothing could carry the selection ring. Naming the
       * area as the visual target NOW -- not at camera settle -- mounts its
       * scoped query and the position-index paint during the flight, exactly
       * as selectParliament does, so the network is there when the camera
       * lands. A pole clicked on the map (keepCamera) is already on screen.
       */
      const nodeAreaName = node?.parlimen || node?.parliament || getNodeZone(node);
      const nodeAreaKey = !keepCamera && nodeAreaName ? normalizeName(nodeAreaName) : '';
      const parliamentKey =
        nodeAreaKey &&
        nodeAreaKey !== selectedParliament &&
        parliaments.some((parliament) => parliament.key === nodeAreaKey)
          ? nodeAreaKey
          : null;
      if (parliamentKey) {
        parliamentTransitionLanternsRef.current = lanterns;
        setParliamentVisualTarget(parliamentKey);
      }

      const navigationId = lanternNavigationSequenceRef.current + 1;
      lanternNavigationSequenceRef.current = navigationId;
      pendingLanternNavigationRef.current = {
        id: navigationId,
        node,
        parliamentKey,
        groupName: parliamentKey ? getGroupName(node) : null,
      };
      setHoveredNode(null);

      if (position && map && !keepCamera) {
        const currentZoom = Number(map.getZoom?.() ?? LIVE_3D_LANTERN_MIN_ZOOM);
        const targetZoom = Math.min(
          LIVE_3D_LANTERN_MIN_ZOOM + 0.5,
          Math.max(currentZoom, LIVE_3D_LANTERN_MIN_ZOOM),
        );
        const duration = LANTERN_CAMERA_DURATION_MS;
        map.flyTo({
          center: position,
          zoom: targetZoom,
          pitch: 60,
          bearing: -17.6,
          duration,
          curve: 1.35,
          easing: smoothCameraEasing,
          essential: true,
        });
        const finishWhenSettled = () => {
          if (pendingLanternNavigationRef.current?.id !== navigationId) return;
          if (map.isMoving?.()) {
            lanternNavigationTimerRef.current = window.setTimeout(finishWhenSettled, 120);
            return;
          }
          commitPendingLanternNavigation(navigationId);
        };
        lanternNavigationTimerRef.current = window.setTimeout(finishWhenSettled, duration + 220);
        return;
      }

      commitPendingLanternNavigation(navigationId);
    },
    [
      cancelPendingLanternNavigation,
      commitPendingLanternNavigation,
      lanterns,
      parliaments,
      selectedParliament,
      lanternNavigationSequenceRef,
      lanternNavigationTimerRef,
      mapRef,
      parliamentTransitionLanternsRef,
      pendingLanternNavigationRef,
      setHoveredNode,
      setParliamentVisualTarget,
    ],
  );

  const clearLanternSelection = useCallback(() => {
    cancelPendingLanternNavigation();
    setSelectedNode(null);
    setIsLanternDetailExpanded(false);
    setHoveredNode(null);
  }, [cancelPendingLanternNavigation, setHoveredNode, setIsLanternDetailExpanded, setSelectedNode]);

  const clearBlackoutSelection = useCallback(() => {
    if (selectedParliamentData) {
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
      setFocusedIssueArea(null);
      setIsLanternDetailExpanded(false);
      setHoveredNode(null);
    });
    fitToAllLanterns(800);
  }, [
    fitToAllLanterns,
    selectParliament,
    selectedParliamentData,
    setFocusedIssueArea,
    setHoveredNode,
    setIsLanternDetailExpanded,
    setParliamentVisualTarget,
    setSelectedAffectedRoad,
    setSelectedAffectedStatus,
    setSelectedGroup,
    setSelectedNode,
    setSelectedParliament,
  ]);

  // A blackout outline's card or pin: frame the outline. On the live map it
  // also picks the group, the same as its row in Blackout Groups (and a
  // second press clears it, as the row does).
  const focusBlackoutZone = useCallback(
    (zone) => {
      if (!zone?.id) return;
      if (!isHistoricalMode && selectedAffectedRoad === zone.id) {
        clearBlackoutSelection();
        return;
      }
      cancelPendingLanternNavigation();
      const map = mapRef.current;
      if (map && zone.bounds) {
        if (!isHistoricalMode) zoomModeRef.current = false;
        map.fitBounds(zone.bounds, {
          padding: cameraPaddingRef.current,
          duration: 900,
          maxZoom: 18,
          ...(isHistoricalMode ? {} : { pitch: 54, bearing: -18 }),
          easing: smoothCameraEasing,
          essential: true,
        });
      }
      if (isHistoricalMode) return;
      clearLanternSelection();
      setShowContextPanel(true);
      startTransition(() => {
        setIsFullMapLanternZoom(false);
        setSelectedAffectedRoad(zone.id);
        setSelectedAffectedStatus(null);
        setSelectedGroup(null);
        setOpenDataSections((sections) =>
          sections.blackout ? sections : { ...sections, blackout: true },
        );
      });
    },
    [
      cancelPendingLanternNavigation,
      clearBlackoutSelection,
      clearLanternSelection,
      isHistoricalMode,
      selectedAffectedRoad,
      cameraPaddingRef,
      mapRef,
      setIsFullMapLanternZoom,
      setOpenDataSections,
      setSelectedAffectedRoad,
      setSelectedAffectedStatus,
      setSelectedGroup,
      setShowContextPanel,
      zoomModeRef,
    ],
  );

  // A late power ON outline's card or pin: frame the outline, as zooming to
  // it by hand would. It picks nothing -- Late power ON stays the filter.
  const focusLatePowerOnZone = useCallback(
    (zone) => {
      const map = mapRef.current;
      if (!map || !zone?.bounds) return;
      cancelPendingLanternNavigation();
      map.fitBounds(zone.bounds, {
        padding: cameraPaddingRef.current,
        duration: 900,
        maxZoom: 18,
        pitch: 54,
        bearing: -18,
        easing: smoothCameraEasing,
        essential: true,
      });
    },
    [cameraPaddingRef, cancelPendingLanternNavigation, mapRef],
  );

  return {
    commitPendingLanternNavigation,
    focusBlackoutZone,
    focusLatePowerOnZone,
    openLanternDetails,
    selectGroup,
  };
}
