/* eslint-disable react/prop-types */
import { useCallback, useEffect, useRef } from 'react';
import { Source, useMap } from 'react-map-gl/mapbox';

/*
 * A GeoJSON <Source> whose data reaches Mapbox only from COMMITTED renders.
 *
 * react-map-gl's <Source> calls `source.setData(props.data)` from its render
 * body (updateSource in @vis.gl/react-mapbox). This map renders almost every
 * area switch inside startTransition, and React abandons a transition render
 * whenever something more urgent arrives first. The abandoned render's
 * setData has already happened by then: Mapbox is showing data the screen
 * never committed. <Source> records that data as its last props, and
 * LanternLayers is memoised, so nothing renders it again until its data
 * changes -- which, with most of the fleet silent, can be a long time. That is
 * the reported "the previous parliament's lanterns stay on the map".
 *
 * So react-map-gl is given one constant empty collection, which it creates the
 * source with and never updates, and the real data is applied here in an
 * effect, which React runs only for renders it keeps. It also drops
 * react-map-gl's deep comparison of every feature on every render.
 *
 * A basemap theme swap removes every source; react-map-gl re-creates this one
 * (empty) on its next render, and the `sourcedata` metadata event it then
 * fires is where the committed data is put back.
 */

const EMPTY_COLLECTION = Object.freeze({ type: 'FeatureCollection', features: Object.freeze([]) });

// A rebuilt wrapper around the same cached feature objects is the same data;
// Mapbox would re-tile it for nothing.
const isSameCollection = (left, right) => {
  if (left === right) return true;
  const a = left?.features;
  const b = right?.features;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
};

export default function CommittedGeoJsonSource({ id, data, children, ...options }) {
  const { current: mapRef } = useMap();
  const committedRef = useRef(data);
  const appliedRef = useRef({ source: null, data: null });

  const applyCommitted = useCallback(() => {
    const map = mapRef?.getMap?.();
    let source = null;
    try {
      source = map?.getSource?.(id) || null;
    } catch {
      // The style is between loads; the sourcedata listener below retries.
    }
    if (!source?.setData) return;
    const next = committedRef.current || EMPTY_COLLECTION;
    const applied = appliedRef.current;
    if (applied.source === source && isSameCollection(applied.data, next)) return;
    source.setData(next);
    appliedRef.current = { source, data: next };
  }, [id, mapRef]);

  // After every commit of this component: the data React kept, and only that.
  useEffect(() => {
    committedRef.current = data;
    applyCommitted();
  }, [applyCommitted, data]);

  useEffect(() => {
    const map = mapRef?.getMap?.();
    if (!map?.on) return undefined;
    const onSourceData = (event) => {
      if (event?.sourceId === id && event.sourceDataType === 'metadata') applyCommitted();
    };
    map.on('sourcedata', onSourceData);
    return () => map.off('sourcedata', onSourceData);
  }, [applyCommitted, id, mapRef]);

  return (
    <Source id={id} type="geojson" data={EMPTY_COLLECTION} {...options}>
      {children}
    </Source>
  );
}
