/*
 * Lantern bearings and the physical pole model: which lanterns share a pole,
 * which way each head faces, and the 3D parts drawn for it.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { getLanternOrientationKey } from '../../utils/lanternOrientation.js';
import {
  areLanternsOnSamePoleLocation,
  circlePolygonMeters,
  getAveragePosition,
  getBearingFromMeters,
  getLanternPosition,
  getLocalMetersFrom,
  getRoadFacingBearing,
  LANTERN_ARM_HEAD_REACH_M,
  metersToLngLatByBearing,
  normalizeBearing,
  rectanglePolygonMeters,
} from './geometry/index.js';
import { normalizeIdentifier } from './recordFields.js';
import {
  getArmSlot,
  getGroupName,
  getNormalizedDeviceGroupNames,
  getPoleId,
  normalizeMatchName,
} from './lanternIdentity.js';

const groupBearingContextCache = new WeakMap();

const getGroupBearingContext = (devices = []) => {
  if (!Array.isArray(devices) || !devices.length) return new globalThis.Map();
  if (groupBearingContextCache.has(devices)) return groupBearingContextCache.get(devices);
  const context = buildGroupBearingContext(devices);
  groupBearingContextCache.set(devices, context);
  return context;
};

const buildGroupBearingContext = (devices = []) => {
  const positionsByGroup = new globalThis.Map();
  const positionKeysByGroup = new globalThis.Map();
  devices.forEach((device) => {
    const position = getLanternPosition(device);
    if (!position) return;
    const keys = getNormalizedDeviceGroupNames(device);
    keys.forEach((key) => {
      const positions = positionsByGroup.get(key) || [];
      const positionKeys = positionKeysByGroup.get(key) || new Set();
      const positionKey = `${position[0].toFixed(7)}:${position[1].toFixed(7)}`;
      if (!positionKeys.has(positionKey)) {
        positionKeys.add(positionKey);
        positions.push(position);
      }
      positionsByGroup.set(key, positions);
      positionKeysByGroup.set(key, positionKeys);
    });
  });

  const context = new globalThis.Map();
  positionsByGroup.forEach((positions, key) => {
    if (positions.length < 2) return;
    const centroid = positions.reduce(
      ([lngTotal, latTotal], [lng, lat]) => [lngTotal + lng, latTotal + lat],
      [0, 0]
    ).map((total) => total / positions.length);
    let covarianceXX = 0;
    let covarianceYY = 0;
    let covarianceXY = 0;
    let maxDistance = 0;
    positions.forEach((position) => {
      const [dx, dy] = getLocalMetersFrom(centroid, position);
      covarianceXX += dx * dx;
      covarianceYY += dy * dy;
      covarianceXY += dx * dy;
      maxDistance = Math.max(maxDistance, Math.hypot(dx, dy));
    });
    if (maxDistance <= 0.25) return;
    const principalAngle = 0.5 * Math.atan2(
      2 * covarianceXY,
      covarianceXX - covarianceYY
    );
    context.set(key, {
      centroid,
      roadAxisBearing: getBearingFromMeters(
        Math.cos(principalAngle),
        Math.sin(principalAngle),
        90
      ),
    });
  });
  return context;
};

const getBearingFromGroupContext = (device, groupContext, fallback = 90) => {
  const position = getLanternPosition(device);
  if (!position) return fallback;
  const keys = getNormalizedDeviceGroupNames(device);
  const alignment = keys.map((key) => groupContext.get(key)).find(Boolean);
  if (!alignment) return fallback;

  const [toCentroidDx, toCentroidDy] = getLocalMetersFrom(position, alignment.centroid);
  const rightBearing = normalizeBearing(alignment.roadAxisBearing + 90);
  const rightAngle = (rightBearing * Math.PI) / 180;
  const rightDot = (toCentroidDx * Math.sin(rightAngle)) + (toCentroidDy * Math.cos(rightAngle));
  if (Math.abs(rightDot) > 0.25) {
    return rightDot > 0 ? rightBearing : normalizeBearing(alignment.roadAxisBearing - 90);
  }
  return rightBearing;
};

// Automatic orientation is derived from nearby road geometry. Keep the first
// resolved world bearing for each physical lantern so viewport cropping,
// camera movement, and refreshed API array order cannot rotate its head.
const automaticLanternBearingCache = new globalThis.Map();

const MAX_AUTOMATIC_LANTERN_BEARINGS = 50_000;

const getAutomaticBearingCacheKey = (device) => {
  const identity = getLanternOrientationKey(device);
  if (identity) return `lantern:${identity.toUpperCase()}`;

  const position = getLanternPosition(device);
  if (!position) return '';
  const poleId = getPoleId(device);
  const armSlot = getArmSlot(device);
  return [
    'physical',
    normalizeMatchName(getGroupName(device)),
    normalizeIdentifier(poleId).toUpperCase(),
    armSlot ?? '',
    position[0].toFixed(6),
    position[1].toFixed(6),
  ].join(':');
};

const resolveFixedLanternBearing = (device, calculatedBearing, explicitBearing) => {
  if (explicitBearing !== undefined && Number.isFinite(Number(explicitBearing))) {
    return normalizeBearing(Number(explicitBearing));
  }

  const cacheKey = getAutomaticBearingCacheKey(device);
  if (!cacheKey) return normalizeBearing(calculatedBearing);
  const cachedBearing = automaticLanternBearingCache.get(cacheKey);
  if (cachedBearing !== undefined) return cachedBearing;

  const bearing = normalizeBearing(calculatedBearing);
  if (automaticLanternBearingCache.size >= MAX_AUTOMATIC_LANTERN_BEARINGS) {
    automaticLanternBearingCache.delete(automaticLanternBearingCache.keys().next().value);
  }
  automaticLanternBearingCache.set(cacheKey, bearing);
  return bearing;
};

export const buildLanternStructures = (devices = [], roadSegments = [], bearingOverrides = {}) => {
  if (!devices || !devices.length) return [];
  const structures = [];
  const consumedIndexes = new Set();
  const groupBearingContext = getGroupBearingContext(devices);

  // Step 1: Group devices by pole ID or location proximity
  const allGroups = [];
  const poleGroups = new globalThis.Map();
  const devicesWithoutPole = [];

  devices.forEach((device, index) => {
    const poleId = getPoleId(device);
    if (poleId) {
      const key = `pole:${poleId.toUpperCase()}`;
      if (!poleGroups.has(key)) poleGroups.set(key, []);
      poleGroups.get(key).push({ device, index });
    } else {
      devicesWithoutPole.push({ device, index });
    }
  });

  poleGroups.forEach((group) => allGroups.push(group));

  const streetGroups = new globalThis.Map();
  devicesWithoutPole.forEach((item) => {
    const groupName = String(getGroupName(item.device) || '').trim().toUpperCase();
    if (!streetGroups.has(groupName)) streetGroups.set(groupName, []);
    streetGroups.get(groupName).push(item);
  });

  streetGroups.forEach((streetDevices) => {
    const spatialClusters = [];
    streetDevices.forEach((item) => {
      let foundCluster = null;
      for (const cluster of spatialClusters) {
        // Group lanterns within 8 meters of each other (very strict tolerance)
        if (areLanternsOnSamePoleLocation(cluster[0].device, item.device, 8)) {
          foundCluster = cluster;
          break;
        }
      }
      if (foundCluster) {
        foundCluster.push(item);
      } else {
        spatialClusters.push([item]);
      }
    });
    spatialClusters.forEach((cluster) => allGroups.push(cluster));
  });

  // Step 2: Identify and merge multi-arms (2, 3, 4, etc.)
  allGroups.forEach((group) => {
    if (group.length < 2) return;

    // Sort by explicit arm slots if available to ensure deterministic positioning
    group.sort((a, b) => (getArmSlot(a.device) || 99) - (getArmSlot(b.device) || 99));

    // Ensure all nodes in this group are physically close enough (strictly within 8 meters)
    const allClose = group.every(({ device }) => areLanternsOnSamePoleLocation(group[0].device, device, 8));
    if (!allClose) return;

    const position = getAveragePosition(group.map((g) => g.device));
    if (position) {
      const groupBearing = getBearingFromGroupContext(group[0].device, groupBearingContext, 90);
      const roadBearing = getRoadFacingBearing(position, roadSegments, groupBearing);

      const combinedDevices = group.map((item, i) => {
        consumedIndexes.add(item.index);
        let angleOffset;
        if (group.length === 2) {
          angleOffset = i === 0 ? -90 : 90; // Perpendicular to road
        } else if (group.length === 3) {
          angleOffset = -90 + (i * 120); // 120 degrees apart
        } else if (group.length === 4) {
          angleOffset = -45 + (i * 90); // 90 degrees apart in an X shape
        } else {
          angleOffset = i * (360 / group.length); // Evenly spaced
        }

        return {
          ...item,
          side: 1,
          bearing: resolveFixedLanternBearing(
            item.device,
            roadBearing + angleOffset,
            bearingOverrides[item.index]
          ),
        };
      });

      structures.push({
        type: 'multi-arm',
        poleId: getPoleId(group[0].device),
        position,
        devices: combinedDevices,
        primaryIndex: group[0].index,
      });
    }
  });

  // Step 3: Add the rest as single arms
  devices.forEach((device, index) => {
    if (consumedIndexes.has(index)) return;
    const position = getLanternPosition(device);
    if (!position) return;
    const groupBearing = getBearingFromGroupContext(device, groupBearingContext, 90);
    const baseBearing = getRoadFacingBearing(position, roadSegments, groupBearing);
    const bearing = resolveFixedLanternBearing(device, baseBearing, bearingOverrides[index]);
    structures.push({
      type: 'single-arm',
      poleId: getPoleId(device),
      position,
      devices: [{ device, index, side: 1, bearing }],
      primaryIndex: index,
    });
  });

  return structures;
};

// The physical pole model. Shared by the live map and the historical timeline
// so a lantern looks identical whichever view it is inspected from; only the
// feature properties (and therefore the paint expressions) differ.
export const buildLanternStructureParts = (structure, poleProperties, resolveArmProperties) => {
  const pos = structure.position;
  const parts = [
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: circlePolygonMeters(pos, 1.2, 6) },
      properties: { ...poleProperties, part: 'base', base: 0, height: 0.22 },
    },
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: circlePolygonMeters(pos, 0.45, 6) },
      properties: { ...poleProperties, part: 'pole', base: 0.18, height: 10.1 },
    },
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: circlePolygonMeters(pos, 0.55, 6) },
      properties: { ...poleProperties, part: 'top-collar', base: 9.85, height: 10.4 },
    },
  ];

  structure.devices.forEach((entry) => {
    const { bearing, side } = entry;
    const armProperties = resolveArmProperties(entry);
    const armCenter = metersToLngLatByBearing(pos, 0.85, bearing);
    const headCenter = metersToLngLatByBearing(pos, LANTERN_ARM_HEAD_REACH_M, bearing);
    const glassCenter = structure.type === 'double-arm'
      ? metersToLngLatByBearing(headCenter, 0.08 * side, bearing + 90)
      : headCenter;

    parts.push(
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(armCenter, 1.8, 0.5, bearing) },
        properties: { ...armProperties, part: 'arm', base: 10.05, height: 10.25 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(headCenter, 1.2, 0.8, bearing) },
        properties: { ...armProperties, part: 'lamp-head', base: 9.85, height: 10.18 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: rectanglePolygonMeters(glassCenter, 0.9, 0.6, bearing) },
        properties: { ...armProperties, part: 'lamp-glass', base: 10.18, height: 10.24 },
      }
    );
  });

  return parts;
};
