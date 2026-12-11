/*
 * The four state dimensions the live map's right panel is built on (user rule
 * 2026-10-13). Each lantern has exactly one value on each, and every count in
 * the panel and every filter it applies to the map comes from these functions,
 * so a row's number is always the set of lanterns it shows.
 *
 *   Operating state   ON / OFF / UNKNOWN -- is it lit
 *   Device health     Lantern fault / Node fault (or none) -- is the lantern
 *                     or its controller broken
 *   Site condition    Group power loss / Supply loss / Late power ON /
 *                     Over- or under-voltage (or none) -- is the supply wrong
 *   Asset conditions  Project / Construction / Accident pole /
 *                     Decommissioned (or in service) -- is it expected to
 *                     work at all
 *
 * Health and site condition are judged only on current evidence: a lantern
 * whose last reading is older than the 48 h retention has an UNKNOWN
 * operating state and no fault or site issue -- a rule state latched on a
 * reading that old is not a current fault (Seputeh held 216 "relay stuck
 * closed" latches on SELMOS readings frozen since 29 Sept). And a lantern in a
 * lifecycle exception raises neither: it is not expected to work.
 */
import { isControllerHoldingLampOff } from '../../utils/controllerFault.js';
import { getStreetlightRuleWarning } from '../../utils/streetlightRulePresentation.js';
import { getHeartbeatTimeMs } from '../../utils/lanternStatus.js';
import { isAheadOfClock } from '../../utils/deviceClock.js';
import { controlOf } from './controlProfile.js';
import {
  getLanternCountedState,
  getLanternOperatingState,
  getStoredOperatingState,
  MAP_LAST_STATUS_RETENTION_MS,
} from './lanternStateInfo.js';

export const OPERATING_ON = 'ON';
export const OPERATING_OFF = 'OFF';
export const OPERATING_UNKNOWN = 'UNKNOWN';
// Project / Construction / Accident: out of service under a field report
// (user rule 2026-10-14, drawn violet). An operating state of its own, so ON,
// OFF, it and UNKNOWN add up to every lantern.
export const OPERATING_LIFECYCLE = 'LIFECYCLE';

export const DEVICE_LANTERN = 'LANTERN';
export const DEVICE_NODE = 'NODE';
// Node degraded, a warning row under Node fault: since 29 Oct the voltage
// sensor reading 0 V while the zero-cross sees mains (R05, device fault layer
// 3). R21 / R22 (27 Oct, the node reporting a failed command while the lamp
// obeyed) are no longer raised, the control path not being checked.
export const DEVICE_NODE_DEGRADED = 'NODE_DEGRADED';
const NODE_DEGRADED_RULE_IDS = new Set(['R05', 'R21', 'R22']);
const ruleIdOf = (device = {}) =>
  String(device?.active_rule_id || device?.rule_id || '')
    .trim()
    .toUpperCase();
export const isNodeDegradedRule = (device = {}) => NODE_DEGRADED_RULE_IDS.has(ruleIdOf(device));

export const SITE_GROUP_POWER_LOSS = 'GROUP_POWER_LOSS';
export const SITE_POWER_LOSS = 'POWER_LOSS';
export const SITE_LATE_POWER_ON = 'LATE_POWER_ON';
export const SITE_OVER_VOLTAGE = 'OVER_VOLTAGE';
export const SITE_UNDER_VOLTAGE = 'UNDER_VOLTAGE';

export const LIFECYCLE_PROJECT = 'PROJECT';
export const LIFECYCLE_ACCIDENT = 'ACCIDENT';
export const LIFECYCLE_DECOMMISSIONED = 'DECOMMISSIONED';

/*
 * Issues an operator adds by hand from a lantern's Field report tab (user rule
 * 6 Nov 2026). Every fault the system detects on a node counts as a Lantern
 * fault, so Node fault is fed only by these; any Device faults or Site issues
 * row can be reported this way. The API stamps an open one on the lantern as
 * `field_issue_type` (lanternFieldReportService). It keeps the lantern in
 * service, wins its section over what was detected -- one row per section,
 * as before -- and counts whether or not the lantern still reports.
 */
export const FIELD_ISSUE_TYPES = Object.freeze({
  lantern_fault: Object.freeze({ section: 'device', row: 'LANTERN' }),
  node_fault: Object.freeze({ section: 'device', row: 'NODE' }),
  node_degraded: Object.freeze({ section: 'device', row: 'NODE_DEGRADED' }),
  group_power_loss: Object.freeze({ section: 'site', row: 'GROUP_POWER_LOSS' }),
  supply_loss: Object.freeze({ section: 'site', row: 'POWER_LOSS' }),
  late_power_on: Object.freeze({ section: 'site', row: 'LATE_POWER_ON' }),
  under_voltage: Object.freeze({ section: 'site', row: 'UNDER_VOLTAGE' }),
  over_voltage: Object.freeze({ section: 'site', row: 'OVER_VOLTAGE' }),
});
export const fieldIssueOfType = (type) =>
  Object.prototype.hasOwnProperty.call(FIELD_ISSUE_TYPES, String(type || ''))
    ? FIELD_ISSUE_TYPES[type]
    : null;
// The issue reported by hand on this lantern: { section, row }, or null.
export const getReportedIssue = (device = {}) =>
  device?.field_report_id ? null : fieldIssueOfType(device?.field_issue_type);

// A field report's type -> its lifecycle row. node_issue (a crew found the
// node broken) has always been listed with Project / Construction.
const LIFECYCLE_BY_REPORT_TYPE = Object.freeze({
  project: LIFECYCLE_PROJECT,
  accident: LIFECYCLE_ACCIDENT,
  node_issue: LIFECYCLE_PROJECT,
  decommissioned: LIFECYCLE_DECOMMISSIONED,
});

/*
 * Filter tokens, carried in the map's selectedMapStatuses like the ON/OFF
 * statuses before them. One per panel row.
 */
export const STATE_FILTER = Object.freeze({
  ON: 'ON',
  OFF: 'OFF',
  UNKNOWN: 'UNKNOWN',
  OUT_OF_SERVICE: 'LIFECYCLE',
  NEWLY_INSTALLED: 'NEW:INSTALLED',
  DEVICE_LANTERN: 'DEVICE:LANTERN',
  DEVICE_NODE: 'DEVICE:NODE',
  DEVICE_NODE_DEGRADED: 'DEVICE:NODE_DEGRADED',
  SITE_GROUP_POWER_LOSS: 'SITE:GROUP_POWER_LOSS',
  SITE_POWER_LOSS: 'SITE:POWER_LOSS',
  SITE_LATE_POWER_ON: 'SITE:LATE_POWER_ON',
  SITE_VOLTAGE: 'SITE:VOLTAGE',
  LIFECYCLE_PROJECT: 'LIFECYCLE:PROJECT',
  LIFECYCLE_ACCIDENT: 'LIFECYCLE:ACCIDENT',
  // A project / construction or accident pole whose lifecycle period ended.
  LIFECYCLE_REVIEW_DUE: 'LIFECYCLE:REVIEW_DUE',
  LIFECYCLE_DECOMMISSIONED: 'LIFECYCLE:DECOMMISSIONED',
  // Control Profile (controlProfile.js): the target the lantern should be at
  // now, and what set it.
  CONTROL_ON: 'CONTROL:ON',
  CONTROL_DIM: 'CONTROL:DIM',
  CONTROL_OFF: 'CONTROL:OFF',
  CONTROL_TIMETABLE: 'CONTROL:TIMETABLE',
  CONTROL_MANUAL: 'CONTROL:MANUAL',
});

// The panel row each token belongs to, for the "Showing ..." filter label.
export const STATE_FILTER_LABELS = Object.freeze({
  [STATE_FILTER.ON]: 'On',
  [STATE_FILTER.OFF]: 'Off',
  [STATE_FILTER.UNKNOWN]: 'Unknown / offline',
  [STATE_FILTER.OUT_OF_SERVICE]: 'Project / Construction / Accident',
  [STATE_FILTER.NEWLY_INSTALLED]: 'Newly installed',
  [STATE_FILTER.DEVICE_LANTERN]: 'Lantern fault',
  [STATE_FILTER.DEVICE_NODE]: 'Node fault',
  [STATE_FILTER.DEVICE_NODE_DEGRADED]: 'Node degraded',
  [STATE_FILTER.SITE_GROUP_POWER_LOSS]: 'Group power loss / Blackout',
  [STATE_FILTER.SITE_POWER_LOSS]: 'Individual supply loss',
  [STATE_FILTER.SITE_LATE_POWER_ON]: 'Late power ON',
  [STATE_FILTER.SITE_VOLTAGE]: 'Under-voltage / Over-voltage',
  [STATE_FILTER.LIFECYCLE_PROJECT]: 'Project / Construction',
  [STATE_FILTER.LIFECYCLE_ACCIDENT]: 'Accident pole',
  [STATE_FILTER.LIFECYCLE_REVIEW_DUE]: 'Pending review',
  [STATE_FILTER.LIFECYCLE_DECOMMISSIONED]: 'Decommissioned',
  [STATE_FILTER.CONTROL_ON]: 'Control target ON',
  [STATE_FILTER.CONTROL_DIM]: 'Control target DIM',
  [STATE_FILTER.CONTROL_OFF]: 'Control target OFF',
  [STATE_FILTER.CONTROL_TIMETABLE]: 'Timetable / Auto',
  [STATE_FILTER.CONTROL_MANUAL]: 'Manual override',
});

export const isDeviceFilter = (token) => String(token || '').startsWith('DEVICE:');
export const isSiteFilter = (token) => String(token || '').startsWith('SITE:');
export const isLifecycleFilter = (token) => String(token || '').startsWith('LIFECYCLE:');
export const isControlFilter = (token) => String(token || '').startsWith('CONTROL:');

/*
 * The lantern's Control Profile target and source now, or null for one out of
 * service (not expected to light) or with no profile known. Every other
 * lantern has one, a silent one too: its timetable still says what it should
 * be doing.
 */
export const getLanternControl = (device = {}, at = Date.now()) => {
  if (!device || getLanternLifecycle(device) || isHiddenFromMap(device)) return null;
  return controlOf(device, at);
};
// Device faults and site issues are drawn with their fault markers.
export const isMarkerFilter = (token) => isDeviceFilter(token) || isSiteFilter(token);

// The asset lifecycle exception this lantern is in, or null when it is in
// service. From its open field report.
export const getLanternLifecycle = (device = {}) => {
  if (!device?.field_report_id) return null;
  return (
    LIFECYCLE_BY_REPORT_TYPE[String(device.field_report_type || 'node_issue')] || LIFECYCLE_PROJECT
  );
};

/*
 * Whether the lantern has a reading the map can still stand on: one that has
 * a time, is not stamped far in the future (a broken clock; src/utils/
 * deviceClock.js) and is younger than
 * the 48 h retention. The API's `offline` count is the same set.
 */
export const hasUsableReading = (device = {}, at = Date.now()) => {
  const readingMs = getHeartbeatTimeMs(device);
  return (
    Number.isFinite(readingMs) &&
    !isAheadOfClock(readingMs, at) &&
    at - readingMs < MAP_LAST_STATUS_RETENTION_MS
  );
};

/*
 * The API's stored operating state when the point carries one, projected
 * through the daytime and pre-switch display rules. Otherwise, a field report
 * is LIFECYCLE and a point with no usable reading is UNKNOWN.
 */
export const getOperatingState = (device = {}, at = Date.now()) => {
  const stored = getStoredOperatingState(device);
  if (stored === OPERATING_UNKNOWN || stored === OPERATING_LIFECYCLE) return stored;
  if (stored) return getLanternOperatingState(device, at);
  if (getLanternLifecycle(device)) return OPERATING_LIFECYCLE;
  return hasUsableReading(device, at) ? getLanternOperatingState(device, at) : OPERATING_UNKNOWN;
};

// Installed within the highlight period, 90 days unless changed in Settings
// (the API's installationOf): from the asset register, else when its node was
// first heard. In service like any lantern.
export const isNewlyInstalled = (device = {}) => device?.newly_installed === true;

// Inferred from the lit cycle, not yet confirmed by a heartbeat.
export const isOperatingStateInferred = (device = {}) =>
  device?.state_source === 'schedule' && device?.state_confirmed === false;

// Kept here for the panel's callers; it lives with the rest of the rule in
// utils/controllerFault.js.
export { isControllerHoldingLampOff };

/*
 * The rule engine's device fault layers (user, 29 Oct), on the reading's own
 * numbers, the control path not checked:
 *
 * Lantern fault: told ON / DIM at 206-260 V, drawing 2 to under 21 W at any
 * current (2 W since 23 Nov, 5 W before; the current ignored since 12 Nov,
 * 0.04-0.2 A 5-12 Nov) but the lamp dark
 * (R08 / R09), and R14 damage to the pole and lantern assembly.
 *
 * Node fault: told ON / DIM at 206-260 V and under the lantern fault band --
 * the lamp failed to turn on (R17, a warning; disabled since 6 Nov, a normal
 * OFF now) -- or a day burner (R04), the zero-cross
 * or clock wrong (R07, R06). Past nights' R08 with the ON output clear count
 * here too (Historical only).
 *
 * Node degraded: the voltage sensor reads 0 V while the zero-cross sees mains
 * (R05).
 *
 * Power loss and supply faults are the site's, not the device's.
 */
export const getDeviceFault = (device = {}, at = Date.now()) => {
  if (!device || getLanternLifecycle(device)) return null;
  const reported = getReportedIssue(device);
  if (reported?.section === 'device') return reported.row;
  return getDetectedDeviceFault(device, at);
};

/*
 * What the system detected (user rule 6 Nov 2026, "all blame to lantern
 * fault"): every fault on the node -- controller, sensors, day burner -- is a
 * Lantern fault; only the voltage sensor reading 0 V keeps Node degraded.
 */
export const getDetectedDeviceFault = (device = {}, at = Date.now()) => {
  if (!device || getLanternLifecycle(device) || !hasUsableReading(device, at)) return null;
  const state = getLanternCountedState(device);
  switch (state) {
    case 'LANTERN_FAULT':
    case 'ASSET_FAULT':
    case 'DAY_BURNER':
      return DEVICE_LANTERN;
    case 'NODE_FAULT':
    case 'SENSOR_FAULT':
      return isNodeDegradedRule(device) ? DEVICE_NODE_DEGRADED : DEVICE_LANTERN;
    default:
      return null;
  }
};

/*
 * Late power ON (user rule 2026-10-14): the supply reached the lantern after
 * the switch-on time in its own timetable, so it could not light on time. The
 * API judges it from the node's first power-up of the evening
 * (latePowerOnService) and sends the minutes on the late lanterns only. It is
 * judged against the timetable, not other lanterns, so it is not a supply
 * loss: one late lantern on a punctual street is late too.
 */
export const getLatePowerOnMinutes = (device = {}) => {
  const value = device?.late_power_on_min;
  if (value === null || value === undefined || value === '') return null;
  const minutes = Number(value);
  return Number.isFinite(minutes) ? minutes : null;
};

// The street a late lantern is counted under: the API's own key.
export const latePowerOnStreetKey = (device = {}) =>
  String(device?.group_id || device?.jalan || 'Unassigned')
    .trim()
    .toUpperCase();

/*
 * The site condition, in priority order: a group power loss (a blackout, R13,
 * or a member of a live blackout group), a lantern's own supply loss (R12),
 * late power ON against its timetable, over-voltage (R11, and R15 unstable
 * supply) and under-voltage (the R10 warning).
 */
export const getSiteCondition = (device = {}, at = Date.now()) => {
  if (!device || getLanternLifecycle(device)) return null;
  const reported = getReportedIssue(device);
  if (reported?.section === 'site') return reported.row;
  return getDetectedSiteCondition(device, at);
};

export const getDetectedSiteCondition = (device = {}, at = Date.now()) => {
  if (!device || getLanternLifecycle(device) || !hasUsableReading(device, at)) return null;
  const state = getLanternCountedState(device);
  if (state === 'BLACKOUT') return SITE_GROUP_POWER_LOSS;
  if (state === 'CRITICAL')
    return device.blackout_cluster_id ? SITE_GROUP_POWER_LOSS : SITE_POWER_LOSS;
  if (getLatePowerOnMinutes(device) !== null) return SITE_LATE_POWER_ON;
  if (state === 'SUPPLY_FAULT') return SITE_OVER_VOLTAGE;
  if (getStreetlightRuleWarning(device)?.ruleId === 'R10') return SITE_UNDER_VOLTAGE;
  return null;
};

/*
 * Individual supply loss is every lantern that lost power -- a power cut or
 * E2 -- alone or inside a blackout group (user, 28 Oct). The site condition
 * stays one per lantern, so Site issues still counts each lantern once; only
 * this row also takes the group's lanterns.
 */
export const isSupplyLossSite = (site) =>
  site === SITE_POWER_LOSS || site === SITE_GROUP_POWER_LOSS;
export const supplyLossCount = (site = {}) =>
  Number(site?.[SITE_POWER_LOSS] || 0) + Number(site?.[SITE_GROUP_POWER_LOSS] || 0);

// Whether a lantern belongs to one panel row's filter token.
export const matchesStateFilter = (device, token, at = Date.now()) => {
  switch (token) {
    case STATE_FILTER.ON:
    case 'DIM':
      return getOperatingState(device, at) === OPERATING_ON;
    case STATE_FILTER.OFF:
      return getOperatingState(device, at) === OPERATING_OFF;
    case STATE_FILTER.UNKNOWN:
      return getOperatingState(device, at) === OPERATING_UNKNOWN;
    case STATE_FILTER.OUT_OF_SERVICE:
      return getOperatingState(device, at) === OPERATING_LIFECYCLE;
    case STATE_FILTER.NEWLY_INSTALLED:
      return isNewlyInstalled(device);
    case STATE_FILTER.DEVICE_LANTERN:
      return getDeviceFault(device, at) === DEVICE_LANTERN;
    case STATE_FILTER.DEVICE_NODE:
      return getDeviceFault(device, at) === DEVICE_NODE;
    case STATE_FILTER.DEVICE_NODE_DEGRADED:
      return getDeviceFault(device, at) === DEVICE_NODE_DEGRADED;
    case STATE_FILTER.SITE_GROUP_POWER_LOSS:
      return getSiteCondition(device, at) === SITE_GROUP_POWER_LOSS;
    case STATE_FILTER.SITE_POWER_LOSS:
      return isSupplyLossSite(getSiteCondition(device, at));
    case STATE_FILTER.SITE_LATE_POWER_ON:
      return getSiteCondition(device, at) === SITE_LATE_POWER_ON;
    case STATE_FILTER.SITE_VOLTAGE: {
      const condition = getSiteCondition(device, at);
      return condition === SITE_OVER_VOLTAGE || condition === SITE_UNDER_VOLTAGE;
    }
    case STATE_FILTER.LIFECYCLE_PROJECT:
      return getLanternLifecycle(device) === LIFECYCLE_PROJECT;
    case STATE_FILTER.LIFECYCLE_ACCIDENT:
      return getLanternLifecycle(device) === LIFECYCLE_ACCIDENT;
    case STATE_FILTER.LIFECYCLE_REVIEW_DUE:
      return isLifecycleReviewDue(device);
    case STATE_FILTER.LIFECYCLE_DECOMMISSIONED:
      return getLanternLifecycle(device) === LIFECYCLE_DECOMMISSIONED;
    case STATE_FILTER.CONTROL_ON:
    case STATE_FILTER.CONTROL_DIM:
    case STATE_FILTER.CONTROL_OFF:
      return getLanternControl(device, at)?.target === token.slice('CONTROL:'.length);
    case STATE_FILTER.CONTROL_TIMETABLE:
    case STATE_FILTER.CONTROL_MANUAL:
      return getLanternControl(device, at)?.source === token.slice('CONTROL:'.length);
    default:
      return false;
  }
};

export const isStateFilterToken = (token) =>
  Object.values(STATE_FILTER).includes(token) || token === 'DIM';

/*
 * Stacked filters (user, 17 Nov 2026): one Operating state row and one row
 * from Device faults, Site issues or Asset conditions stack, so OFF then
 * Lantern fault leaves only the lanterns that are both. Picking another row on
 * the same axis replaces it. Control Profile stays a filter on its own.
 */
const OPERATING_FILTER_TOKENS = new Set([
  STATE_FILTER.ON,
  STATE_FILTER.OFF,
  STATE_FILTER.UNKNOWN,
  STATE_FILTER.OUT_OF_SERVICE,
  'DIM',
]);
export const FILTER_AXIS = Object.freeze({
  OPERATING: 'operating',
  ISSUE: 'issue',
  CONTROL: 'control',
});
export const filterAxisOf = (token) => {
  if (isControlFilter(token)) return FILTER_AXIS.CONTROL;
  if (OPERATING_FILTER_TOKENS.has(token)) return FILTER_AXIS.OPERATING;
  return FILTER_AXIS.ISSUE;
};
const AXIS_ORDER = [FILTER_AXIS.OPERATING, FILTER_AXIS.ISSUE, FILTER_AXIS.CONTROL];

// The selection after pressing `token`: a picked row is taken off; any other
// replaces the row on its own axis and keeps the other axis. Control Profile
// clears the rest, and a row from the other sections clears Control Profile.
export function toggleStackedFilter(tokens = [], token) {
  if (tokens.includes(token)) return tokens.filter((picked) => picked !== token);
  const axis = filterAxisOf(token);
  if (axis === FILTER_AXIS.CONTROL) return [token];
  return [
    ...tokens.filter((picked) => {
      const pickedAxis = filterAxisOf(picked);
      return pickedAxis !== axis && pickedAxis !== FILTER_AXIS.CONTROL;
    }),
    token,
  ].sort((a, b) => AXIS_ORDER.indexOf(filterAxisOf(a)) - AXIS_ORDER.indexOf(filterAxisOf(b)));
}

// Whether the selection holds rows from more than one axis.
export const isStackedFilter = (tokens = []) => new Set(tokens.map(filterAxisOf)).size > 1;

// The issue-axis rows of a selection: what a per-row count can be summed for.
export const issueAxisTokens = (tokens = []) =>
  tokens.filter((token) => filterAxisOf(token) === FILTER_AXIS.ISSUE);

// A lantern matches a selection when it matches a row on every axis picked.
export function matchesEveryFilterAxis(tokens = [], matchesToken) {
  const matchedByAxis = new globalThis.Map();
  for (const token of tokens) {
    const axis = filterAxisOf(token);
    if (matchedByAxis.get(axis) === true) continue;
    matchedByAxis.set(axis, Boolean(matchesToken(token)));
  }
  for (const matched of matchedByAxis.values()) if (!matched) return false;
  return true;
}

/*
 * Every count the panel's four sections show, from one pass over the lanterns
 * the panel is about. `blackoutGroups` are the live groups in that scope: the
 * Group power loss row counts groups (user rule 2026-10-08), its lanterns go
 * in the hint.
 */
// A field report's lifecycle row, for counting reports the browser holds no
// point for (the city view carries only fault points).
// Its project / construction / accident period has ended: still out of
// service exactly as it was, waiting for an operator to extend the period or
// decommission the lantern (the API's field_report_review_due).
export const isLifecycleReviewDue = (device = {}) =>
  Boolean(device?.field_report_id) && device?.field_report_review_due === true;

// A decommissioned lantern an operator took off the live map (the API's
// field_report_hidden): not drawn and in no count but Decommissioned.
export const isHiddenFromMap = (device = {}) =>
  Boolean(device?.field_report_id) && device?.field_report_hidden === true;

export const lifecycleOfReport = (report = {}) =>
  fieldIssueOfType(report.problem_type)
    ? null
    : getLanternLifecycle({
        field_report_id: report.id ?? true,
        field_report_type: report.problem_type,
      });

export function countStateDimensions(devices = [], { blackoutGroups = [], at = Date.now() } = {}) {
  const counts = {
    total: 0,
    operating: {
      [OPERATING_ON]: 0,
      [OPERATING_OFF]: 0,
      [OPERATING_LIFECYCLE]: 0,
      [OPERATING_UNKNOWN]: 0,
    },
    // Of ON and OFF, how many are inferred from the lit cycle and still wait
    // for a heartbeat to confirm them.
    inferred: { [OPERATING_ON]: 0, [OPERATING_OFF]: 0 },
    // Each device fault row by the fault's freshness (lanternStateService):
    // NEW this night, RECONFIRMED by a reading that tested it, CARRIED_OVER
    // without one yet, UNVERIFIED for 48 h.
    deviceFreshness: {
      [DEVICE_LANTERN]: { NEW: 0, RECONFIRMED: 0, CARRIED_OVER: 0, UNVERIFIED: 0 },
      [DEVICE_NODE]: { NEW: 0, RECONFIRMED: 0, CARRIED_OVER: 0, UNVERIFIED: 0 },
      [DEVICE_NODE_DEGRADED]: { NEW: 0, RECONFIRMED: 0, CARRIED_OVER: 0, UNVERIFIED: 0 },
    },
    device: { [DEVICE_LANTERN]: 0, [DEVICE_NODE]: 0, [DEVICE_NODE_DEGRADED]: 0 },
    site: {
      [SITE_GROUP_POWER_LOSS]: 0,
      [SITE_POWER_LOSS]: 0,
      [SITE_LATE_POWER_ON]: 0,
      [SITE_OVER_VOLTAGE]: 0,
      [SITE_UNDER_VOLTAGE]: 0,
    },
    lifecycle: {
      [LIFECYCLE_PROJECT]: 0,
      [LIFECYCLE_ACCIDENT]: 0,
      [LIFECYCLE_DECOMMISSIONED]: 0,
    },
    newlyInstalled: 0,
    lifecycleReviewDue: 0,
    hiddenFromMap: 0,
    // Of the device and site rows, how many were reported by hand (by row).
    reported: {},
    blackoutGroups: Array.isArray(blackoutGroups) ? blackoutGroups.length : 0,
    // Late power ON is counted by street, like blackouts by group.
    latePowerOnStreets: 0,
    // The Control Profile section: target and source now.
    control: { ON: 0, DIM: 0, OFF: 0, TIMETABLE: 0, MANUAL: 0 },
  };
  const lateStreets = new Set();
  for (const device of Array.isArray(devices) ? devices : []) {
    if (!device) continue;
    // Hidden from the map: listed under Decommissioned only.
    if (isHiddenFromMap(device)) {
      counts.hiddenFromMap += 1;
      counts.lifecycle[LIFECYCLE_DECOMMISSIONED] += 1;
      continue;
    }
    counts.total += 1;
    const operating = getOperatingState(device, at);
    counts.operating[operating] = (counts.operating[operating] || 0) + 1;
    if (isOperatingStateInferred(device) && counts.inferred[operating] !== undefined)
      counts.inferred[operating] += 1;
    const fault = getDeviceFault(device, at);
    if (fault) {
      counts.device[fault] += 1;
      const freshness = String(device.fault_freshness || '').toUpperCase();
      if (counts.deviceFreshness[fault][freshness] !== undefined)
        counts.deviceFreshness[fault][freshness] += 1;
    }
    const site = getSiteCondition(device, at);
    if (site) counts.site[site] += 1;
    const reported = getReportedIssue(device);
    if (reported) {
      counts.reported[reported.row] = (counts.reported[reported.row] || 0) + 1;
      // A group power loss reported by hand is a group of its own.
      if (reported.row === SITE_GROUP_POWER_LOSS) counts.blackoutGroups += 1;
    }
    if (site === SITE_LATE_POWER_ON) lateStreets.add(latePowerOnStreetKey(device));
    const lifecycle = getLanternLifecycle(device);
    if (lifecycle) counts.lifecycle[lifecycle] += 1;
    if (isLifecycleReviewDue(device)) counts.lifecycleReviewDue += 1;
    if (isNewlyInstalled(device)) counts.newlyInstalled += 1;
    const control = getLanternControl(device, at);
    if (control) {
      counts.control[control.target] += 1;
      counts.control[control.source] += 1;
    }
  }
  counts.latePowerOnStreets = lateStreets.size;
  return counts;
}

/*
 * Whether an issue reported by hand counts as a fault on the left panel's
 * On / Off / Fault line, as the same issue detected would: every Device
 * faults and Site issues row but the two warnings (late power ON and
 * under-voltage).
 */
export const hasReportedFault = (device = {}) => {
  const reported = getReportedIssue(device);
  return (
    Boolean(reported) && reported.row !== SITE_LATE_POWER_ON && reported.row !== SITE_UNDER_VOLTAGE
  );
};
