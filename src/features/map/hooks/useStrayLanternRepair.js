import { useEffect, useRef } from 'react';
import { useMap } from 'react-map-gl/mapbox';

/*
 * The last line of defence against "the previous parliament's lanterns stay".
 *
 * Once the map has settled (`idle`: no tiles loading, no camera motion) after
 * the lantern data or the zoom level changed, every lantern Mapbox is drawing
 * must be in the data it was last given. If any is not, the drawn tiles are
 * out of date -- whatever put them there -- so the source is reloaded from the
 * current data and the event is logged, so a recurrence can be traced.
 *
 * Checked once per data or zoom-level change, not on every idle: the query
 * walks every drawn lantern.
 */

const CHECK_LAYER_ID = 'lantern-core';
const SOURCE_ID = 'lantern-dots-source';

export default function useStrayLanternRepair(data) {
  const { current: mapRef } = useMap();
  const dataRef = useRef(data);

  // Committed data only, after CommittedGeoJsonSource (a child, so its effect
  // runs first) has handed the same collection to Mapbox.
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    const map = mapRef?.getMap?.();
    if (!map?.on) return undefined;
    let checkedData = null;
    let checkedZoom = null;

    const check = () => {
      const current = dataRef.current;
      const zoomLevel = Math.floor(map.getZoom());
      if (current === checkedData && zoomLevel === checkedZoom) return;
      checkedData = current;
      checkedZoom = zoomLevel;

      let source;
      let drawn;
      try {
        if (!map.getLayer(CHECK_LAYER_ID)) return;
        source = map.getSource(SOURCE_ID);
        if (!source?.setData) return;
        drawn = map.queryRenderedFeatures({ layers: [CHECK_LAYER_ID] });
      } catch {
        return;
      }
      if (!drawn.length) return;

      const expected = new Set();
      (current?.features || []).forEach((feature) => expected.add(feature?.properties?.identity));
      let strays = 0;
      drawn.forEach((feature) => {
        if (!expected.has(feature?.properties?.identity)) strays += 1;
      });
      if (!strays) return;

      console.warn(
        `[map] ${strays} of ${drawn.length} lanterns on screen are not in the current data `
        + `(${expected.size} expected); reloading the lantern source`
      );
      source.setData(current);
    };

    map.on('idle', check);
    return () => map.off('idle', check);
  }, [mapRef]);
}
