import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import {
  getLanternCountedState,
  getLanternStateInfo,
  getMapDisplayStateInfo,
  isFaultIssueState,
} from '../src/features/map/lanternStateInfo.js';

// 2026-10-01 09:19 MYT: SEPUTEH's card read 63 faults while its group rows
// summed to 1. The rows counted each lantern's daytime operating state, which
// is OFF for every stale lantern, faulted or not.
const AT = Date.parse('2026-10-01T01:19:00.000Z');
const NIGHT = Date.parse('2026-09-30T23:30:00.000Z');

afterEach(() => mock.timers.reset());
const at = (ms) => mock.timers.enable({ apis: ['Date'], now: ms });

// Map-profile points as the scoped SEPUTEH snapshot served them.
const powerLoss8E9C = () => ({
  lantern_id: '8E9C',
  eui64: '8E9C',
  node_id: '8E9C',
  node_class: 'node-ftd',
  group_id: 'SP_SJRB',
  status: 'power_loss',
  current_state: 'power_loss',
  lamp_state: 'off',
  controller_status: 'stale',
  health_status: 'SUPPLY_FAULT',
  fault_code: 'POWER_LOSS',
  fault_domain: 'supply',
  severity: 'critical',
  rule_id: 'R12',
  active_rule_id: 'R12',
  lifecycle_status: 'ACTIVE',
  rule_category: 'POWER_FAULT',
  effective_command: 'ON',
  classification_authority: 'streetlight_rule_engine_v2',
  brightness: 0,
  last_seen: '2026-09-30T22:00:00.008Z',
  pwr: 0,
  vrms: 0,
  irms: 0.017,
  lantern_fault_status: 'NORMAL',
  availability_status: 'STALE',
  power_loss_status: 'ACTIVE',
  blackout_status: 'NORMAL',
  blackout_group_id: 'SP_SJRB',
  field_report_id: null,
});
const sensorFault8E90 = () => ({
  lantern_id: '8E90',
  eui64: '8E90',
  node_id: '8E90',
  node_class: 'node-ftd',
  group_id: 'SP_SJRANUM',
  status: 'sensor_fault',
  current_state: 'sensor_fault',
  lamp_state: 'off',
  controller_status: 'stale',
  health_status: 'SENSOR_FAULT',
  fault_code: 'AC_VOLTAGE_SENSOR_FAULT',
  fault_domain: 'sensor',
  severity: 'critical',
  rule_id: 'R05',
  active_rule_id: 'R05',
  lifecycle_status: 'ACTIVE',
  rule_category: 'NODE_FAULT',
  effective_command: 'OFF',
  classification_authority: 'streetlight_rule_engine_v2',
  brightness: 0,
  last_seen: '2026-09-30T23:15:42.022Z',
  pwr: 0,
  vrms: 0,
  irms: 0.004,
  lantern_fault_status: 'NORMAL',
  availability_status: 'STALE',
  power_loss_status: 'NORMAL',
  blackout_status: 'NORMAL',
  blackout_group_id: 'SP_SJRANUM',
  field_report_id: null,
});
const plainOff = () => ({
  ...sensorFault8E90(),
  node_id: 'F606',
  lantern_id: 'F606',
  eui64: 'F606',
  status: 'off',
  current_state: 'off',
  health_status: 'NORMAL',
  fault_code: null,
  fault_domain: null,
  severity: 'normal',
  rule_id: 'R01',
  active_rule_id: null,
  lifecycle_status: 'NORMAL',
  rule_category: 'NORMAL',
});

test('a stale daytime fault is OFF as an operating state but counted as its fault', () => {
  at(AT);
  for (const [make, fault] of [
    [powerLoss8E9C, 'CRITICAL'],
    [sensorFault8E90, 'SENSOR_FAULT'],
  ]) {
    const point = make();
    assert.equal(getLanternStateInfo(point).state, 'OFF');
    assert.equal(getLanternCountedState(point), fault);
    assert.ok(isFaultIssueState(getLanternCountedState(point)));
  }
});

test('the panels list a stale daytime fault under its fault, not OFF', () => {
  at(AT);
  const info = getMapDisplayStateInfo(powerLoss8E9C());
  assert.equal(info.state, 'CRITICAL');
  assert.equal(info.isStale, true);
});

test('a stale ordinary OFF is still counted as OFF', () => {
  at(AT);
  assert.equal(getLanternCountedState(plainOff()), 'OFF');
  assert.equal(getMapDisplayStateInfo(plainOff()).state, 'OFF');
});

test('a group sums to the same faults the area card shows', () => {
  at(AT);
  const group = [powerLoss8E9C(), sensorFault8E90(), plainOff(), plainOff()];
  const apiIssues = group.filter((p) => !['on', 'dim', 'off', 'offline'].includes(p.status)).length;
  const rowIssues = group.filter((p) => isFaultIssueState(getLanternCountedState(p))).length;
  assert.equal(rowIssues, apiIssues);
});

test('at night the counted state is the state itself', () => {
  at(NIGHT);
  const point = powerLoss8E9C();
  assert.equal(getLanternCountedState(point), getLanternStateInfo(point).state);
  assert.equal(getLanternCountedState(point), 'CRITICAL');
});
