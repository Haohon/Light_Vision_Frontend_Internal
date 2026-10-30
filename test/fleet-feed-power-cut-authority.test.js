import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { getDeviceFault, getSiteCondition } from '../src/features/map/stateDimensions.js';

/*
 * The fleet heartbeat feed (/devices/latest-heartbeats) marks every E2 as a
 * power cut -- power_loss_status ACTIVE, mains UNAVAILABLE -- the 07:00
 * scheduled supply-off included. The map merges that row over the rule
 * engine's record, and a lantern holding R10 moved from Under-voltage to
 * Individual supply loss when it was clicked (7C5A, 30 Oct). Once the engine
 * has judged a lantern, its verdict stands; its own power loss is R12.
 */

afterEach(() => mock.timers.reset());
// 16:00 MYT, 30 Oct: the readings are the 07:04 switch-off, 9 hours old.
const NOW = Date.parse('2026-10-30T08:00:00.000Z');
const at = () => mock.timers.enable({ apis: ['Date'], now: NOW });

const engineRecord = (ruleId, extra = {}) => ({
  lantern_id: '7C5A',
  eui64: '7C5A',
  node_id: '7C5A',
  node_class: 'node-ftd',
  group_id: 'SP_JSRIA',
  status: 'off',
  controller_status: 'stale',
  availability_status: 'STALE',
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: 'ACTIVE',
  rule_id: ruleId,
  active_rule_id: ruleId,
  power_loss_status: 'NORMAL',
  blackout_status: 'RESOLVED',
  blackout_cluster_id: null,
  last_seen: '2026-10-29T23:04:27.911Z',
  pwr: 0,
  vrms: 0,
  irms: 0.016,
  ...extra,
});

// The feed's row for the same reading, as the map merges it.
const withFeedRow = (record) => ({
  ...record,
  ack_code: 'E2',
  ts_ms: Date.parse('2026-10-29T23:04:27.911Z'),
  mains_status: 'UNAVAILABLE',
  power_loss_status: 'ACTIVE',
  power_loss_reason: 'explicit_ac_loss_with_low_voltage',
  availability_status: 'ONLINE',
  controller_status: 'online',
  status: record.status,
});

test("the feed's E2 does not move an engine-judged lantern to supply loss", () => {
  at();
  const underVoltage = engineRecord('R10', { warning_rule_id: 'R10' });
  assert.equal(getSiteCondition(underVoltage, NOW), 'UNDER_VOLTAGE');
  assert.equal(getSiteCondition(withFeedRow(underVoltage), NOW), 'UNDER_VOLTAGE');

  const overVoltage = engineRecord('R11', { status: 'supply_fault' });
  assert.equal(getSiteCondition(withFeedRow(overVoltage), NOW), 'OVER_VOLTAGE');

  const lanternFault = engineRecord('R08', { status: 'faulty', effective_command: 'ON' });
  assert.equal(getSiteCondition(withFeedRow(lanternFault), NOW), null);
  assert.equal(getDeviceFault(withFeedRow(lanternFault), NOW), 'LANTERN');
});

test("the engine's own power loss is still a supply loss", () => {
  at();
  const powerLoss = engineRecord('R12', { status: 'power_loss', power_loss_status: 'ACTIVE' });
  assert.equal(getSiteCondition(withFeedRow(powerLoss), NOW), 'POWER_LOSS');
});

test('a lantern the engine has not judged still reads the E2 as a power cut', () => {
  at();
  const legacy = withFeedRow(
    engineRecord(null, { classification_authority: null, lifecycle_status: null }),
  );
  assert.equal(getSiteCondition(legacy, NOW), 'POWER_LOSS');
});
