import {
  FAULT_ISSUE_STATES,
  SITE_ISSUE_STATES,
  getIssueDensityBand,
  toOperationalStatus,
} from './mapConstants.js';
import { isLanternOutOfService } from '../../utils/lanternStatus.js';
import { isInferredStatusVisible } from '../../utils/mapAudience.js';

const getLanternStableIdentity = (device = {}) =>
  [device.eui64, device.node_id, device.lantern_id, device.id].find(
    (value) => value !== null && value !== undefined && String(value).trim() !== '',
  );

export const getLanternPointFeatureId = (device = {}, fallbackIndex = 0) =>
  String(getLanternStableIdentity(device) ?? `lantern-${fallbackIndex}`);

const lanternPointFeatureCache = new WeakMap();
const lanternCollectionCache = new WeakMap();

export const EMPTY_LANTERN_COLLECTION = Object.freeze({
  type: 'FeatureCollection',
  features: Object.freeze([]),
});

/**
 * Which collection the live lantern layer paints.
 *
 * Three feed it: `scoped`, the classified points for the selected area;
 * `provisional`, the placeholders rebuilt from the position index while the
 * scoped snapshot is in flight; and `issueFallback`, the issue-only bootstrap
 * that is all the map has before either arrives.
 *
 * The rule that matters is what an EMPTY `scoped` means, because it means two
 * opposite things: the snapshot has not arrived yet, or the operator's filter
 * matched nothing. The two stand-ins answer the first and are exactly wrong
 * for the second -- both are unfiltered by construction. `issueFallback` is
 * every fault in the area, and a provisional point carries a stored status
 * hint rather than a classified state, so neither can honour a filter. Handed
 * one anyway they turn "nothing matches" into a map full of lanterns that do
 * not match: pressing Site issue in SETIAWANGSA, which has 0 of them, painted
 * all 399 of its lantern faults instead of clearing the map. With no filter,
 * an in-flight snapshot now combines the issue bootstrap with placeholders,
 * so the latter cannot hide the only points that carry fault icons.
 *
 * So while any filter is applied the scoped collection is the only answer,
 * and empty is a legitimate one.
 */
export function selectLiveLanternCollection({
  scoped,
  provisional,
  issueFallback,
  hasFilters = false,
  empty = EMPTY_LANTERN_COLLECTION,
}) {
  const scopedPoints = scoped?.features?.length ? scoped : null;
  if (hasFilters) return scopedPoints || empty;

  const provisionalPoints = provisional?.features?.length ? provisional : null;
  const issuePoints = issueFallback?.features?.length ? issueFallback : null;
  if (!provisionalPoints) return scopedPoints || issuePoints || empty;
  if (!scopedPoints) {
    if (!issuePoints) return provisionalPoints;

    // Keep the real issue points in front of the cached position placeholders.
    // The placeholders deliberately have no issue category, so choosing them
    // alone makes the map look healthy while a scoped request is in flight.
    // Skip a placeholder at an identical coordinate to avoid painting the
    // same pole twice; the issue feature wins and remains icon-bearing.
    const issuePositions = new Set(
      issuePoints.features
        .map((feature) => {
          const coordinates = feature?.geometry?.coordinates;
          if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
          const longitude = Number(coordinates[0]);
          const latitude = Number(coordinates[1]);
          return Number.isFinite(longitude) && Number.isFinite(latitude)
            ? `${latitude.toFixed(6)},${longitude.toFixed(6)}`
            : null;
        })
        .filter(Boolean),
    );
    const placeholders = provisionalPoints.features.filter((feature) => {
      const coordinates = feature?.geometry?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) return true;
      const longitude = Number(coordinates[0]);
      const latitude = Number(coordinates[1]);
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return true;
      return !issuePositions.has(`${latitude.toFixed(6)},${longitude.toFixed(6)}`);
    });
    return {
      type: 'FeatureCollection',
      features: [...issuePoints.features, ...placeholders],
    };
  }
  return {
    type: 'FeatureCollection',
    features: [...provisionalPoints.features, ...scopedPoints.features],
  };
}

/*
 * `presentation` is how a live area draws its lanterns (user rule 2026-10-13,
 * operating state apart from health):
 *
 *   'operating'  the first layer: ON or OFF only, from getLanternOperatingState
 *                -- a faulty lantern by whether it is lit -- and no fault
 *                sprite. `issueState` carries the same ON/OFF, so the sprite
 *                layer matches nothing and no shadow steps aside for one.
 *   'faults'     once a fault filter is picked: every lantern with a fault on
 *                its issue axis is FAULT at every zoom, with its sprite.
 *   'highlight'  a Device fault or Site issue row picked: every lantern is
 *                drawn in its operating colour as 'operating' draws it; the
 *                ones `isHighlighted` names also carry `highlighted` (a red
 *                ring) and keep their fault on the issue axis, so the
 *                overview sprite still marks them below FAULT_OVERVIEW_MAX_ZOOM
 *                (user, 2026-10-16: "not red markers when zoomed in -- their
 *                operating state, with a red ring").
 *
 * Without it (the city view, Historical) the lantern is drawn as before: its
 * display state's ON/OFF/FAULT, with the issue axis feeding the sprite.
 */
// The stored operating states the first layer draws (lanternStateService):
// ON yellow, OFF blue, UNKNOWN brown, LIFECYCLE (Project / Construction /
// Accident) violet.
const DRAWN_OPERATING_STATES = new Set(['ON', 'OFF', 'UNKNOWN', 'LIFECYCLE']);

export function buildLanternPointsGeoJson({
  devices,
  getLanternPosition,
  getLanternState,
  getLanternIssueState,
  getLanternOperatingState,
  presentation,
  isHighlighted,
  // The issue state a Site issue row's lanterns are marked with zoomed out
  // when their own is not a site issue (late power ON, under-voltage, or a
  // late lantern that also has a node fault): the site-issue icon
  // (SITE_ISSUE_STATE), so the row picked is the icon shown.
  highlightFallbackIssueState = null,
  // True when this lantern's mark was moved off the pole centre because it
  // shares that spot -- the disc layers draw those at a ground-locked size so
  // several marks on one pole stay separable (SHARED_MARK_* in LanternLayers).
  isSharedPoleMark,
}) {
  if (!devices || !devices.length) {
    return { type: 'FeatureCollection', features: [] };
  }

  const cachedCollection = lanternCollectionCache.get(devices);
  let allCachedValid = Boolean(
    cachedCollection && cachedCollection.features.length === devices.length,
  );

  const features = [];
  for (let index = 0; index < devices.length; index += 1) {
    const device = devices[index];
    const position = getLanternPosition(device);
    if (!position) {
      allCachedValid = false;
      continue;
    }
    const state = getLanternState(device);
    // The Operational Map's three-status projection. `issueState` is carried
    // separately because daytime stale nodes render as OFF while their last
    // detected fault still needs to feed the issue icon and hex columns.
    let status = toOperationalStatus(state);
    let issueState = getLanternIssueState?.(device) || state;
    const highlighted = presentation === 'highlight' && isHighlighted?.(device) === true;
    if (
      (presentation === 'operating' || presentation === 'highlight') &&
      getLanternOperatingState
    ) {
      const operating = getLanternOperatingState(device);
      status = DRAWN_OPERATING_STATES.has(operating) ? operating : 'OFF';
      if (!highlighted) issueState = status;
      else if (highlightFallbackIssueState && !SITE_ISSUE_STATE_SET.has(issueState))
        issueState = highlightFallbackIssueState;
    } else if (presentation === 'faults' && FAULT_ISSUE_STATE_SET.has(issueState)) {
      status = 'FAULT';
    }
    // Not confirmed by a reading (lanternStateService), ringed on the map: an
    // operating state inferred from the lit cycle, or -- where the lantern is
    // drawn as its fault -- a fault carried over, not tested this night.
    // Installed within the highlight period, 90 days unless changed in
    // Settings (lanternStateService.installationOf): a green ring and badge
    // around its usual dot.
    const newlyInstalled = device.newly_installed === true;
    const inferred =
      isInferredStatusVisible() &&
      (status === 'FAULT'
        ? ['CARRIED_OVER', 'UNVERIFIED'].includes(device.fault_freshness)
        : device.state_source === 'schedule' && device.state_confirmed === false);
    const featureId = getLanternPointFeatureId(device, index);
    const hasStableIdentity = getLanternStableIdentity(device) !== undefined;
    const stale = device.__mapStale === true;
    const sharedPole = isSharedPoleMark?.(device) === true;
    // Marked out of service from a field report: drawn with an X on top.
    const outOfService = isLanternOutOfService(device);
    const label = device.eui64 ? device.eui64.substring(0, 6) : device.node_id || 'NODE';
    const cached =
      device && typeof device === 'object' ? lanternPointFeatureCache.get(device) : null;

    if (
      cached &&
      cached.featureId === featureId &&
      cached.lng === position[0] &&
      cached.lat === position[1] &&
      cached.state === state &&
      cached.issueState === issueState &&
      cached.status === status &&
      cached.stale === stale &&
      cached.sharedPole === sharedPole &&
      cached.outOfService === outOfService &&
      cached.inferred === inferred &&
      cached.newlyInstalled === newlyInstalled &&
      cached.highlighted === highlighted &&
      cached.label === label
    ) {
      features.push(cached.feature);
      continue;
    }

    allCachedValid = false;
    const feature = {
      id: featureId,
      type: 'Feature',
      geometry: { type: 'Point', coordinates: position },
      properties: {
        ...(hasStableIdentity ? {} : { array_index: index }),
        identity: featureId,
        state,
        issueState,
        status,
        stale,
        // Only carried when true: an extra `false` on every one of ~40k
        // features is pure payload for the common case.
        ...(sharedPole ? { shared_pole: true } : {}),
        ...(outOfService ? { out_of_service: true } : {}),
        ...(inferred ? { inferred: true } : {}),
        ...(newlyInstalled ? { newly_installed: true } : {}),
        ...(highlighted ? { highlighted: true } : {}),
        label,
      },
    };
    features.push(feature);
    if (device && typeof device === 'object') {
      lanternPointFeatureCache.set(device, {
        feature,
        featureId,
        label,
        lat: position[1],
        lng: position[0],
        stale,
        sharedPole,
        outOfService,
        inferred,
        newlyInstalled,
        highlighted,
        state,
        issueState,
        status,
      });
    }
  }

  if (allCachedValid && cachedCollection) {
    return cachedCollection;
  }

  const result = {
    type: 'FeatureCollection',
    features,
  };
  if (Array.isArray(devices)) {
    lanternCollectionCache.set(devices, result);
  }
  return result;
}

const FAULT_ISSUE_STATE_SET = new Set(FAULT_ISSUE_STATES);
const SITE_ISSUE_STATE_SET = new Set(SITE_ISSUE_STATES);
const normalizeAllowedIssueStates = (states) => {
  if (!states?.length) return FAULT_ISSUE_STATE_SET;
  return new Set(states.filter((state) => FAULT_ISSUE_STATE_SET.has(state)));
};

function hexPolygonMeters(center, radiusMeters = 18) {
  const coords = [];
  const [cLng, cLat] = center;

  for (let i = 0; i <= 6; i += 1) {
    const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
    const dx = Math.cos(angle) * radiusMeters;
    const dy = Math.sin(angle) * radiusMeters;
    coords.push([cLng + dx / M_PER_DEG_LNG, cLat + dy / M_PER_DEG_LAT]);
  }

  return [coords];
}

// --- Shared Hex Grid Projection Constants ---
const KL_MID_LAT = 3.14;
const M_PER_DEG_LAT = 111320;
const M_PER_DEG_LNG = 111320 * Math.cos((KL_MID_LAT * Math.PI) / 180);

export function getHexBin(lng, lat, radiusMeters) {
  const dx = (lng - HEX_GRID_ORIGIN_LNG) * M_PER_DEG_LNG;
  const dy = (lat - HEX_GRID_ORIGIN_LAT) * M_PER_DEG_LAT;

  const q = ((Math.sqrt(3) / 3) * dx - (1 / 3) * dy) / radiusMeters;
  const r = ((2 / 3) * dy) / radiusMeters;
  const s = -q - r;

  let qi = Math.round(q);
  let ri = Math.round(r);
  let si = Math.round(s);

  const qDiff = Math.abs(qi - q);
  const rDiff = Math.abs(ri - r);
  const sDiff = Math.abs(si - s);

  if (qDiff > rDiff && qDiff > sDiff) qi = -ri - si;
  else if (rDiff > sDiff) ri = -qi - si;

  const cx = radiusMeters * Math.sqrt(3) * (qi + ri / 2);
  const cy = radiusMeters * (3 / 2) * ri;

  return {
    key: `${qi},${ri}`,
    center: [HEX_GRID_ORIGIN_LNG + cx / M_PER_DEG_LNG, HEX_GRID_ORIGIN_LAT + cy / M_PER_DEG_LAT],
  };
}

// Cell (q, r) of the grid getHexBin bins into: its key, centre and closed
// ring, the same hexagon the issue focus draws round a column (image 1 of the
// user's 4 Nov report). Late power ON outlines are filled with these cells.
export function mapHexCell(q, r, radiusMeters) {
  const cx = radiusMeters * Math.sqrt(3) * (q + r / 2);
  const cy = radiusMeters * (3 / 2) * r;
  const center = [
    HEX_GRID_ORIGIN_LNG + cx / M_PER_DEG_LNG,
    HEX_GRID_ORIGIN_LAT + cy / M_PER_DEG_LAT,
  ];
  return { key: `${q},${r}`, center, ring: hexPolygonMeters(center, radiusMeters)[0] };
}

export function buildIssueAreaBaselineBins(devices = [], getLanternPosition, hexRadiusMeters = 45) {
  const bins = new Map();
  devices.forEach((device) => {
    const coordinates = getLanternPosition?.(device);
    if (!Array.isArray(coordinates)) return;
    const [lng, lat] = coordinates.map(Number);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    const bin = getHexBin(lng, lat, hexRadiusMeters);
    const cached = bins.get(bin.key);
    if (cached) cached.totalCount += 1;
    else bins.set(bin.key, { center: bin.center, totalCount: 1 });
  });
  return bins;
}

export function unpackIssueAreaBaselineBins(snapshot) {
  const packedBins = snapshot?.bins;
  if (!Array.isArray(packedBins) || !packedBins.length) return null;

  const radiusMeters = Number(snapshot.radius_meters || 45);
  const originLng = Number(snapshot.origin_lng ?? HEX_GRID_ORIGIN_LNG);
  const originLat = Number(snapshot.origin_lat ?? HEX_GRID_ORIGIN_LAT);
  const midLat = Number(snapshot.mid_lat ?? KL_MID_LAT);
  if (
    !Number.isFinite(radiusMeters) ||
    radiusMeters <= 0 ||
    !Number.isFinite(originLng) ||
    !Number.isFinite(originLat) ||
    !Number.isFinite(midLat)
  )
    return null;

  const metersPerDegreeLng = M_PER_DEG_LAT * Math.cos((midLat * Math.PI) / 180);
  const bins = new Map();
  packedBins.forEach((packed) => {
    if (!Array.isArray(packed) || packed.length < 3) return;
    const q = Number(packed[0]);
    const r = Number(packed[1]);
    const totalCount = Number(packed[2]);
    if (![q, r, totalCount].every(Number.isFinite) || totalCount <= 0) return;

    const centerX = radiusMeters * Math.sqrt(3) * (q + r / 2);
    const centerY = radiusMeters * (3 / 2) * r;
    bins.set(`${q},${r}`, {
      center: [originLng + centerX / metersPerDegreeLng, originLat + centerY / M_PER_DEG_LAT],
      totalCount,
    });
  });

  return bins.size ? bins : null;
}

const baselineHexBinsCache = new WeakMap();

function getBaselineHexBins(baselineGeoJson, hexRadiusMeters) {
  if (baselineGeoJson instanceof Map) return baselineGeoJson;
  if (!baselineGeoJson?.features || typeof baselineGeoJson !== 'object') return null;

  let binsByRadius = baselineHexBinsCache.get(baselineGeoJson);
  if (!binsByRadius) {
    binsByRadius = new Map();
    baselineHexBinsCache.set(baselineGeoJson, binsByRadius);
  }
  if (binsByRadius.has(hexRadiusMeters)) return binsByRadius.get(hexRadiusMeters);

  const bins = new Map();
  baselineGeoJson.features.forEach((feature) => {
    const coordinates = feature.geometry?.coordinates;
    if (!Array.isArray(coordinates)) return;
    const [lng, lat] = coordinates.map(Number);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    const bin = getHexBin(lng, lat, hexRadiusMeters);
    const cached = bins.get(bin.key);
    if (cached) {
      cached.totalCount += 1;
    } else {
      bins.set(bin.key, { center: bin.center, totalCount: 1 });
    }
  });
  binsByRadius.set(hexRadiusMeters, bins);
  return bins;
}

// `acceptAnyState` bins every feature given, whatever its state: the
// Historical panel's rows (ON, Late power ON, Accident pole ...) raise bars of
// their own lanterns, named by `label` (user, 2026-10-20).
export function buildIssueAreaGeoJson(
  lanternsGeoJson,
  hexRadiusMeters = 45,
  allowedIssueStates = null,
  baselineGeoJson = null,
  colorFilter = null,
  { acceptAnyState = false, label = null } = {},
) {
  const clustersMap = new Map();
  const allowedStateSet = normalizeAllowedIssueStates(allowedIssueStates);

  // Baseline bins contain every registered lantern, but only materialize
  // cluster objects for bins that actually contain a matching issue.
  const baselineBins = getBaselineHexBins(baselineGeoJson, hexRadiusMeters);
  const hasBaselineTotals = Boolean(baselineBins);

  lanternsGeoJson.features.forEach((feature) => {
    const state = feature.properties?.issueState || feature.properties?.state;
    if (!acceptAnyState && !allowedStateSet.has(state)) return;
    const coordinates = feature.geometry?.coordinates;
    if (!Array.isArray(coordinates)) return;

    const [lng, lat] = coordinates.map(Number);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    // Bin into fixed hexagon grid
    const bin = getHexBin(lng, lat, hexRadiusMeters);

    let cluster = clustersMap.get(bin.key);
    if (!cluster) {
      const baselineBin = baselineBins?.get(bin.key);
      cluster = {
        totalCount: Number(baselineBin?.totalCount || 0),
        count: 0,
        center: baselineBin?.center || bin.center,
        points: [],
        states: {},
        dominantState: state,
      };
      clustersMap.set(bin.key, cluster);
    }

    if (!hasBaselineTotals) {
      cluster.totalCount += 1;
    }

    cluster.count += 1;
    cluster.points.push([lng, lat]);
    cluster.states[state] = (cluster.states[state] || 0) + 1;
    cluster.dominantState =
      Object.entries(cluster.states).sort((a, b) => b[1] - a[1])[0]?.[0] || state;
  });

  const features = Array.from(clustersMap.values())
    .filter((cluster) => cluster.count > 0)
    .map((cluster) => {
      const center = cluster.center;
      const count = cluster.count;
      const totalCount = Math.max(count, cluster.totalCount);
      const faultPct = Math.round((count / Math.max(1, totalCount)) * 100);

      // A hex column is a DENSITY reading, so its colour is always the share of
      // the bin's registered lanterns that are faulted, on the four bands in
      // ISSUE_DENSITY_BANDS ("< 25% / 25-49% / 50-74% / 75-100%").
      //
      // The dominant fault type used to win here, which broke the reading in
      // two ways: two bins with the same density looked like different
      // severities purely because different rules fired in them, and the
      // density legend's own filter (`colorFilter` below) compares against a
      // band colour, so it could never match a bar that had been painted a
      // fault-type colour instead. Which lanterns count into a bin is the
      // issue-type filter's job (`allowedIssueStates` above); how full the bin
      // is, is this colour's job.
      const densityBand = getIssueDensityBand(faultPct);
      const color = densityBand.color;

      const severityBand =
        count === 1 ? 'single' : count <= 5 ? 'low' : count <= 10 ? 'medium' : 'high';
      const barRadius = hexRadiusMeters;

      const bandStartCount = {
        single: 1,
        low: 2,
        medium: 6,
        high: 11,
      }[severityBand];
      const bandMinHeight = {
        single: 180,
        low: 360,
        medium: 760,
        high: 1280,
      }[severityBand];
      const bandHeightStep = {
        single: 0,
        low: 95,
        medium: 110,
        high: 125,
      }[severityBand];
      const height = Math.min(
        2400,
        bandMinHeight + Math.max(0, count - bandStartCount) * bandHeightStep,
      );

      if (colorFilter && color !== colorFilter) {
        return null;
      }

      return {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: hexPolygonMeters(center, barRadius),
        },
        properties: {
          count,
          totalCount,
          faultPct,
          color,
          densityBand: densityBand.key,
          severityBand,
          dominantState: cluster.dominantState,
          critical: cluster.states.CRITICAL || 0,
          lanternFault: cluster.states.LANTERN_FAULT || 0,
          supplyFault: cluster.states.SUPPLY_FAULT || 0,
          dayBurner: cluster.states.DAY_BURNER || 0,
          nodeFault: cluster.states.NODE_FAULT || 0,
          sensorFault: cluster.states.SENSOR_FAULT || 0,
          assetFault: cluster.states.ASSET_FAULT || 0,
          blackoutLanterns: cluster.states.BLACKOUT || 0,
          ...(label ? { filterLabel: label } : {}),
          centerLng: center[0],
          centerLat: center[1],
          height,
          base: 0,
          radius: barRadius,
        },
      };
    })
    .filter(Boolean);

  return {
    type: 'FeatureCollection',
    features,
  };
}

export function buildIssueFocusGeoJson(issueArea) {
  const lng = Number(issueArea?.centerLng);
  const lat = Number(issueArea?.centerLat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    return { type: 'FeatureCollection', features: [] };
  }

  const barRadius = Number(issueArea?.radius || 60);
  const focusRadius = barRadius;

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: hexPolygonMeters([lng, lat], focusRadius),
        },
        properties: {
          ...issueArea,
          radius: focusRadius,
        },
      },
    ],
  };
}

// -------------------------------------------------------
// Hex Grid Overlay — uniform tessellating hexagon grid
// -------------------------------------------------------

/**
 * Fixed origin for the hex grid.  Every hexagon position is deterministic
 * relative to this point, ensuring the grid never shifts regardless of
 * viewport.  Positioned outside the KL parliament boundaries.
 */
const HEX_GRID_ORIGIN_LNG = 101.4;
const HEX_GRID_ORIGIN_LAT = 2.9;

// --- Point-in-polygon helpers for boundary clipping ---

function pointInRingGrid([lng, lat], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPolygonGrid(point, polygon) {
  if (!polygon?.length || !pointInRingGrid(point, polygon[0])) return false;
  return !polygon.slice(1).some((hole) => pointInRingGrid(point, hole));
}

function calculateFeatureBBox(feature) {
  const geom = feature?.geometry;
  if (!geom) return null;
  let minLng = 180,
    maxLng = -180,
    minLat = 90,
    maxLat = -90;
  const polys =
    geom.type === 'Polygon'
      ? [geom.coordinates]
      : geom.type === 'MultiPolygon'
        ? geom.coordinates
        : [];
  polys.forEach((polygon) => {
    (polygon[0] || []).forEach(([lng, lat]) => {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    });
  });
  if (minLng > maxLng) return null;
  return [minLng, minLat, maxLng, maxLat];
}

function isPointInAnyBoundary(point, boundaryItems) {
  if (!boundaryItems?.length) return true; // no boundaries = no filtering
  const [lng, lat] = point;
  return boundaryItems.some(({ feature, bbox }) => {
    if (bbox && (lng < bbox[0] || lng > bbox[2] || lat < bbox[1] || lat > bbox[3])) {
      return false; // Fast BBox rejection in O(1)
    }
    const { type, coordinates } = feature.geometry || {};
    if (type === 'Polygon') return pointInPolygonGrid(point, coordinates);
    if (type === 'MultiPolygon') return coordinates.some((poly) => pointInPolygonGrid(point, poly));
    return false;
  });
}

// Global memoization cache for buildHexGridGeoJson
let cachedHexGrid = null;
let cachedHexGridKey = '';

/**
 * Generates a tessellating pointy-top hexagon grid covering the given
 * rectangular bounds, clipped to only include hexagons whose centre falls
 * inside one of the boundary features (parliament polygons).
 *
 * Returns a FeatureCollection containing a single MultiPolygon feature
 * with all hex cells.
 *
 * @param {Object} bounds  – { north, south, east, west } in degrees.
 * @param {number} radiusMeters – Centre-to-vertex distance of each hex.
 * @param {Array}  boundaryFeatures – GeoJSON features to clip the grid to.
 * @returns {Object} GeoJSON FeatureCollection.
 */
export function buildHexGridGeoJson(bounds, radiusMeters = 140, boundaryFeatures = null) {
  const empty = { type: 'FeatureCollection', features: [] };
  if (!bounds || !Number.isFinite(bounds.north)) return empty;

  const { north, south, east, west } = bounds;
  if (![north, south, east, west].every(Number.isFinite)) return empty;

  // Memoization Key Check
  const featureCount = boundaryFeatures?.length || 0;
  const cacheKey = `${north.toFixed(4)},${south.toFixed(4)},${east.toFixed(4)},${west.toFixed(4)}:${radiusMeters}:${featureCount}`;
  if (cachedHexGrid && cachedHexGridKey === cacheKey) {
    return cachedHexGrid;
  }

  const R = radiusMeters;
  const sqrt3 = Math.sqrt(3);

  // Pointy-top tessellation spacings (in metres)
  const colSpacingM = sqrt3 * R; // horizontal centre-to-centre
  const rowSpacingM = 1.5 * R; // vertical centre-to-centre
  const oddRowOffsetM = colSpacingM / 2; // horizontal shift for odd rows

  // Pad bounds by a few hex radii so edge hexagons aren't clipped
  const padM = R * 3;
  const southM = (south - HEX_GRID_ORIGIN_LAT) * M_PER_DEG_LAT - padM;
  const northM = (north - HEX_GRID_ORIGIN_LAT) * M_PER_DEG_LAT + padM;
  const westM = (west - HEX_GRID_ORIGIN_LNG) * M_PER_DEG_LNG - padM;
  const eastM = (east - HEX_GRID_ORIGIN_LNG) * M_PER_DEG_LNG + padM;

  const minRow = Math.floor(southM / rowSpacingM) - 3;
  const maxRow = Math.ceil(northM / rowSpacingM) + 3;
  const minCol = Math.floor((westM - oddRowOffsetM) / colSpacingM) - 3;
  const maxCol = Math.ceil((eastM + oddRowOffsetM) / colSpacingM) + 3;

  const numRows = maxRow - minRow + 1;
  const numCols = maxCol - minCol + 1;
  const estimated = numRows * numCols;

  // Safety valve — avoid locking the browser for extreme bounds
  if (estimated <= 0 || estimated > 500000) return empty;

  // Pre-compute the 7 vertex offsets (in degrees) for a pointy-top hex
  const vOff = [];
  for (let i = 0; i <= 6; i += 1) {
    const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
    vOff.push([(Math.cos(angle) * R) / M_PER_DEG_LNG, (Math.sin(angle) * R) / M_PER_DEG_LAT]);
  }

  // Pre-calculate feature BBoxes for boundaryFeatures
  const boundaryItems = boundaryFeatures?.map((feature) => ({
    feature,
    bbox: calculateFeatureBBox(feature),
  }));

  // Pass 1: Identify all hexagons that touch or lie near the boundary
  const insideSet = new Set();

  for (let row = minRow; row <= maxRow; row += 1) {
    const isOdd = ((row % 2) + 2) % 2 === 1; // handles negative row modulo
    const offsetM = isOdd ? oddRowOffsetM : 0;
    const cLat = HEX_GRID_ORIGIN_LAT + (row * rowSpacingM) / M_PER_DEG_LAT;

    for (let col = minCol; col <= maxCol; col += 1) {
      const cLng = HEX_GRID_ORIGIN_LNG + (col * colSpacingM + offsetM) / M_PER_DEG_LNG;

      let isInside = !boundaryItems;
      if (boundaryItems) {
        isInside = isPointInAnyBoundary([cLng, cLat], boundaryItems);
      }

      if (isInside) {
        insideSet.add(`${row},${col}`);
      }
    }
  }

  // Pass 2: Expand the grid by adding neighbors to cover outlying lanterns
  function expandGridSet(hexSet) {
    const expanded = new Set(hexSet);
    for (const key of hexSet) {
      const [r, c] = key.split(',').map(Number);
      const isOdd = ((r % 2) + 2) % 2 === 1;
      expanded.add(`${r},${c - 1}`);
      expanded.add(`${r},${c + 1}`);
      expanded.add(`${r - 1},${c}`);
      expanded.add(`${r + 1},${c}`);
      if (isOdd) {
        expanded.add(`${r - 1},${c + 1}`);
        expanded.add(`${r + 1},${c + 1}`);
      } else {
        expanded.add(`${r - 1},${c - 1}`);
        expanded.add(`${r + 1},${c - 1}`);
      }
    }
    return expanded;
  }

  // Pad by 2 rings of hexagons to ensure ample coverage of the borders
  let finalSet = expandGridSet(insideSet);
  finalSet = expandGridSet(finalSet);

  // Pass 3: Generate the actual polygons
  const polygons = [];
  for (const key of finalSet) {
    const [row, col] = key.split(',').map(Number);
    const isOdd = ((row % 2) + 2) % 2 === 1;
    const offsetM = isOdd ? oddRowOffsetM : 0;
    const cLat = HEX_GRID_ORIGIN_LAT + (row * rowSpacingM) / M_PER_DEG_LAT;
    const cLng = HEX_GRID_ORIGIN_LNG + (col * colSpacingM + offsetM) / M_PER_DEG_LNG;

    polygons.push([
      [
        [cLng + vOff[0][0], cLat + vOff[0][1]],
        [cLng + vOff[1][0], cLat + vOff[1][1]],
        [cLng + vOff[2][0], cLat + vOff[2][1]],
        [cLng + vOff[3][0], cLat + vOff[3][1]],
        [cLng + vOff[4][0], cLat + vOff[4][1]],
        [cLng + vOff[5][0], cLat + vOff[5][1]],
        [cLng + vOff[6][0], cLat + vOff[6][1]],
      ],
    ]);
  }

  if (!polygons.length) return empty;

  const result = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'MultiPolygon',
          coordinates: polygons,
        },
        properties: {
          type: 'hex-grid',
          radiusMeters: R,
          hexCount: polygons.length,
        },
      },
    ],
  };

  cachedHexGrid = result;
  cachedHexGridKey = cacheKey;
  return result;
}
