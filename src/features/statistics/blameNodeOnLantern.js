/*
 * User rule 6 Nov 2026 ("all blame to lantern fault"): every fault the system
 * detects on a node counts as a Lantern fault. The API's night summaries and
 * trends still carry what the night job stored -- node_fault and sensor_fault
 * beside lantern_faults -- so they are folded here, once, as they arrive:
 * the node's detected faults join the lantern's and its own count is 0.
 *
 * Node fault is now only what an operator reports by hand from a lantern's
 * Field report tab; the API counts those in `state_dimensions.device.NODE`
 * (nightStateDimensions), which this leaves alone (upper-case keys).
 *
 * A day burner keeps its own line: it is a lamp lit by day, not a dark one.
 * Node degraded (R05) is stored as a warning, not a sensor fault, so it keeps
 * its line too.
 */
const LANTERN_KEYS = ['lantern_faults', 'lantern_fault', 'lantern_faulty'];
const FOLDED_KEYS = ['node_fault', 'node_faults', 'sensor_fault', 'sensor_faults'];
const DETECTED_ON_NODE_STATES = new Set(['node_fault', 'sensor_fault']);

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const asNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

function foldCounts(object) {
  const lanternKey = LANTERN_KEYS.find((key) => key in object);
  if (!lanternKey) return object;
  const folded = FOLDED_KEYS.filter((key) => key in object);
  if (!folded.length) return object;
  const extra = folded.reduce((sum, key) => sum + asNumber(object[key]), 0);
  const next = { ...object, [lanternKey]: asNumber(object[lanternKey]) + extra };
  folded.forEach((key) => {
    next[key] = 0;
  });
  return next;
}

// One lantern's stored night: a fault detected on its node reads as the
// lantern's, unless an operator reported a node fault on it (device_fault
// NODE, stamped by the API).
function foldLanternRow(object) {
  const state = String(object.worst_state || '').toLowerCase();
  if (!DETECTED_ON_NODE_STATES.has(state) || object.device_fault === 'NODE') return object;
  return { ...object, worst_state: 'lantern_fault' };
}

export function foldNodeIntoLantern(payload, depth = 0) {
  if (depth > 8) return payload;
  if (Array.isArray(payload)) return payload.map((item) => foldNodeIntoLantern(item, depth + 1));
  if (!isPlainObject(payload)) return payload;
  let next = payload;
  for (const [key, value] of Object.entries(payload)) {
    if (value !== null && typeof value === 'object') {
      const folded = foldNodeIntoLantern(value, depth + 1);
      if (folded !== value) {
        if (next === payload) next = { ...payload };
        next[key] = folded;
      }
    }
  }
  return foldLanternRow(foldCounts(next));
}
