/*
 * Who the live map is being shown to.
 *
 * Accounts without the `map.diagnostics` permission -- the DBKL role -- see
 * the map without controller/sensor diagnostics and without warnings: a
 * lantern whose only problem is one of those is shown by its own reading, ON
 * or OFF, like any healthy lantern. The API applies the same rule to
 * everything it serves that account (hideDiagnosticsOnPoint in s5-api's
 * analyticsController.js); this is the browser's side of it, for the state it
 * derives itself and for the alerts in the notification bell.
 *
 * Set once per signed-in account by App.jsx, before the map renders.
 */
export const MAP_DIAGNOSTIC_STATES = Object.freeze(new Set(['NODE_FAULT', 'SENSOR_FAULT']));
// R05 AC voltage sensor, R06 GPS time, R07 ZCD sensor, R16 current sensor,
// R17 controller not switching on, R19 voltage + ZCD sensors, R20 controller
// + current sensor (workbook numbers); R10 under-voltage is the warning.
export const MAP_DIAGNOSTIC_RULE_IDS = Object.freeze(
  new Set(['R05', 'R06', 'R07', 'R16', 'R17', 'R19', 'R20']),
);
export const MAP_WARNING_RULE_IDS = Object.freeze(new Set(['R10']));

let diagnosticsVisible = true;
let audienceVersion = 0;

export const areMapDiagnosticsVisible = () => diagnosticsVisible;

// Bumped on every change, so caches of derived lantern state can tell that an
// entry was computed for the other audience.
export const getMapAudienceVersion = () => audienceVersion;

export function setMapDiagnosticsVisible(visible) {
  const next = visible !== false;
  if (next === diagnosticsVisible) return;
  diagnosticsVisible = next;
  audienceVersion += 1;
}

// Whether a state not yet confirmed by a heartbeat (inferred from the lit
// cycle, or a fault carried over) is marked as such: the white ring on the
// map and the "not yet confirmed" counts. Not for the DBKL role (user,
// 26 Oct), which sees the state itself.
let inferredStatusVisible = true;
export const isInferredStatusVisible = () => inferredStatusVisible;
export function setInferredStatusVisible(visible) {
  const next = visible !== false;
  if (next === inferredStatusVisible) return;
  inferredStatusVisible = next;
  audienceVersion += 1;
}

// Whether the status panel's rows show their explanation line under the label
// ("Switched on", "18 new · 394 re-confirmed"). Not for the DBKL role (user,
// 3 Nov), which sees the label and the count only.
let panelHintsVisible = true;
export const arePanelHintsVisible = () => panelHintsVisible;
export function setPanelHintsVisible(visible) {
  panelHintsVisible = visible !== false;
}

// A notification about a diagnostic or a warning, which this audience does
// not see.
export function isHiddenDiagnosticAlert(item = {}) {
  if (diagnosticsVisible) return false;
  const code = String(item.code || item.event_code || item.raw?.event_code || '')
    .trim()
    .toUpperCase();
  if (MAP_DIAGNOSTIC_RULE_IDS.has(code) || MAP_WARNING_RULE_IDS.has(code)) return true;
  const type = String(item.type || item.event || item.raw?.type || '')
    .trim()
    .toLowerCase();
  return type === 'node_fault' || type === 'sensor_fault';
}

/*
 * The incident screens go one step further for this audience: they record
 * only site issues and lantern faults -- no day burner (R04) either, which the
 * live map still shows. Same rule as AUDIENCE_INCIDENT_RULE_IDS in s5-api's
 * incidentNightMapController.js.
 */
export const INCIDENT_HIDDEN_RULE_IDS = Object.freeze(
  new Set(['R04', 'R05', 'R06', 'R07', 'R10', 'R16', 'R17', 'R19', 'R20']),
);
export const AUDIENCE_INCIDENT_NIGHT_TYPES = Object.freeze(['lantern_fault', 'supply_fault']);

export function isIncidentHiddenForAudience(item = {}) {
  if (diagnosticsVisible) return false;
  const code = String(item.event_code || item.rule_id || item.code || '')
    .trim()
    .toUpperCase();
  if (INCIDENT_HIDDEN_RULE_IDS.has(code)) return true;
  const type = String(item.type || item.event || '')
    .trim()
    .toLowerCase();
  return ['node_fault', 'sensor_fault', 'day_burner', 'day_burning'].includes(type);
}
