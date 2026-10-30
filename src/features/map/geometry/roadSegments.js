/*
|--------------------------------------------------------------------------
| Road segment index
|--------------------------------------------------------------------------
| Lantern heads are rotated to face the road they light, which means finding
| the nearest road segment for every lantern in view. Kuala Lumpur's road
| GeoJSON holds hundreds of thousands of segments, so a linear scan per lantern
| is not viable at 40k lanterns.
|
| Segments are therefore bucketed into a uniform lng/lat grid once per GeoJSON
| document and reused. A segment spanning more than 64 cells (a long highway)
| goes to an `overflow` list that every lookup checks, which keeps the grid from
| degenerating on outliers. All caches are WeakMap-keyed on the GeoJSON object,
| so they are collected with it.
|--------------------------------------------------------------------------
*/

import { asArray } from '../../../api/client.js';
import { getBearingFromMeters, getLocalMetersFrom, normalizeBearing } from './coordinates.js';

const roadLineStringsCache = new WeakMap();
const roadSegmentsByBoundsCache = new WeakMap();
const roadSegmentSpatialIndexCache = new WeakMap();
const globalRoadSpatialIndexCache = new WeakMap();

const ROAD_INDEX_CELL_SIZE = 0.0025;
const ROAD_SEGMENT_SEARCH_PADDING = 0.0012;
const MAX_ROAD_BOUNDS_CACHE_ENTRIES = 24;
const MAX_ROAD_SEGMENTS = 6000;

/** Flatten a road GeoJSON document to coordinate arrays, memoised per document. */
export const getRoadLineStrings = (geoJson = {}) => {
  if (geoJson && typeof geoJson === 'object' && roadLineStringsCache.has(geoJson)) {
    return roadLineStringsCache.get(geoJson);
  }
  const features = asArray(geoJson.features || geoJson);
  const lines = features
    .flatMap((feature) => {
      const geometry = feature?.geometry || feature;
      if (geometry?.type === 'LineString') return [geometry.coordinates || []];
      if (geometry?.type === 'MultiLineString') return geometry.coordinates || [];
      return [];
    })
    .filter((line) => line.length >= 2);
  if (geoJson && typeof geoJson === 'object') {
    roadLineStringsCache.set(geoJson, lines);
  }
  return lines;
};

export const getRoadBoundsCacheKey = (bounds) =>
  bounds
    ? bounds
        .flat()
        .map((value) => Number(value).toFixed(5))
        .join(':')
    : 'all';

/** Bucket segments into the lookup grid, keyed on the segment array itself. */
export const indexRoadSegments = (segments) => {
  const cells = new Map();
  const overflow = [];
  segments.forEach((segment, segmentIndex) => {
    const [minLng, minLat, maxLng, maxLat] = segment.bbox;
    const minX = Math.floor((minLng - ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
    const maxX = Math.floor((maxLng + ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
    const minY = Math.floor((minLat - ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
    const maxY = Math.floor((maxLat + ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
    if ((maxX - minX + 1) * (maxY - minY + 1) > 64) {
      overflow.push(segmentIndex);
      return;
    }
    for (let x = minX; x <= maxX; x += 1) {
      for (let y = minY; y <= maxY; y += 1) {
        const key = `${x}:${y}`;
        const indexes = cells.get(key) || [];
        indexes.push(segmentIndex);
        cells.set(key, indexes);
      }
    }
  });
  roadSegmentSpatialIndexCache.set(segments, { cells, overflow });
};

/** Every segment in the document, built and indexed once. */
export const getGlobalRoadSegments = (geoJson = {}) => {
  if (!geoJson || typeof geoJson !== 'object') return [];
  if (globalRoadSpatialIndexCache.has(geoJson)) {
    return globalRoadSpatialIndexCache.get(geoJson);
  }
  const lines = getRoadLineStrings(geoJson);
  const segments = [];
  for (const line of lines) {
    for (let index = 0; index < line.length - 1; index += 1) {
      const start = line[index];
      const end = line[index + 1];
      const minLng = Math.min(start[0], end[0]);
      const maxLng = Math.max(start[0], end[0]);
      const minLat = Math.min(start[1], end[1]);
      const maxLat = Math.max(start[1], end[1]);
      segments.push({ start, end, bbox: [minLng, minLat, maxLng, maxLat] });
    }
  }
  indexRoadSegments(segments);
  globalRoadSpatialIndexCache.set(geoJson, segments);
  return segments;
};

/**
 * Segments intersecting `bounds`, capped at MAX_ROAD_SEGMENTS.
 * Passing no bounds returns the whole document.
 */
export const buildRoadSegments = (geoJson = {}, bounds = null) => {
  if (!geoJson || typeof geoJson !== 'object') return [];
  if (!bounds) return getGlobalRoadSegments(geoJson);

  let boundsCache = roadSegmentsByBoundsCache.get(geoJson);
  if (!boundsCache) {
    boundsCache = new Map();
    roadSegmentsByBoundsCache.set(geoJson, boundsCache);
  }
  const boundsKey = getRoadBoundsCacheKey(bounds);
  const cachedSegments = boundsCache.get(boundsKey);
  if (cachedSegments) return cachedSegments;

  const allSegments = getGlobalRoadSegments(geoJson);
  const spatial = roadSegmentSpatialIndexCache.get(allSegments);
  if (!spatial) return allSegments;

  const [minLng, minLat, maxLng, maxLat] = [bounds[0][0], bounds[0][1], bounds[1][0], bounds[1][1]];
  const minX = Math.floor((minLng - ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
  const maxX = Math.floor((maxLng + ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
  const minY = Math.floor((minLat - ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);
  const maxY = Math.floor((maxLat + ROAD_SEGMENT_SEARCH_PADDING) / ROAD_INDEX_CELL_SIZE);

  const matchedIndices = new Set(spatial.overflow);
  for (let x = minX; x <= maxX; x += 1) {
    for (let y = minY; y <= maxY; y += 1) {
      const list = spatial.cells.get(`${x}:${y}`);
      if (list) {
        for (let i = 0; i < list.length; i += 1) {
          matchedIndices.add(list[i]);
        }
      }
    }
  }

  const segments = [];
  for (const idx of matchedIndices) {
    segments.push(allSegments[idx]);
    if (segments.length >= MAX_ROAD_SEGMENTS) break;
  }

  indexRoadSegments(segments);
  boundsCache.set(boundsKey, segments);
  if (boundsCache.size > MAX_ROAD_BOUNDS_CACHE_ENTRIES) {
    boundsCache.delete(boundsCache.keys().next().value);
  }
  return segments;
};

/**
 * Bearing a lantern head should face at `position`.
 *
 * Within 0.4m of a road the head aligns perpendicular to the carriageway;
 * further out it turns to face the nearest point on it.
 */
export const getRoadFacingBearing = (position, roadSegments = [], fallback = 90) => {
  if (!position || !roadSegments.length) return fallback;
  const [pLng, pLat] = position;
  const spatialIndex = roadSegmentSpatialIndexCache.get(roadSegments);
  const cellKey = `${Math.floor(pLng / ROAD_INDEX_CELL_SIZE)}:${Math.floor(pLat / ROAD_INDEX_CELL_SIZE)}`;
  const candidateIndexes = spatialIndex
    ? [...(spatialIndex.cells.get(cellKey) || []), ...spatialIndex.overflow]
    : roadSegments.map((_, index) => index);

  let nearest = null;
  for (let i = 0; i < candidateIndexes.length; i += 1) {
    const seg = roadSegments[candidateIndexes[i]];
    const bbox = seg.bbox;
    if (
      bbox &&
      (pLng < bbox[0] - ROAD_SEGMENT_SEARCH_PADDING ||
        pLng > bbox[2] + ROAD_SEGMENT_SEARCH_PADDING ||
        pLat < bbox[1] - ROAD_SEGMENT_SEARCH_PADDING ||
        pLat > bbox[3] + ROAD_SEGMENT_SEARCH_PADDING)
    ) {
      continue; // Skip distant road segments in O(1) time
    }
    const { start, end } = seg;
    if (!start || !end) continue;
    const [ax, ay] = getLocalMetersFrom(position, start);
    const [bx, by] = getLocalMetersFrom(position, end);
    const vx = bx - ax;
    const vy = by - ay;
    const lengthSquared = vx * vx + vy * vy;
    if (lengthSquared <= 0.0001) continue;

    const t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / lengthSquared));
    const cx = ax + vx * t;
    const cy = ay + vy * t;
    const distance = Math.hypot(cx, cy);
    if (!nearest || distance < nearest.distance) {
      nearest = {
        distance,
        closestDx: cx,
        closestDy: cy,
        segmentBearing: getBearingFromMeters(vx, vy, fallback),
      };
    }
  }

  if (!nearest) return fallback;
  if (nearest.distance > 0.4) {
    return getBearingFromMeters(nearest.closestDx, nearest.closestDy, fallback);
  }
  return normalizeBearing(nearest.segmentBearing + 90);
};
