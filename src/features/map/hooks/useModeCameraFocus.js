import {
  HISTORICAL_GROUP_FOCUS_BEARING,
  HISTORICAL_GROUP_FOCUS_PITCH,
  HISTORICAL_GROUP_FOCUS_ZOOM,
  HISTORICAL_GROUP_MAX_FOCUS_ZOOM,
} from '../historicalMapView';
import { hasUsableIncidentCoordinates } from '../../incidents/incidentNightMap';
import { smoothCameraEasing } from '../mapViewSettings';
import { useCallback } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useModeCameraFocus({ cameraPaddingRef, mapRef }) {
  // Frame a historical group so every lantern in it is on screen. A group
  // along a long or curved road has its middle on empty ground, so a close
  // zoom at the middle of its bounds can show none of its lanterns. The
  // bounds are fitted at the tilt and heading the camera ends at
  // (cameraForBounds, pitch-aware), with no floor, and never closer than
  // HISTORICAL_GROUP_MAX_FOCUS_ZOOM.
  const focusHistoricalGroup = useCallback(
    (bounds) => {
      const map = mapRef.current;
      if (!map || !bounds) return;
      const [[west, south], [east, north]] = bounds;
      if (![west, south, east, north].every(Number.isFinite)) return;

      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const isSinglePoint = west === east && south === north;

      if (isSinglePoint) {
        map.flyTo({
          center: [west, south],
          zoom: HISTORICAL_GROUP_FOCUS_ZOOM,
          pitch: HISTORICAL_GROUP_FOCUS_PITCH,
          bearing: HISTORICAL_GROUP_FOCUS_BEARING,
          duration: reduceMotion ? 0 : 900,
          essential: true,
        });
        return;
      }

      const box = [
        [west, south],
        [east, north],
      ];
      let camera = null;
      try {
        camera = map.cameraForBounds(box, {
          padding: cameraPaddingRef.current,
          pitch: HISTORICAL_GROUP_FOCUS_PITCH,
          bearing: HISTORICAL_GROUP_FOCUS_BEARING,
          maxZoom: HISTORICAL_GROUP_MAX_FOCUS_ZOOM,
        });
      } catch {
        camera = null;
      }
      if (!camera?.center || !Number.isFinite(Number(camera.zoom))) {
        // No camera for these bounds (padding wider than the map): fit them
        // flat, which needs no tilt maths.
        map.fitBounds(box, {
          padding: cameraPaddingRef.current,
          maxZoom: HISTORICAL_GROUP_MAX_FOCUS_ZOOM,
          duration: reduceMotion ? 0 : 800,
          essential: true,
        });
        return;
      }

      map.easeTo({
        center: camera.center,
        zoom: Math.min(HISTORICAL_GROUP_MAX_FOCUS_ZOOM, Number(camera.zoom)),
        pitch: HISTORICAL_GROUP_FOCUS_PITCH,
        bearing: HISTORICAL_GROUP_FOCUS_BEARING,
        duration: reduceMotion ? 0 : 800,
        easing: smoothCameraEasing,
        essential: true,
      });
    },
    [cameraPaddingRef, mapRef],
  );

  // Frame either one incident lantern or a whole selection (parliament,
  // group, or the filtered set) inside the two side panels.
  const focusIncidentNight = useCallback(
    (records = []) => {
      const map = mapRef.current;
      // The markers and the camera have to agree on what counts as a position,
      // so both ask incidentNightMap's own test. Finite lon/lat alone lets the
      // night's (0, 0) rows through (DEFAULT, NULL and RND TESTING 01), and
      // bounds from null island to Kuala Lumpur pull the camera back to most
      // of the globe. A selection with no mapped position leaves the camera
      // where it is, which is the honest answer to "show me this".
      const points = (Array.isArray(records) ? records : [records]).filter(
        hasUsableIncidentCoordinates,
      );
      if (!map || !points.length) return;
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      if (points.length === 1) {
        map.flyTo({
          center: [points[0].lon, points[0].lat],
          zoom: Math.max(16.4, Number(map.getZoom?.()) || 0),
          pitch: 45,
          duration: reduceMotion ? 0 : 620,
          essential: true,
        });
        return;
      }

      const bounds = points.reduce(
        (result, record) => [
          [Math.min(result[0][0], record.lon), Math.min(result[0][1], record.lat)],
          [Math.max(result[1][0], record.lon), Math.max(result[1][1], record.lat)],
        ],
        [
          [180, 90],
          [-180, -90],
        ],
      );
      map.fitBounds(bounds, {
        padding: cameraPaddingRef.current,
        maxZoom: 16.4,
        pitch: 45,
        duration: reduceMotion ? 0 : 680,
        essential: true,
      });
    },
    [cameraPaddingRef, mapRef],
  );

  return {
    focusHistoricalGroup,
    focusIncidentNight,
  };
}
