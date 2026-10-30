import {
  HISTORICAL_GROUP_FOCUS_BEARING,
  HISTORICAL_GROUP_FOCUS_PITCH,
  HISTORICAL_GROUP_FOCUS_ZOOM,
  HISTORICAL_GROUP_MAX_FOCUS_ZOOM,
  HISTORICAL_GROUP_MIN_FOCUS_ZOOM,
} from '../historicalMapView';
import { hasUsableIncidentCoordinates } from '../../incidents/incidentNightMap';
import { smoothCameraEasing } from '../mapViewSettings';
import { useCallback } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useModeCameraFocus({ cameraPaddingRef, mapRef }) {
  // Frame a historical group's faulty lanterns close enough to actually read
  // the 3D model. A plain fitBounds on a group spread along a road resolves to
  // a zoom where the hex density bars still cover the poles, so the camera is
  // clamped into the range where a lantern is legible instead: seeing the fault
  // is the whole point of opening the group. A group wider than that zoom can
  // show is deliberately not fully framed -- the operator can pull back out.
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

      let camera = null;
      try {
        camera = map.cameraForBounds(
          [
            [west, south],
            [east, north],
          ],
          {
            padding: cameraPaddingRef.current,
          },
        );
      } catch {
        camera = null;
      }

      map.easeTo({
        center: camera?.center || [(west + east) / 2, (south + north) / 2],
        zoom: Math.min(
          HISTORICAL_GROUP_MAX_FOCUS_ZOOM,
          Math.max(
            HISTORICAL_GROUP_MIN_FOCUS_ZOOM,
            Number(camera?.zoom) || HISTORICAL_GROUP_FOCUS_ZOOM,
          ),
        ),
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
      // so both ask incidentNightMap's own test. The weaker one that used to be
      // here -- finite lon/lat -- let the night's (0, 0) rows through: DEFAULT,
      // NULL and RND TESTING 01, all filed under the Unknown area that the
      // navigator lists like any other. Their bounds ran from null island to
      // Kuala Lumpur, so selecting that area pulled the camera back to most of
      // the globe. A selection with no mapped position now leaves the camera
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
