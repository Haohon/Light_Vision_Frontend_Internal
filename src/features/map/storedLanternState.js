/*
 * The lantern's stored state: its operating state (ON / OFF / UNKNOWN /
 * LIFECYCLE), how and when it was set, and its health and fault record. The
 * API decides it (s5-api lanternStateService) under the user's rules -- the
 * command decides, an open fault overrides, nothing ON before its switch-on --
 * and puts these fields on every overview point (applyLanternStateOverlay).
 * Only the overview may set them.
 *
 * A live message must never. Each heartbeat pushed over the socket is spread
 * onto the browser's lantern rows, and on 22 Oct it carried the rule engine's
 * own operating_state -- 'ON' for a lamp flickering on while its street power
 * came up -- over the stored OFF: 24 Seputeh lanterns showed ON at 18:59, an
 * hour the API had held every lantern in the city OFF. The API no longer sends
 * it; this keeps any field of the stored state from arriving that way again.
 */
export const STORED_LANTERN_STATE_FIELDS = Object.freeze([
  'operating_state',
  'display_state',
  'lifecycle_operating_state',
  'lighting_unverified',
  'state_source',
  'state_confirmed',
  'state_since',
  'state_reason',
  'cycle_on_at',
  'cycle_off_at',
  'health_state',
  'health_validated_at',
  'fault_freshness',
  'fault_since',
  'fault_checked_at',
  'installed_at',
  'installed_source',
  'newly_installed',
  'field_report_hidden',
]);

// The record without any stored-state field; the same object when it has none.
export const withoutStoredLanternState = (record) => {
  if (!record || typeof record !== 'object') return record;
  if (!STORED_LANTERN_STATE_FIELDS.some((field) => field in record)) return record;
  const copy = { ...record };
  STORED_LANTERN_STATE_FIELDS.forEach((field) => {
    delete copy[field];
  });
  return copy;
};
