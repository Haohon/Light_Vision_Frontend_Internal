/*
 * Which parliament a lantern falls in, and the bounds of a set of lanterns.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { canonicalizeParliamentName, KL_CENTER, VALID_PARLIAMENTS } from './mapConstants.js';
import { getLanternPosition } from './geometry/index.js';

export const getParliamentName = (feature) =>
  feature?.properties?.Parliament ||
  feature?.properties?.PARLIMEN ||
  feature?.properties?.parlimen ||
  'Unknown Zone';

export const normalizeName = canonicalizeParliamentName;

export const getDeviceBounds = (devices) => {
  const positions = devices.map(getLanternPosition).filter(Boolean);
  if (!positions.length) return null;
  const bounds = positions.reduce(
    (acc, [lon, lat]) => [
      [Math.min(acc[0][0], lon), Math.min(acc[0][1], lat)],
      [Math.max(acc[1][0], lon), Math.max(acc[1][1], lat)],
    ],
    [
      [180, 90],
      [-180, -90],
    ],
  );
  return bounds[0][0] === bounds[1][0] && bounds[0][1] === bounds[1][1]
    ? [
        [bounds[0][0] - 0.001, bounds[0][1] - 0.001],
        [bounds[1][0] + 0.001, bounds[1][1] + 0.001],
      ]
    : bounds;
};

export const withDisplayPositions = (devices) => {
  // Fast path first: the overwhelmingly common case is that every point has
  // coordinates, and this runs on every snapshot commit. Probing with a plain
  // loop avoids allocating a parallel positions array (one per lantern) just
  // to discover there is nothing to patch.
  let missingIndex = -1;
  for (let index = 0; index < devices.length; index += 1) {
    if (!getLanternPosition(devices[index])) {
      missingIndex = index;
      break;
    }
  }
  if (missingIndex === -1) return devices;
  const positions = devices.map(getLanternPosition);
  const fallbackBounds = positions.filter(Boolean).reduce(
    (bounds, [lon, lat]) => [
      [Math.min(bounds[0][0], lon), Math.min(bounds[0][1], lat)],
      [Math.max(bounds[1][0], lon), Math.max(bounds[1][1], lat)],
    ],
    [
      [180, 90],
      [-180, -90],
    ],
  );
  const hasFallbackBounds = fallbackBounds[0][0] <= fallbackBounds[1][0];
  const fallbackLon = hasFallbackBounds
    ? (fallbackBounds[0][0] + fallbackBounds[1][0]) / 2
    : KL_CENTER.longitude;
  const fallbackLat = hasFallbackBounds
    ? (fallbackBounds[0][1] + fallbackBounds[1][1]) / 2
    : KL_CENTER.latitude;
  return devices.map((device, index) => {
    if (positions[index]) return device;
    return {
      ...device,
      display_lat: fallbackLat + (index + 1) * 0.000015,
      display_lon: fallbackLon + (index + 1) * 0.000015,
      location_estimated: true,
    };
  });
};

export const calculateBBox = (feature) => {
  let minLng = 180,
    maxLng = -180,
    minLat = 90,
    maxLat = -90;
  const coords =
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
  coords.forEach((polygon) => {
    polygon[0].forEach((coord) => {
      if (coord[0] < minLng) minLng = coord[0];
      if (coord[0] > maxLng) maxLng = coord[0];
      if (coord[1] < minLat) minLat = coord[1];
      if (coord[1] > maxLat) maxLat = coord[1];
    });
  });
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
};

const pointInRing = ([lon, lat], ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
};

const pointInPolygon = (point, polygon) => {
  if (!polygon?.length || !pointInRing(point, polygon[0])) return false;
  return !polygon.slice(1).some((hole) => pointInRing(point, hole));
};

export const isPointInsideFeature = (point, feature) => {
  if (!point || !feature?.geometry) return false;
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') return pointInPolygon(point, coordinates);
  if (type === 'MultiPolygon') return coordinates.some((polygon) => pointInPolygon(point, polygon));
  return false;
};

const lanternParliamentResolutionCache = new WeakMap();

const isLanternInsideFeature = (lantern, feature, precalculatedBBox = null) => {
  const targetParliament = normalizeName(getParliamentName(feature));
  const rawDbLabel = lantern.parliament || lantern.parlimen || lantern.region || lantern.zone;
  const dbLabel = rawDbLabel ? normalizeName(rawDbLabel) : null;
  if (dbLabel === targetParliament) return true;
  if (dbLabel && VALID_PARLIAMENTS.includes(dbLabel)) return false;
  const position = getLanternPosition(lantern);
  if (!position || !feature?.geometry) return false;

  const bbox = precalculatedBBox || feature._bbox || calculateBBox(feature);
  if (bbox) {
    const [[west, south], [east, north]] = bbox;
    const [lng, lat] = position;
    if (lng < west || lng > east || lat < south || lat > north) return false;
  }

  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') return pointInPolygon(position, coordinates);
  if (type === 'MultiPolygon')
    return coordinates.some((polygon) => pointInPolygon(position, polygon));
  return false;
};

export const getLanternResolvedParliamentKey = (lantern, parliamentFeatures = []) => {
  if (!lantern || typeof lantern !== 'object') return null;
  if (lanternParliamentResolutionCache.has(lantern)) {
    return lanternParliamentResolutionCache.get(lantern);
  }
  const rawDbLabel = lantern.parliament || lantern.parlimen || lantern.region || lantern.zone;
  const dbLabel = rawDbLabel ? normalizeName(rawDbLabel) : null;
  if (dbLabel && VALID_PARLIAMENTS.includes(dbLabel)) {
    lanternParliamentResolutionCache.set(lantern, dbLabel);
    return dbLabel;
  }
  for (let i = 0; i < parliamentFeatures.length; i += 1) {
    const feature = parliamentFeatures[i];
    if (isLanternInsideFeature(lantern, feature)) {
      const key = normalizeName(getParliamentName(feature));
      lanternParliamentResolutionCache.set(lantern, key);
      return key;
    }
  }
  lanternParliamentResolutionCache.set(lantern, 'UNKNOWN');
  return 'UNKNOWN';
};
