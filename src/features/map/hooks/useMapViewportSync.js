import {
  DETAILED_VIEWPORT_CACHE_EDGE_RATIO,
  DETAILED_VIEWPORT_CACHE_PADDING_RATIO,
} from '../mapViewSettings';
import { KL_CENTER } from '../mapConstants';
import { useCallback, useRef } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useMapViewportSync({
  mapRef,
  setDetailedViewportBounds,
  setHistoricalViewport,
}) {
  const readHistoricalViewport = useCallback(
    (map = mapRef.current) => {
      if (!map?.getBounds) return null;
      const bounds = map.getBounds();
      return {
        north: Number(bounds.getNorth().toFixed(6)),
        south: Number(bounds.getSouth().toFixed(6)),
        east: Number(bounds.getEast().toFixed(6)),
        west: Number(bounds.getWest().toFixed(6)),
        zoom: Number((map.getZoom?.() ?? KL_CENTER.zoom).toFixed(2)),
      };
    },
    [mapRef],
  );

  const syncHistoricalViewportTimerRef = useRef(null);
  const syncHistoricalViewport = useCallback(
    (map = mapRef.current) => {
      if (syncHistoricalViewportTimerRef.current)
        clearTimeout(syncHistoricalViewportTimerRef.current);
      syncHistoricalViewportTimerRef.current = setTimeout(() => {
        const next = readHistoricalViewport(map);
        if (!next) return;
        setHistoricalViewport((current) => {
          const currentKey = current ? JSON.stringify(current) : '';
          const nextKey = JSON.stringify(next);
          return currentKey === nextKey ? current : next;
        });
      }, 400); // Debounce to prevent heavy queries during map movement
    },
    [readHistoricalViewport, mapRef, setHistoricalViewport],
  );

  const syncDetailedViewportBounds = useCallback(
    (map = mapRef.current) => {
      if (!map?.getBounds) return;
      const bounds = map.getBounds();
      const west = Number(bounds.getWest());
      const south = Number(bounds.getSouth());
      const east = Number(bounds.getEast());
      const north = Number(bounds.getNorth());
      setDetailedViewportBounds((current) => {
        if (current) {
          const cachedWidth = Math.max(0, current[2] - current[0]);
          const cachedHeight = Math.max(0, current[3] - current[1]);
          const edgeLng = cachedWidth * DETAILED_VIEWPORT_CACHE_EDGE_RATIO;
          const edgeLat = cachedHeight * DETAILED_VIEWPORT_CACHE_EDGE_RATIO;
          const viewportHasCachedCoverage =
            west >= current[0] + edgeLng &&
            south >= current[1] + edgeLat &&
            east <= current[2] - edgeLng &&
            north <= current[3] - edgeLat;
          if (viewportHasCachedCoverage) return current;
        }

        const lngPadding = Math.max(0.002, (east - west) * DETAILED_VIEWPORT_CACHE_PADDING_RATIO);
        const latPadding = Math.max(0.002, (north - south) * DETAILED_VIEWPORT_CACHE_PADDING_RATIO);
        return [west - lngPadding, south - latPadding, east + lngPadding, north + latPadding].map(
          (value) => Number(value.toFixed(6)),
        );
      });
    },
    [mapRef, setDetailedViewportBounds],
  );

  return {
    syncDetailedViewportBounds,
    syncHistoricalViewport,
  };
}
