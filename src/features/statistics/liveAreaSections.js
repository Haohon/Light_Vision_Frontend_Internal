/*
 * Statistics' Parliament Health in the Live map's own sections (user, 10 Nov
 * 2026: "rearrange the issue type, following what live map ... the type of
 * status/issue shall show in here").
 *
 * Each area is counted exactly as the Live map's right panel counts an open
 * area: countStateDimensions over that area's network, from the same area
 * payload (fetchMapDetailOverview, shared query cache). So the bars and the
 * panel can never disagree, and no old category (Critical, Supply Fault,
 * Sensor Fault, Day Burner, Asset Event) survives here.
 *
 * The four sections overlap -- an OFF lantern can carry a Lantern fault -- so
 * each is its own bar, never one stack.
 */
import {
  countStateDimensions,
  getReportedIssue,
  getSiteCondition,
  DEVICE_LANTERN,
  DEVICE_NODE,
  DEVICE_NODE_DEGRADED,
  LIFECYCLE_ACCIDENT,
  LIFECYCLE_DECOMMISSIONED,
  LIFECYCLE_PROJECT,
  OPERATING_LIFECYCLE,
  OPERATING_OFF,
  OPERATING_ON,
  OPERATING_UNKNOWN,
  SITE_GROUP_POWER_LOSS,
  SITE_LATE_POWER_ON,
  SITE_OVER_VOLTAGE,
  SITE_POWER_LOSS,
  SITE_UNDER_VOLTAGE,
} from '../map/stateDimensions.js';
import { normalizeLanternOverview } from '../map/mapData.js';

// Labels as the Live map's right panel words them; colours as its dots where
// it has them (ON yellow, OFF blue, out of service purple, unknown brown).
export const LIVE_SECTIONS = Object.freeze([
  {
    key: 'operating',
    title: 'Operating state',
    rows: [
      { key: `operating_${OPERATING_ON}`, label: 'ON', color: '#eab308' },
      { key: `operating_${OPERATING_OFF}`, label: 'OFF', color: '#3b82f6' },
      {
        key: `operating_${OPERATING_LIFECYCLE}`,
        label: 'Project / Construction / Accident',
        color: '#a855f7',
      },
      { key: `operating_${OPERATING_UNKNOWN}`, label: 'UNKNOWN / OFFLINE', color: '#92400e' },
    ],
  },
  {
    key: 'device',
    title: 'Device faults',
    rows: [
      { key: `device_${DEVICE_LANTERN}`, label: 'Lantern fault', color: '#ef4444' },
      { key: `device_${DEVICE_NODE}`, label: 'Node fault', color: '#f97316' },
      { key: `device_${DEVICE_NODE_DEGRADED}`, label: 'Node degraded', color: '#f59e0b' },
    ],
  },
  {
    key: 'site',
    title: 'Site issues',
    rows: [
      {
        key: `site_${SITE_GROUP_POWER_LOSS}`,
        label: 'Group power loss / Blackout',
        color: '#7f1d1d',
      },
      { key: `site_${SITE_POWER_LOSS}`, label: 'Individual supply loss', color: '#be185d' },
      { key: `site_${SITE_LATE_POWER_ON}`, label: 'Late power ON', color: '#14b8a6' },
      { key: `site_${SITE_UNDER_VOLTAGE}`, label: 'Under-voltage', color: '#0ea5e9' },
      { key: `site_${SITE_OVER_VOLTAGE}`, label: 'Over-voltage', color: '#6366f1' },
    ],
  },
  {
    key: 'asset',
    title: 'Asset conditions',
    rows: [
      { key: 'asset_NEWLY_INSTALLED', label: 'Newly Installed', color: '#22c55e' },
      { key: `asset_${LIFECYCLE_PROJECT}`, label: 'Project / Construction', color: '#a855f7' },
      { key: `asset_${LIFECYCLE_ACCIDENT}`, label: 'Accident pole', color: '#f43f5e' },
      { key: `asset_${LIFECYCLE_DECOMMISSIONED}`, label: 'Decommissioned', color: '#94a3b8' },
    ],
  },
]);

/*
 * The group a lantern in a group power loss belongs to: its blackout group
 * (a power cut spanning streets), else its street. The Live map's row counts
 * groups, with the lanterns in its hint.
 */
const blackoutGroupKey = (point) =>
  point.blackout_cluster_id ||
  point.blackout_group_id ||
  (point.group_id ? `group:${point.group_id}` : null) ||
  (point.jalan ? `street:${point.jalan}` : null) ||
  `lantern:${point.lantern_id || point.identity_key || point.node_id}`;

function countBlackoutGroups(points, at) {
  const groups = new Set();
  for (const point of points) {
    if (!point || getReportedIssue(point)) continue;
    if (getSiteCondition(point, at) === SITE_GROUP_POWER_LOSS) groups.add(blackoutGroupKey(point));
  }
  return groups.size;
}

// One area's row for the charts: `{ name, total, 'operating.ON': n, ... }`.
export function liveAreaSectionRow(name, payload, at = Date.now()) {
  const { points = [], summary = {} } = normalizeLanternOverview(payload || {});
  const counts = countStateDimensions(points, { at });
  // As the panel: late power ON is judged per evening by the API; until the
  // evening shown is judged there is no count.
  const lateJudged = summary?.late_power_on ? summary.late_power_on.ready !== false : true;
  const row = { name, total: counts.total, latePowerOnJudged: lateJudged };
  for (const [state, value] of Object.entries(counts.operating)) row[`operating_${state}`] = value;
  for (const [fault, value] of Object.entries(counts.device)) row[`device_${fault}`] = value;
  for (const [issue, value] of Object.entries(counts.site)) row[`site_${issue}`] = value;
  if (!lateJudged) row[`site_${SITE_LATE_POWER_ON}`] = 0;
  for (const [lifecycle, value] of Object.entries(counts.lifecycle))
    row[`asset_${lifecycle}`] = value;
  row['asset_NEWLY_INSTALLED'] = counts.newlyInstalled;
  // Detected groups, plus each group power loss reported by hand (a group of
  // its own, as countStateDimensions counts it).
  row.blackout_groups = countBlackoutGroups(points, at) + counts.blackoutGroups;
  // ON / OFF still waiting for a heartbeat to confirm them.
  row.inferred_ON = counts.inferred.ON;
  row.inferred_OFF = counts.inferred.OFF;
  return row;
}

/*
 * The areas' rows added up: the scope's figures as the Live map's right
 * panel counts them (Statistics' Live Lantern State, user 23 Nov 2026: use
 * the current names and data). Late power ON counts once any area's evening
 * is judged; every area shares the evening.
 */
export function sumLiveAreaRows(rows = []) {
  const sum = { total: 0, latePowerOnJudged: false };
  for (const row of rows) {
    if (!row) continue;
    if (row.latePowerOnJudged) sum.latePowerOnJudged = true;
    for (const [key, value] of Object.entries(row)) {
      if (typeof value === 'number') sum[key] = (sum[key] || 0) + value;
    }
  }
  return sum;
}

/*
 * One stored night on the same keys, from the API's state_dimensions
 * (nightStateDimensions, the night's verdict on the live map's sections).
 * A row the night does not count (a night has no out-of-service operating
 * state, nor a newly-installed figure) stays null, so its line is left out;
 * a night without the sections is all null, a gap in every line.
 */
export function nightSectionValues(dimensions) {
  const values = {};
  for (const section of LIVE_SECTIONS) for (const item of section.rows) values[item.key] = null;
  if (!dimensions || typeof dimensions !== 'object') return values;
  const copy = (prefix, counts) => {
    for (const [key, value] of Object.entries(counts || {})) {
      if (`${prefix}_${key}` in values) values[`${prefix}_${key}`] = Number(value) || 0;
    }
  };
  copy('operating', dimensions.operating);
  copy('device', dimensions.device);
  copy('site', dimensions.site);
  copy('asset', dimensions.lifecycle);
  if (Number.isFinite(Number(dimensions.newly_installed)))
    values.asset_NEWLY_INSTALLED = Number(dimensions.newly_installed);
  return values;
}

export const sectionTotal = (row, section) =>
  section.rows.reduce((sum, item) => sum + (Number(row?.[item.key]) || 0), 0);
