import { startTransition, useCallback } from 'react';
import { incidentNightBounds } from '../../incidents/incidentNightMap';
import { normalizeName } from '../lanternAreas';
import { MAP_LEVEL, getLevelOrientation } from '../mapCameraFraming';
import {
  FULL_MAP_LANTERN_ZOOM,
  PARLIAMENT_CAMERA_DURATION_MS,
  isAtLanternPoleZoom,
  smoothCameraEasing,
} from '../mapViewSettings';
import { incidentStepBack, unionBounds } from '../incidentMapSteps';

/*
 * The Incidents map's click steps, the same as the Live and Historical maps'
 * (user, 7 Dec 2026: "make it the same left and right click flow as live and
 * historical"):
 *   left click an area      -> that area's view, as picking it in the list
 *   left click again inside -> down to the lanterns at that spot (the Live
 *                              map's own fly), wherever the click lands:
 *                              an area's faults run past its boundary
 *   right click             -> one step back: the lanterns, a group or a picked
 *                              lantern -> the area's view -> the whole city
 *
 * The area's view is the Live map's parliament view -- flat, the boundary
 * framed -- widened to take in the area's own fault lights. It used to frame
 * the lights alone at a tilt: an area with one light was then already at
 * lantern depth, so a right click could never tell the area's view from the
 * lanterns.
 */

export default function useIncidentMapSteps({
  cameraPaddingRef,
  clearIncidentMapHover,
  flyToLanternLevel,
  incidentNight,
  mapRef,
  parliaments,
  resetToDefaultCamera,
}) {
  const { night, hierarchy, selection, selectedId, selectParliament, selectGroup, setSelectedId } =
    incidentNight;

  // The area's view: its boundary and its fault lights, flat, as the Live
  // map frames a parliament.
  const frameIncidentArea = useCallback(
    (name) => {
      const map = mapRef.current;
      if (!map?.fitBounds || !name) return;
      const key = normalizeName(name);
      const boundary = parliaments.find((parliament) => parliament.key === key)?.bbox || null;
      const lights = incidentNightBounds(
        night.records.filter((record) => normalizeName(record.parliament || '') === key),
      );
      const bounds = unionBounds(
        boundary,
        lights
          ? [
              [lights.west, lights.south],
              [lights.east, lights.north],
            ]
          : null,
      );
      if (!bounds) return;
      map.fitBounds(bounds, {
        padding: cameraPaddingRef.current,
        duration: PARLIAMENT_CAMERA_DURATION_MS,
        ...getLevelOrientation(MAP_LEVEL.PARLIAMENT),
        easing: smoothCameraEasing,
        essential: true,
      });
    },
    [cameraPaddingRef, mapRef, night.records, parliaments],
  );

  // Picking an area, from the list or on the map; none goes back to the city.
  const selectIncidentArea = useCallback(
    (name) => {
      startTransition(() => selectParliament(name || null));
      clearIncidentMapHover();
      if (!name) {
        resetToDefaultCamera(650);
        return;
      }
      frameIncidentArea(name);
    },
    [clearIncidentMapHover, frameIncidentArea, resetToDefaultCamera, selectParliament],
  );

  // The night's own name for a boundary on the map ("BANDAR TUN RAZAK" is
  // the list's "Bandar Tun Razak").
  const areaNameOf = useCallback(
    (boundaryName) => {
      const key = normalizeName(boundaryName || '');
      if (!key) return null;
      return (
        hierarchy.find((item) => normalizeName(item.parliament) === key)?.parliament || boundaryName
      );
    },
    [hierarchy],
  );

  // A left click that hit no fault light.
  const clickIncidentGround = useCallback(
    (event, parliamentFeatureName) => {
      setSelectedId(null);
      clearIncidentMapHover();
      if (selection.parliament) {
        // Already down among the lanterns: a click on bare ground is a miss.
        if (isAtLanternPoleZoom(event.target)) return;
        flyToLanternLevel(event.lngLat?.lng, event.lngLat?.lat);
        return;
      }
      const name = areaNameOf(parliamentFeatureName);
      if (name) selectIncidentArea(name);
    },
    [
      areaNameOf,
      clearIncidentMapHover,
      flyToLanternLevel,
      selectIncidentArea,
      selection.parliament,
      setSelectedId,
    ],
  );

  // A right click: returns the step taken, 'area' or 'city'.
  const stepBackIncidentMap = useCallback(
    ({ zoom, stillFlying }) => {
      const deeper = Boolean(
        selectedId || selection.groupId || (Number.isFinite(zoom) && zoom >= FULL_MAP_LANTERN_ZOOM),
      );
      const step = incidentStepBack({ area: selection.parliament, deeper, stillFlying });
      clearIncidentMapHover();
      if (step === 'area') {
        // Keeps the area; drops the group and the picked lantern with it.
        startTransition(() => selectGroup(null));
        frameIncidentArea(selection.parliament);
        return step;
      }
      startTransition(() => {
        selectParliament(null);
        setSelectedId(null);
      });
      resetToDefaultCamera(650);
      return step;
    },
    [
      clearIncidentMapHover,
      frameIncidentArea,
      resetToDefaultCamera,
      selectGroup,
      selectParliament,
      selectedId,
      selection.groupId,
      selection.parliament,
      setSelectedId,
    ],
  );

  return { clickIncidentGround, selectIncidentArea, stepBackIncidentMap };
}
