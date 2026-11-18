import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// The overlay's imports name their neighbours without an extension, as Vite
// allows; let Node try '.js' the same way.
register(
  `data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && /^\\.\\.?\\//.test(specifier) && !/\\.[cm]?jsx?$/.test(specifier)) return next(specifier + '.js', context);
    throw error;
  }
}`)}`,
);

const { buildSelectedLanternOverlay } = await import(
  '../src/features/map/selectedLanternOverlay.js'
);
const { getDeviceFault, getSiteCondition } = await import('../src/features/map/stateDimensions.js');

/*
 * Selecting a lantern wrote its engine rule over the status the API had
 * already resolved for it. 7C5A (R10, a warning) and 8F52 (R12 latched at the
 * 07:00 scheduled switch-off, which the API serves as OFF) moved to
 * Individual supply loss when clicked (30 Oct). A click refreshes the
 * readings; the engine's rule is written only where the API has no verdict.
 */

afterEach(() => mock.timers.reset());
// 16:00 MYT, 30 Oct.
const NOW = Date.parse('2026-10-30T08:00:00.000Z');
const at = () => mock.timers.enable({ apis: ['Date'], now: NOW });

// A live map record: mapData.js stamps the API's status as the authority.
const mapRecord = (id, ruleId, status, extra = {}) => ({
  lantern_id: id,
  eui64: id,
  node_id: id,
  node_class: 'node-ftd',
  status,
  status_source: 'analytics_overview_v2',
  controller_status: 'stale',
  availability_status: 'STALE',
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: ruleId ? 'ACTIVE' : 'NORMAL',
  ...(ruleId ? { rule_id: ruleId, active_rule_id: ruleId } : {}),
  last_seen: '2026-10-29T23:04:27.911Z',
  pwr: 0,
  vrms: 0,
  irms: 0.016,
  ...extra,
});
const switchOffReading = {
  source: 'CANONICAL_HEARTBEAT_V1',
  timestamp: '2026-10-29T23:04:23.000Z',
  received_at: '2026-10-29T23:04:27.911Z',
  ack_code: 'E2',
  power_w: 0,
  irms: 0.016,
  ac_status: 0,
  vsensor: 1,
  zcd: 1,
  lamp_ctrl: 1,
  on_ctrl: 1,
  off_ctrl: 1,
  dim_ctrl: 1,
};
const select = (record, rows = [switchOffReading]) => {
  const overlay = buildSelectedLanternOverlay({
    selectedNode: record,
    selectedNodeWithRuleState: record,
    heartbeatRows: rows,
    heartbeatLoaded: true,
    now: NOW,
  });
  return { overlay, after: overlay?.patch ? { ...record, ...overlay.patch } : record };
};

test('a click keeps the API verdict on an under-voltage lantern', () => {
  at();
  const record = mapRecord('7C5A', 'R10', 'off', { warning_rule_id: 'R10' });
  const { overlay, after } = select(record);
  assert.equal(overlay.patch.status, undefined, 'the status is the API’s');
  assert.equal(overlay.patch.lamp_ctrl, 1, 'the readings are refreshed');
  assert.equal(getSiteCondition(after, NOW), 'UNDER_VOLTAGE');
});

test('a click keeps an R12 at the scheduled switch-off out of supply loss', () => {
  at();
  const record = mapRecord('8F52', 'R12', 'off', { last_seen: '2026-10-29T23:00:36.983Z' });
  const { after } = select(record);
  assert.equal(getSiteCondition(record, NOW), null);
  assert.equal(getSiteCondition(after, NOW), null);
});

test('a click keeps a real fault where it was', () => {
  at();
  const lanternFault = mapRecord('7D10', 'R08', 'faulty', { effective_command: 'ON' });
  assert.equal(getDeviceFault(select(lanternFault).after, NOW), 'LANTERN');
  const powerLoss = mapRecord('7D11', 'R12', 'power_loss');
  assert.equal(getSiteCondition(select(powerLoss).after, NOW), 'POWER_LOSS');
});

test("a fault read off a fresh reading's control path is still added", () => {
  at();
  const record = mapRecord('7D12', null, 'off', {
    controller_status: 'online',
    availability_status: 'ONLINE',
    last_seen: '2026-10-30T07:40:00.000Z',
  });
  const fresh = {
    ...switchOffReading,
    timestamp: '2026-10-30T07:55:00.000Z',
    received_at: '2026-10-30T07:55:00.000Z',
    ack_code: 'H1',
    power_w: 1.2,
    irms: 0.01,
    ac_status: 1,
    on_ctrl: 0,
    off_ctrl: 1,
    dim_ctrl: 0,
  };
  assert.equal(getDeviceFault(record, NOW), null);
  // The registers reach the record; the map reads R17 off them.
  const { overlay, after } = select(record, [fresh]);
  assert.equal(overlay.patch.on_ctrl, 0);
  assert.equal(getDeviceFault(after, NOW), 'LANTERN');
  // A fault carried from last night with no reading tonight is kept on the
  // record itself.
  const carried = mapRecord('7D12', null, 'off', {
    fault_freshness: 'CARRIED_OVER',
    fault_since: '2026-10-29T11:30:00.000Z',
  });
  assert.equal(select(carried, [fresh]).overlay.patch.status, 'node_fault');
});

test('without the API verdict the engine rule is written, and a warning only as the warning', () => {
  at();
  const unstamped = (ruleId, status) => {
    const record = mapRecord('7D13', ruleId, status);
    delete record.status_source;
    return record;
  };
  assert.equal(select(unstamped('R08', 'faulty')).overlay.patch.status, 'lantern_fault');
  const warning = select(unstamped('R10', 'off')).overlay.patch;
  assert.equal(warning.warning_rule_id, 'R10');
  assert.equal(warning.status, undefined);
});
