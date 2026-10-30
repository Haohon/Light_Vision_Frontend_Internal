import {
  FULL_MAP_CAMERA_OPTIONS,
  KL_DEFAULT_BOUNDS,
  PARLIAMENT_CAMERA_DURATION_MS,
  RESET_CAMERA_DURATION_MS,
  smoothCameraEasing,
} from '../mapViewSettings';
import { MAP_LEVEL, getLevelOrientation } from '../mapCameraFraming';
import { getDeviceBounds } from '../lanternAreas';
import { startTransition, useCallback } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useCameraFits({
  cameraPaddingRef,
  cancelPendingLanternNavigation,
  isHistoricalMode,
  mapRef,
  selectedParliamentData,
  setHistoricalViewport,
  setIsFullMapLanternZoom,
  zoomModeRef,
}) {
  const fitToAllLanterns = useCallback(
    (duration = 1200) => {
      cancelPendingLanternNavigation();
      if (mapRef.current) {
        zoomModeRef.current = false;
        startTransition(() => setIsFullMapLanternZoom(false));
        if (isHistoricalMode) {
          startTransition(() => setHistoricalViewport(KL_DEFAULT_BOUNDS));
        }
        // Fit the city's actual coverage rather than jumping to a fixed zoom.
        // A fixed level cannot be "as close as practical" at every layout: with
        // one panel closed there is a third more map to use, and KL sat smaller
        // than it needed to. fitBounds against the live padding gets the whole
        // coverage on screen at the tightest zoom that still holds it.
        mapRef.current.fitBounds(
          [
            [KL_DEFAULT_BOUNDS.west, KL_DEFAULT_BOUNDS.south],
            [KL_DEFAULT_BOUNDS.east, KL_DEFAULT_BOUNDS.north],
          ],
          {
            padding: cameraPaddingRef.current,
            duration,
            ...getLevelOrientation(MAP_LEVEL.CITY),
            easing: smoothCameraEasing,
            essential: true,
          },
        );
      }
    },
    [
      cancelPendingLanternNavigation,
      isHistoricalMode,
      cameraPaddingRef,
      mapRef,
      setHistoricalViewport,
      setIsFullMapLanternZoom,
      zoomModeRef,
    ],
  );

  /*
   * The live map's own default camera.
   *
   * FULL_MAP_CAMERA_OPTIONS is what first load jumps to and what
   * resetSelection returns to, so Historical and Incidents entering through
   * here open at exactly the framing an operator already knows from Live --
   * rather than the wider KL_DEFAULT_BOUNDS fit they used to borrow.
   *
   * Padding is deliberately not passed: the padding effect keeps
   * transform.padding in step with the open panels, and Mapbox only falls back
   * to it when a call omits its own. Passing one here would frame differently
   * from the initial jumpTo, which passes none.
   */
  const resetToDefaultCamera = useCallback(
    (duration = RESET_CAMERA_DURATION_MS) => {
      cancelPendingLanternNavigation();
      const map = mapRef.current;
      if (!map?.easeTo) return;
      zoomModeRef.current = false;
      startTransition(() => setIsFullMapLanternZoom(false));
      map.easeTo({
        ...FULL_MAP_CAMERA_OPTIONS,
        duration,
        easing: smoothCameraEasing,
        essential: true,
      });
    },
    [cancelPendingLanternNavigation, mapRef, setIsFullMapLanternZoom, zoomModeRef],
  );

  const focusDevices = useCallback(
    (devices, duration = 900, { maxZoom = 18 } = {}) => {
      cancelPendingLanternNavigation();
      const bounds = getDeviceBounds(devices);
      if (!mapRef.current || !bounds) return;
      zoomModeRef.current = false;
      mapRef.current.fitBounds(bounds, {
        padding: cameraPaddingRef.current,
        duration,
        maxZoom,
        pitch: 54,
        bearing: -18,
        easing: smoothCameraEasing,
        essential: true,
      });
      startTransition(() => setIsFullMapLanternZoom(false));
    },
    [
      cancelPendingLanternNavigation,
      cameraPaddingRef,
      mapRef,
      setIsFullMapLanternZoom,
      zoomModeRef,
    ],
  );

  // Parliament is the one level that defaults to 2D. A parliament is a
  // boundary being read as a shape -- which parts of the city it covers, where
  // its faults cluster -- and a pitched camera foreshortens the far half of
  // that polygon so its two ends cannot be compared. Deeper levels are working
  // views of physical hardware and keep their tilt (see getLevelOrientation).
  const fitParliamentBounds = useCallback(
    (parliament, duration = PARLIAMENT_CAMERA_DURATION_MS, padding = null) => {
      cancelPendingLanternNavigation();
      if (!mapRef.current || !parliament?.bbox) return;
      mapRef.current.fitBounds(parliament.bbox, {
        padding: padding || cameraPaddingRef.current,
        duration,
        ...getLevelOrientation(MAP_LEVEL.PARLIAMENT),
        easing: smoothCameraEasing,
        essential: true,
      });
    },
    [cancelPendingLanternNavigation, cameraPaddingRef, mapRef],
  );

  const fitToSelectedParliament = useCallback(
    (duration = 950) => {
      // No override: frame against the panels that are actually open.
      fitParliamentBounds(selectedParliamentData, duration);
    },
    [fitParliamentBounds, selectedParliamentData],
  );

  return {
    fitParliamentBounds,
    fitToAllLanterns,
    fitToSelectedParliament,
    focusDevices,
    resetToDefaultCamera,
  };
}
