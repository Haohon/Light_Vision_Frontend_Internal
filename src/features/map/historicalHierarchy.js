/*
|--------------------------------------------------------------------------
| Historical Hierarchy
|--------------------------------------------------------------------------
| The historical map answers "what was broken during this hour", so its
| WHERE list is built from the hour's issue records rather than from the
| lantern inventory: an area lists only the groups that actually had a fault
| in the reviewed hour, and a group lists only the lanterns that had one.
|
| This mirrors the incident dashboard's parliament -> group drill-down
| (buildIncidentNightHierarchy) so the three map tabs navigate identically.
| The fault vocabulary lives here too, since both the tree and the map layers
| have to agree on what counts as an issue.
|--------------------------------------------------------------------------
*/

import { canonicalizeParliamentName } from './mapConstants.js';

export const HISTORICAL_ISSUE_COLORS = Object.freeze({
  CRITICAL: '#7f1d1d',
  POWER_CUT: '#7f1d1d',
  BLACKOUT: '#8b5cf6',
  LANTERN_FAULT: '#ef4444',
  SUPPLY_FAULT: '#3b82f6',
  DAY_BURNER: '#f97316',
  SENSOR_FAULT: '#facc15',
  NODE_FAULT: '#c084fc',
  ASSET_FAULT: '#ec4899',
  OFFLINE: '#64748b',
  INCOMPLETE_TELEMETRY: '#38bdf8',
});

export const HISTORICAL_FAULT_STATES = Object.freeze([
  'CRITICAL',
  'BLACKOUT',
  'SUPPLY_FAULT',
  'LANTERN_FAULT',
  'DAY_BURNER',
  'SENSOR_FAULT',
  'NODE_FAULT',
  'ASSET_FAULT',
  'INCOMPLETE_TELEMETRY',
]);

export const HISTORICAL_ISSUE_LABELS = Object.freeze({
  CRITICAL: 'Critical',
  POWER_CUT: 'Critical',
  BLACKOUT: 'Blackout',
  LANTERN_FAULT: 'Lantern fault',
  SUPPLY_FAULT: 'Supply fault',
  DAY_BURNER: 'Day burner',
  SENSOR_FAULT: 'Sensor fault',
  NODE_FAULT: 'Node fault',
  ASSET_FAULT: 'Asset event',
  OFFLINE: 'Offline',
  INCOMPLETE_TELEMETRY: 'Incomplete telemetry',
  ON: 'On',
  DIM: 'Dimmed',
  OFF: 'Off',
  UNKNOWN: 'No reading',
});

export const historicalStatusToLanternState = (status) => {
  const token = String(status || '').toUpperCase();
  if (
    token === 'CRITICAL' ||
    token === 'POWER_CUT' ||
    token === 'POWER_LOSS' ||
    token === 'E2' ||
    token === 'AC_LOSS' ||
    token === 'AC_MISSING'
  )
    return 'CRITICAL';
  if (token === 'BLACKOUT') return 'BLACKOUT';
  if (token === 'LANTERN_FAULT' || token === 'FAULT') return 'LANTERN_FAULT';
  if (token === 'SUPPLY_FAULT') return 'SUPPLY_FAULT';
  if (token === 'DAY_BURNER' || token === 'DAY_BURNING') return 'DAY_BURNER';
  if (token === 'SENSOR_FAULT') return 'SENSOR_FAULT';
  if (token === 'NODE_FAULT') return 'NODE_FAULT';
  if (token === 'ASSET_FAULT') return 'ASSET_FAULT';
  if (token === 'OFFLINE') return 'OFFLINE';
  if (token === 'ON' || token === 'DIM') return 'ON';
  if (token === 'OFF') return 'OFF';
  return token || 'UNKNOWN';
};

const FAULT_STATE_SET = new Set(HISTORICAL_FAULT_STATES);

export const isHistoricalFaultState = (state) =>
  FAULT_STATE_SET.has(String(state || '').toUpperCase());

export const historicalIssueLabel = (state) =>
  HISTORICAL_ISSUE_LABELS[String(state || '').toUpperCase()] ||
  String(state || 'Unknown').replace(/_/g, ' ');

export const historicalIssueColor = (state) =>
  HISTORICAL_ISSUE_COLORS[String(state || '').toUpperCase()] || '#f97316';

// A fault the lantern was still latched into while sending nothing in the
// reviewed hour. Silence does not clear a fault, so the marker stays on the
// map in its own fault colour -- mixed toward the basemap so an operator can
// see at a glance which faults were observed in that hour and which are
// carried over. Same treatment the live map gives a stale lantern.
const RETAINED_MIX = 0.55;
const RETAINED_TOWARD = [71, 85, 105]; // slate-600, the panel's muted ground

export const historicalRetainedColor = (color) => {
  const hex = String(color || '')
    .trim()
    .replace('#', '');
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return '#64748b';
  const mixed = [0, 1, 2].map((index) => {
    const channel = parseInt(full.slice(index * 2, index * 2 + 2), 16);
    return Math.round(channel * (1 - RETAINED_MIX) + RETAINED_TOWARD[index] * RETAINED_MIX);
  });
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

/** The state a feature is counted under, however the backend spelled it. */
export const historicalFeatureState = (properties = {}) =>
  String(
    properties.state ||
      historicalStatusToLanternState(properties.status || properties.final_status),
  ).toUpperCase();

/*
 * Whether a feature belongs under a picked fault type. Blackout is the
 * blackout group: its lanterns are Critical Faults carrying the group's id
 * (blackout_group_id, s5-api markHistoricalBlackoutRows), so picking Blackout
 * shows the critical faults inside the groups, and the hour's Blackout count
 * is the number of groups among them.
 */
export const matchesHistoricalFaultType = (properties = {}, faultType = null) => {
  const state = historicalFeatureState(properties);
  if (!isHistoricalFaultState(state)) return false;
  const wanted = String(faultType || '').toUpperCase();
  if (!wanted || wanted === 'ALL_FAULTS') return true;
  if (wanted === 'BLACKOUT') return Boolean(properties.blackout_group_id) || state === 'BLACKOUT';
  return state === wanted;
};

export const historicalFeatureGroupId = (properties = {}) =>
  String(
    properties.group_id || properties.group_name || properties.group || properties.zone_name || '',
  ).trim();

const featureCoordinates = (feature) => {
  const coords = feature?.geometry?.coordinates;
  const lon = Number(Array.isArray(coords) ? coords[0] : feature?.properties?.lon);
  const lat = Number(Array.isArray(coords) ? coords[1] : feature?.properties?.lat);
  return Number.isFinite(lon) && Number.isFinite(lat) ? [lon, lat] : null;
};

const growBounds = (bounds, [lon, lat]) => {
  if (!bounds)
    return [
      [lon, lat],
      [lon, lat],
    ];
  const [[west, south], [east, north]] = bounds;
  return [
    [Math.min(west, lon), Math.min(south, lat)],
    [Math.max(east, lon), Math.max(north, lat)],
  ];
};

const UNASSIGNED_GROUP = 'Unassigned group';

/**
 * Groups within one area that had at least one issue in the reviewed hour.
 *
 * @param {Array}  features            the hour's issue features (GeoJSON).
 * @param {object} options
 * @param {string} options.parliamentName  area to scope to; omit for all areas.
 * @param {string} options.faultType       'ALL_FAULTS'/null, or one state to keep.
 * @returns {{groups: Array, totalIssues: number, bounds: Array|null}}
 */
export const buildHistoricalGroupHierarchy = (
  features,
  { parliamentName = null, faultType = null } = {},
) => {
  const wantedParliament = parliamentName ? canonicalizeParliamentName(parliamentName) : null;
  const wantedState =
    faultType && faultType !== 'ALL_FAULTS' ? String(faultType).toUpperCase() : null;

  const byGroup = new Map();
  let totalIssues = 0;
  let bounds = null;

  (Array.isArray(features) ? features : []).forEach((feature) => {
    const properties = feature?.properties || {};
    if (properties.kind === 'aggregate') return;

    const state = historicalFeatureState(properties);
    if (!matchesHistoricalFaultType(properties, wantedState)) return;

    if (wantedParliament) {
      const area =
        properties.parliament || properties.parlimen || properties.PARLIMEN || properties.region;
      if (canonicalizeParliamentName(area) !== wantedParliament) return;
    }

    const position = featureCoordinates(feature);
    const groupId = historicalFeatureGroupId(properties) || UNASSIGNED_GROUP;
    const entry = byGroup.get(groupId) || {
      groupId,
      issues: 0,
      stateCounts: new Map(),
      bounds: null,
    };

    entry.issues += 1;
    entry.stateCounts.set(state, (entry.stateCounts.get(state) || 0) + 1);
    if (position) {
      entry.bounds = growBounds(entry.bounds, position);
      bounds = growBounds(bounds, position);
    }
    byGroup.set(groupId, entry);
    totalIssues += 1;
  });

  const groups = [...byGroup.values()]
    .map((entry) => ({
      groupId: entry.groupId,
      issues: entry.issues,
      bounds: entry.bounds,
      // Worst-first, so the row's leading colour is the group's worst fault.
      states: [...entry.stateCounts.entries()]
        .map(([state, count]) => ({
          state,
          count,
          label: historicalIssueLabel(state),
          color: historicalIssueColor(state),
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    }))
    // Most-affected first: the reason for opening this list is triage.
    .sort((a, b) => b.issues - a.issues || a.groupId.localeCompare(b.groupId));

  return { groups, totalIssues, bounds };
};

export default buildHistoricalGroupHierarchy;

/*
|--------------------------------------------------------------------------
| On-screen geometry bounds
|--------------------------------------------------------------------------
| The reviewed hour's dataset is scoped to the SELECTION (an area, or the whole
| city), never to the camera -- that is what keeps the hex-bar totals identical
| however far the operator zooms. The 3D pole models are the exception: they are
| close-up detail, so they are built only for lanterns near the camera. These
| helpers draw that box.
|--------------------------------------------------------------------------
*/

// A quarter of the viewport span on each side, so poles are already built
// before they pan into view rather than popping in at the edge.
const GEOMETRY_BOUNDS_PAD_RATIO = 0.25;
const GEOMETRY_BOUNDS_MIN_PAD_DEGREES = 0.0008;

const finite = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

/** Pad a viewport into the box that pole geometry is built for. */
export const padHistoricalGeometryBounds = (viewport) => {
  if (!viewport) return null;
  const north = finite(viewport.north);
  const south = finite(viewport.south);
  const east = finite(viewport.east);
  const west = finite(viewport.west);
  if (north === null || south === null || east === null || west === null) return null;

  const latPad = Math.max(
    GEOMETRY_BOUNDS_MIN_PAD_DEGREES,
    (north - south) * GEOMETRY_BOUNDS_PAD_RATIO,
  );
  const lngPad = Math.max(
    GEOMETRY_BOUNDS_MIN_PAD_DEGREES,
    (east - west) * GEOMETRY_BOUNDS_PAD_RATIO,
  );
  return {
    north: north + latPad,
    south: south - latPad,
    east: east + lngPad,
    west: west - lngPad,
  };
};

/** Whether a lantern is close enough to the camera to be worth modelling. */
export const isWithinHistoricalGeometryBounds = (bounds, lon, lat) => {
  if (!bounds) return true;
  const x = finite(lon);
  const y = finite(lat);
  if (x === null || y === null) return false;
  return y <= bounds.north && y >= bounds.south && x <= bounds.east && x >= bounds.west;
};
