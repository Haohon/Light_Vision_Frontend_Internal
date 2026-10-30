import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';

import { getLanternDisplayState, getLanternIssueState } from '../src/utils/lanternStatus.js';
import { getStreetlightRuleWarning } from '../src/utils/streetlightRulePresentation.js';
import { isHiddenDiagnosticAlert, setMapDiagnosticsVisible } from '../src/utils/mapAudience.js';

afterEach(() => setMapDiagnosticsVisible(true));

const fresh = (extra) => ({
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: 'ACTIVE',
  last_seen: new Date(Date.now() - 60_000).toISOString(),
  heartbeat_age_seconds: 60,
  controller_status: 'online',
  availability_status: 'ONLINE',
  ...extra,
});

// R17 "controller won't switch lamp on": commanded ON, dark.
const r18 = () =>
  fresh({
    active_rule_id: 'R17',
    rule_id: 'R17',
    lamp_state: 'off',
    pwr: 0.5,
    status: 'node_fault',
    current_state: 'node_fault',
    health_status: 'NODE_FAULT',
  });
// R05 AC voltage sensor fault on a lit lantern.
const r05 = () =>
  fresh({
    active_rule_id: 'R05',
    rule_id: 'R05',
    lamp_state: 'on',
    pwr: 172,
    status: 'sensor_fault',
    current_state: 'sensor_fault',
    health_status: 'SENSOR_FAULT',
  });

test('everyone but DBKL still sees controller and sensor faults', () => {
  assert.equal(getLanternDisplayState(r18()).state, 'NODE_FAULT');
  assert.equal(getLanternDisplayState(r05()).state, 'SENSOR_FAULT');
});

test('DBKL sees a diagnostic lantern by its own reading', () => {
  setMapDiagnosticsVisible(false);
  assert.equal(getLanternDisplayState(r18()).state, 'OFF');
  assert.equal(getLanternIssueState(r18()), 'OFF');
  // Lit, so ON at night and OFF in the 9AM-6PM window -- never a fault.
  assert.ok(['ON', 'OFF'].includes(getLanternDisplayState(r05()).state));
  assert.ok(['ON', 'OFF'].includes(getLanternIssueState(r05())));
});

test('DBKL gets no warnings, everyone else does', () => {
  const warned = { warning_rule_id: 'R10' };
  assert.equal(getStreetlightRuleWarning(warned)?.ruleId, 'R10');
  setMapDiagnosticsVisible(false);
  assert.equal(getStreetlightRuleWarning(warned), null);
});

test('DBKL is not notified about diagnostics or warnings', () => {
  const nodeAlert = { type: 'node_fault', code: 'R17' };
  const lowVoltage = { type: 'supply_fault', code: 'R10' };
  const powerLoss = { type: 'power_loss', code: 'R12' };
  assert.equal(isHiddenDiagnosticAlert(nodeAlert), false);
  setMapDiagnosticsVisible(false);
  assert.equal(isHiddenDiagnosticAlert(nodeAlert), true);
  assert.equal(isHiddenDiagnosticAlert(lowVoltage), true);
  assert.equal(isHiddenDiagnosticAlert(powerLoss), false);
});

test('DBKL incident pages keep only site issues and lantern faults', async () => {
  const { isIncidentHiddenForAudience } = await import('../src/utils/mapAudience.js');
  const alerts = {
    lampOut: { event_code: 'R08', type: 'lantern_fault' },
    powerLoss: { event_code: 'R12', type: 'power_loss' },
    highVoltage: { event_code: 'R11', type: 'supply_fault' },
    dayBurner: { event_code: 'R04', type: 'lantern_fault' },
    lowVoltage: { event_code: 'R10', type: 'supply_fault' },
    controller: { event_code: 'R17', type: 'node_fault' },
    sensor: { event_code: 'R05', type: 'sensor_fault' },
  };
  assert.equal(
    Object.values(alerts).some((alert) => isIncidentHiddenForAudience(alert)),
    false,
    'others see everything',
  );
  setMapDiagnosticsVisible(false);
  const shown = Object.entries(alerts)
    .filter(([, alert]) => !isIncidentHiddenForAudience(alert))
    .map(([name]) => name);
  assert.deepEqual(shown, ['lampOut', 'powerLoss', 'highVoltage']);
});
