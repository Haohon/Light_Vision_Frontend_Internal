/*
 * Live Incidents: one row per lantern that the panel's Device faults or Site
 * issues rows count (stateDimensions.js), so the section's count is exactly
 * the lanterns those rows hold. Under-voltage is the one site condition left
 * out: it is a warning on a lantern that is still lit, not an incident.
 *
 * It used to list the Fault row's lanterns -- site issues, lantern faults and
 * day burners -- and before that streets built from the API's zone counters,
 * a different source from the row beside it (16 rows against a Fault of 15).
 */
import {
  CONTROLLER_HELD_OFF_PROBLEM_NAME,
  getControllerFaultRuleId,
} from '../../utils/controllerFault.js';
import { PROBLEM_NAMES } from '../../utils/problemNames.js';
import {
  STREETLIGHT_RULES,
  normalizeStreetlightRuleId,
} from '../../utils/streetlightRulePresentation.js';
import { getLanternCountedState } from './lanternStateInfo.js';
import {
  DEVICE_LANTERN,
  DEVICE_NODE,
  getDeviceFault,
  getSiteCondition,
  SITE_GROUP_POWER_LOSS,
  SITE_OVER_VOLTAGE,
  SITE_POWER_LOSS,
} from './stateDimensions.js';

// Site issues first, then device faults; each bucket is one panel row.
export const INCIDENT_BUCKETS = Object.freeze([
  SITE_GROUP_POWER_LOSS,
  SITE_POWER_LOSS,
  SITE_OVER_VOLTAGE,
  DEVICE_LANTERN,
  DEVICE_NODE,
]);

export const INCIDENT_BUCKET_LABELS = Object.freeze({
  [SITE_GROUP_POWER_LOSS]: 'Group power loss',
  [SITE_POWER_LOSS]: 'Supply loss',
  [SITE_OVER_VOLTAGE]: 'Over-voltage',
  [DEVICE_LANTERN]: 'Lantern fault',
  [DEVICE_NODE]: 'Node fault',
});

// The words getIncidentTone colours by.
export const INCIDENT_BUCKET_TONES = Object.freeze({
  [SITE_GROUP_POWER_LOSS]: 'blackout',
  [SITE_POWER_LOSS]: 'power_loss',
  [SITE_OVER_VOLTAGE]: 'supply_fault',
  [DEVICE_LANTERN]: 'lantern_fault',
  [DEVICE_NODE]: 'node_fault',
});

// For a lantern counted under a state no current rule explains (a power-cut
// message, a blackout group member, a stale lantern's retained fault).
const STATE_PROBLEM_NAMES = Object.freeze({
  CRITICAL: PROBLEM_NAMES.R12,
  BLACKOUT: PROBLEM_NAMES.R13,
  ASSET_FAULT: PROBLEM_NAMES.R14,
  SUPPLY_FAULT: 'Supply problem',
  LANTERN_FAULT: PROBLEM_NAMES.R08,
  DAY_BURNER: PROBLEM_NAMES.R04,
});

// The problem in plain words. The rule names it only when it is the rule the
// lantern is counted for: a stale lantern keeps its last rule id, so the id
// alone is not proof of the current fault.
export function problemNameFor(record = {}, state) {
  const ruleId = normalizeStreetlightRuleId(record?.active_rule_id || record?.rule_id);
  // A past night's R08 whose controller held the lamp off is counted as
  // NODE_FAULT and named as the R17 it is (utils/controllerFault.js).
  if (['NODE_FAULT', 'LANTERN_FAULT'].includes(state) && getControllerFaultRuleId(record, ruleId))
    return CONTROLLER_HELD_OFF_PROBLEM_NAME;
  const ruleState = STREETLIGHT_RULES[ruleId]?.state;
  // A node rule is counted as the lantern fault it is blamed on (6 Nov) and
  // keeps its own words.
  const shownAs =
    state === 'LANTERN_FAULT' && ['NODE_FAULT', 'SENSOR_FAULT'].includes(ruleState)
      ? state
      : ruleState;
  if (ruleId && shownAs === state && PROBLEM_NAMES[ruleId]) {
    return PROBLEM_NAMES[ruleId];
  }
  return STATE_PROBLEM_NAMES[state] || 'Fault';
}

// The row a lantern is listed under: its site issue, else its device fault.
export function incidentBucketOf(device) {
  const site = getSiteCondition(device);
  if (INCIDENT_BUCKETS.includes(site)) return site;
  return getDeviceFault(device);
}

/*
 * `describe` gives { key, id, group, parlimen } for display, ordering and
 * de-duplication. Ordered by bucket, then area, street and lantern.
 */
export function faultIncidentLanterns(
  devices = [],
  { bucketOf = incidentBucketOf, stateOf = getLanternCountedState, describe } = {},
) {
  const order = new Map(INCIDENT_BUCKETS.map((bucket, index) => [bucket, index]));
  const seen = new Set();
  const rows = [];
  for (const device of Array.isArray(devices) ? devices : []) {
    const bucket = bucketOf(device);
    if (!order.has(bucket)) continue;
    const { key, id, group, parlimen } = describe(device);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const state = stateOf(device);
    rows.push({
      key: key || `${id}:${rows.length}`,
      device,
      state,
      bucket,
      bucketLabel: INCIDENT_BUCKET_LABELS[bucket],
      tone: INCIDENT_BUCKET_TONES[bucket],
      problem: problemNameFor(device, state),
      id: id || 'Unknown lantern',
      group: group || 'Unassigned group',
      parlimen: parlimen || 'Unknown',
    });
  }
  return rows.sort(
    (a, b) =>
      order.get(a.bucket) - order.get(b.bucket) ||
      a.parlimen.localeCompare(b.parlimen) ||
      a.group.localeCompare(b.group) ||
      String(a.id).localeCompare(String(b.id)),
  );
}
