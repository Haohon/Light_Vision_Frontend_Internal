/*
 * Lantern bearings and the physical pole model: which lanterns share a pole,
 * which way each head faces, and the 3D parts drawn for it.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { getLanternOrientationKey } from '../../utils/lanternOrientation.js';
import {
  circlePolygonMeters,
  getBearingFromMeters,
  buildLanternMarkPositions,
  gridCellOf,
  gridKey,
  lanternStackOrderKey,
  nearMeters,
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
    const centroid = positions
      .reduce(([lngTotal, latTotal], [lng, lat]) => [lngTotal + lng, latTotal + lat], [0, 0])
      .map((total) => total / positions.length);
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
    const principalAngle = 0.5 * Math.atan2(2 * covarianceXY, covarianceXX - covarianceYY);
    context.set(key, {
      centroid,
      roadAxisBearing: getBearingFromMeters(Math.cos(principalAngle), Math.sin(principalAngle), 90),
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
  const rightDot = toCentroidDx * Math.sin(rightAngle) + toCentroidDy * Math.cos(rightAngle);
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

/*
 * Which lanterns share a pole, from where their marks stand -- no roads, no
 * zoom -- so the same answer is available at every zoom. MapView asks it of
 * every drawn lantern to decide which marks are drawn at the shared-pole size
 * (lanternMarkRadius), and buildLanternStructures builds the 3D poles from it.
 *
 * Lanterns are grouped by pole id, else by proximity within one group name: a
 * lantern joins the first cluster whose first member stands within
 * POLE_GROUP_RADIUS_M of it. A cluster of two or more becomes one multi-arm
 * pole at the centre of its marks, provided every member is within that
 * radius of the first and no mark is more than MAX_ARM_REACH_M from the
 * centre: further out, an arm would have to be longer than any real one, and
 * separate poles are the honest drawing.
 *
 * @returns {{ multi: Array<{ items, position }>, singles: Array<{ device, index, position }> }}
 */
export const POLE_GROUP_RADIUS_M = 8;
// 5 m, was 4 (user, 10 Nov 2026: "why the surrounding is 5 pole arm lantern,
// but the inside is all separate"). The big Jalan Ampang poles (JAMPG) record
// their heads 2.4-4.1 m from the centre, so one head 0.1 m past 4 m split a
// pole into five lone lanterns between its five-armed neighbours. At 5 m
// Bukit Bintang's split clusters fall from 22 to 4, with no two-arm poles
// merged (1,272 before and after).
export const MAX_ARM_REACH_M = 5;
// Closer than this, a mark is on the pole itself and gives an arm no
// direction. Marks within LANTERN_STACK_RADIUS_M of each other are fanned
// apart first, so on a real pole this is only ever a lone record.
const MIN_ARM_REACH_M = 0.05;

// A lantern's pole id and street, per record object: planLanternPoles runs
// over every drawn lantern on every refresh, and most refreshes hand back the
// same objects (realtime patches keep unchanged rows), so these field scans
// are paid once per record.
const poleKeyCache = new WeakMap();
const poleKeysOf = (device) => {
  let keys = poleKeyCache.get(device);
  if (!keys) {
    const poleId = getPoleId(device);
    keys = {
      poleId: poleId ? poleId.toUpperCase() : '',
      street: String(getGroupName(device) || '')
        .trim()
        .toUpperCase(),
    };
    poleKeyCache.set(device, keys);
  }
  return keys;
};

export const planLanternPoles = (devices = [], positionOf = getLanternPosition) => {
  const multi = [];
  const singles = [];
  if (!devices || !devices.length) return { multi, singles };

  const groups = [];
  const poleGroups = new globalThis.Map();
  const streets = new globalThis.Map();
  devices.forEach((device, index) => {
    const position = device ? positionOf(device) : null;
    if (!position) return;
    const item = { device, index, position };
    const { poleId, street } = poleKeysOf(device);
    if (poleId) {
      if (!poleGroups.has(poleId)) poleGroups.set(poleId, []);
      poleGroups.get(poleId).push(item);
      return;
    }
    if (!streets.has(street)) streets.set(street, []);
    streets.get(street).push(item);
  });
  poleGroups.forEach((group) => groups.push(group));

  // Greedy clusters keyed by their first member, found through a grid of
  // those anchors so a street of thousands is not compared pairwise.
  streets.forEach((items) => {
    const clusters = [];
    const anchors = new globalThis.Map();
    items.forEach((item) => {
      const [cx, cy] = gridCellOf(item.position, POLE_GROUP_RADIUS_M);
      let best = -1;
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          const cell = anchors.get(gridKey(cx + dx, cy + dy));
          if (!cell) continue;
          for (const clusterIndex of cell) {
            if (best !== -1 && clusterIndex >= best) continue;
            if (
              nearMeters(clusters[clusterIndex][0].position, item.position) <= POLE_GROUP_RADIUS_M
            ) {
              best = clusterIndex;
            }
          }
        }
      }
      if (best !== -1) {
        clusters[best].push(item);
        return;
      }
      const key = gridKey(cx, cy);
      const cell = anchors.get(key);
      if (cell) cell.push(clusters.length);
      else anchors.set(key, [clusters.length]);
      clusters.push([item]);
    });
    clusters.forEach((cluster) => groups.push(cluster));
  });

  groups.forEach((group) => {
    if (group.length < 2) {
      singles.push(group[0]);
      return;
    }
    // Explicit arm slots first, so the pole is assembled the same way each time.
    group.sort((a, b) => (getArmSlot(a.device) || 99) - (getArmSlot(b.device) || 99));
    const position = [
      group.reduce((sum, item) => sum + item.position[0], 0) / group.length,
      group.reduce((sum, item) => sum + item.position[1], 0) / group.length,
    ];
    const allClose = group.every(
      (item) => nearMeters(group[0].position, item.position) <= POLE_GROUP_RADIUS_M,
    );
    const reachable = group.every((item) => nearMeters(position, item.position) <= MAX_ARM_REACH_M);
    if (!allClose || !reachable) {
      singles.push(...group);
      return;
    }
    multi.push({ items: group, position });
  });
  singles.sort((a, b) => a.index - b.index);
  return { multi, singles };
};

/*
 * Where every drawn lantern's mark stands (`marks`: the fanned records only)
 * and which marks share a pole (`shared`), from the coordinates alone -- see
 * buildLanternMarkPositions and planLanternPoles above.
 *
 * Given the previous layout, it is reused when no lantern moved: a live
 * refresh replaces the record objects of the lanterns that reported but
 * leaves where they stand alone, and rebuilding the layout for every drawn
 * lantern on each one was ~13 ms of the ~53 ms the refresh cost (Seputeh,
 * 4,770 lanterns, measured 2026-10-12). Reuse needs the same records in the
 * same order with the same position, stack order, pole id, street and arm
 * slot each -- everything the two passes read -- so the result is exactly
 * what a rebuild would give. The replacement records are added to the same
 * maps; the old ones stay valid for any render still holding them.
 */
const sameMarkInputs = (previous, next) => {
  const a = getLanternPosition(previous);
  const b = getLanternPosition(next);
  if (!a || !b) return !a && !b;
  if (a[0] !== b[0] || a[1] !== b[1]) return false;
  if (lanternStackOrderKey(previous) !== lanternStackOrderKey(next)) return false;
  const keysA = poleKeysOf(previous);
  const keysB = poleKeysOf(next);
  return (
    keysA.poleId === keysB.poleId &&
    keysA.street === keysB.street &&
    getArmSlot(previous) === getArmSlot(next)
  );
};

const reuseLanternMarkLayout = (previous, devices) => {
  if (!previous || previous.devices.length !== devices.length) return null;
  const replaced = [];
  for (let index = 0; index < devices.length; index += 1) {
    const next = devices[index];
    const prior = previous.devices[index];
    if (next === prior) continue;
    if (!next || !prior || typeof next !== 'object' || typeof prior !== 'object') return null;
    if (!sameMarkInputs(prior, next)) return null;
    replaced.push(index);
  }
  const { marks, shared } = previous;
  replaced.forEach((index) => {
    const prior = previous.devices[index];
    const next = devices[index];
    const mark = marks.get(prior);
    if (mark) marks.set(next, mark);
    if (shared.has(prior)) shared.add(next);
  });
  return { marks, shared, devices };
};

export const buildLanternMarkLayout = (devices = [], previous = null) => {
  const list = Array.isArray(devices) ? devices : [];
  const reused = reuseLanternMarkLayout(previous, list);
  if (reused) return reused;
  const shared = new WeakSet();
  const marks = buildLanternMarkPositions(list, { stacked: shared });
  const positionOf = (device) => marks.get(device) || getLanternPosition(device);
  planLanternPoles(list, positionOf).multi.forEach(({ items }) => {
    items.forEach(({ device }) => shared.add(device));
  });
  return { marks, shared, devices: list };
};

/*
 * The 3D poles, built around the marks (user rule 2026-10-12: a lantern's
 * location must not move with the zoom). A multi-arm pole stands at the
 * centre of its lanterns' marks and each arm reaches out to its own lantern's
 * mark, so every lamp head is drawn directly above the disc on the ground --
 * entry.reach is that distance, typically 1.2-3.4 m. Records stacked on one
 * spot have already been fanned apart (buildLanternMarkPositions), so their
 * arms point at the fan.
 *
 * Only an arm whose lantern stands at the pole itself, or one an operator has
 * turned by hand (bearingOverrides), takes the old fixed layout: perpendicular
 * to the road, spread round the pole, at LANTERN_ARM_HEAD_REACH_M. A
 * single-arm pole stands on its lantern's mark and faces the road, as before.
 *
 * `positionOf` must be the mark position the map draws (MapView's
 * getGroundLanternPosition); the default is the recorded coordinate.
 */
export const buildLanternStructures = (
  devices = [],
  roadSegments = [],
  bearingOverrides = {},
  { positionOf = getLanternPosition } = {},
) => {
  if (!devices || !devices.length) return [];
  const structures = [];
  const groupBearingContext = getGroupBearingContext(devices);
  const { multi, singles } = planLanternPoles(devices, positionOf);

  multi.forEach(({ items, position }) => {
    let roadBearing = null;
    const fixedLayoutBearing = (i) => {
      if (roadBearing === null) {
        const groupBearing = getBearingFromGroupContext(items[0].device, groupBearingContext, 90);
        roadBearing = getRoadFacingBearing(position, roadSegments, groupBearing);
      }
      let angleOffset;
      if (items.length === 2) {
        angleOffset = i === 0 ? -90 : 90; // Perpendicular to road
      } else if (items.length === 3) {
        angleOffset = -90 + i * 120; // 120 degrees apart
      } else if (items.length === 4) {
        angleOffset = -45 + i * 90; // 90 degrees apart in an X shape
      } else {
        angleOffset = i * (360 / items.length); // Evenly spaced
      }
      return roadBearing + angleOffset;
    };

    const combinedDevices = items.map((item, i) => {
      const [dx, dy] = getLocalMetersFrom(position, item.position);
      const reach = Math.hypot(dx, dy);
      const explicit = bearingOverrides[item.index];
      if (reach >= MIN_ARM_REACH_M && explicit === undefined) {
        return {
          device: item.device,
          index: item.index,
          side: 1,
          bearing: getBearingFromMeters(dx, dy),
          reach,
        };
      }
      return {
        device: item.device,
        index: item.index,
        side: 1,
        bearing: resolveFixedLanternBearing(item.device, fixedLayoutBearing(i), explicit),
        reach: reach >= MIN_ARM_REACH_M ? reach : LANTERN_ARM_HEAD_REACH_M,
      };
    });

    structures.push({
      type: 'multi-arm',
      poleId: getPoleId(items[0].device),
      position,
      devices: combinedDevices,
      primaryIndex: items[0].index,
    });
  });

  singles.forEach(({ device, index, position }) => {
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
    // The arm runs from just inside the pole out to the head, which sits
    // `reach` from the pole: above the lantern's own mark on a multi-arm pole.
    const reach =
      Number.isFinite(entry.reach) && entry.reach > 0 ? entry.reach : LANTERN_ARM_HEAD_REACH_M;
    const armLength = reach + 0.05;
    const armCenter = metersToLngLatByBearing(pos, (reach - 0.05) / 2, bearing);
    const headCenter = metersToLngLatByBearing(pos, reach, bearing);
    const glassCenter =
      structure.type === 'double-arm'
        ? metersToLngLatByBearing(headCenter, 0.08 * side, bearing + 90)
        : headCenter;

    parts.push(
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: rectanglePolygonMeters(armCenter, armLength, 0.5, bearing),
        },
        properties: { ...armProperties, part: 'arm', base: 10.05, height: 10.25 },
      },
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: rectanglePolygonMeters(headCenter, 1.2, 0.8, bearing),
        },
        properties: { ...armProperties, part: 'lamp-head', base: 9.85, height: 10.18 },
      },
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: rectanglePolygonMeters(glassCenter, 0.9, 0.6, bearing),
        },
        properties: { ...armProperties, part: 'lamp-glass', base: 10.18, height: 10.24 },
      },
    );
  });

  return parts;
};
