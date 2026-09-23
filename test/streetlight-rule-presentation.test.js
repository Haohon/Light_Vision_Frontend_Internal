import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getStreetlightRulePresentation,
  getStreetlightRuleWarning,
  getStreetlightV2LiveStatus,
  hasExplicitStreetlightV2Authority,
} from '../src/utils/streetlightRulePresentation.js';
import { calculateLanternState } from '../src/utils/lanternStatus.js';
import { FAULT_ISSUE_STATES } from '../src/features/map/mapConstants.js';

const v2 = (fields) => ({
  classification_authority: 'streetlight_rule_engine_v2',
  ...fields,
});

test('legacy and raw telemetry can report operation but cannot claim a fault status', () => {
  assert.equal(hasExplicitStreetlightV2Authority({ rule_id: 'R04' }), false);
  assert.equal(getStreetlightV2LiveStatus({ status: 'faulty', pwr: 180 }).state, 'ON');
  assert.equal(getStreetlightV2LiveStatus({ rule_id: 'R04', pwr: 0 }).state, 'OFF');
});

test('explicit V2 records never expose an unclassified UI state', () => {
  const result = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'CANDIDATE', candidate_rule_id: 'R08', lamp_state: 'off',
  }));
  assert.equal(result.state, 'INCOMPLETE_TELEMETRY');
  assert.equal(result.ruleId, 'R16');
  assert.equal(result.lifecycle, 'CANDIDATE');
  assert.equal(result.isConfirmed, true);
});

test('raw power and a definite OFF report resolve below lamp-load threshold', () => {
  assert.equal(getStreetlightV2LiveStatus({ lamp_state: 'off', pwr: 15.2 }).state, 'OFF');
  assert.equal(getStreetlightV2LiveStatus({ lamp_state: 'on', pwr: 3.2 }).state, 'OFF');
});

test('all active V2 fault rules map to the documented map categories', () => {
  const expected = {
    R04: 'DAY_BURNER', R05: 'SENSOR_FAULT', R06: 'NODE_FAULT', R07: 'SENSOR_FAULT',
    // R10 is absent: under-voltage is a warning, not a fault, so it produces
    // no fault state. Its own case is asserted below.
    R08: 'LANTERN_FAULT', R09: 'LANTERN_FAULT', R11: 'SUPPLY_FAULT',
    R12: 'CRITICAL', R13: 'BLACKOUT', R14: 'ASSET_FAULT', R15: 'SUPPLY_FAULT',
  };
  for (const [ruleId, state] of Object.entries(expected)) {
    assert.equal(getStreetlightV2LiveStatus(v2({
      lifecycle_status: 'ACTIVE', active_rule_id: ruleId,
    })).state, state, ruleId);
  }
});

test('R10 under-voltage is a warning, so the lantern keeps its lit state', () => {
  // A lantern on a sagging supply is still lit and still lighting the street,
  // so it must not be painted as a fault. Detection is unchanged -- the rule
  // still fires at the same thresholds -- but it is reported beside the state
  // rather than instead of it.
  const record = v2({
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R10',
    rule_id: 'R10',
    effective_command: 'ON',
    expected_lantern_on: true,
    vrms: 173.71,
    irms: 0.999,
    pwr: 172.1,
  });

  const live = getStreetlightV2LiveStatus(record);
  assert.equal(live.state, 'ON', 'a lit under-voltage lantern reads ON, not SUPPLY_FAULT');
  assert.ok(!FAULT_ISSUE_STATES.includes(live.state));

  const presentation = getStreetlightRulePresentation(record);
  assert.equal(presentation.isWarning, true);
  assert.equal(presentation.warningRuleId, 'R10');

  const warning = getStreetlightRuleWarning(record);
  assert.equal(warning.ruleId, 'R10');
  assert.equal(warning.label, 'Under-voltage');

  // A lantern drawing nothing on a low supply is simply OFF, and still warned.
  const dark = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'ACTIVE', active_rule_id: 'R10', rule_id: 'R10', vrms: 150, pwr: 0, irms: 0,
  }));
  assert.ok(!FAULT_ISSUE_STATES.includes(dark.state), `dark under-voltage read as ${dark.state}`);

  // Over-voltage is untouched: it damages hardware and stays a supply fault.
  assert.equal(getStreetlightRuleWarning(v2({
    lifecycle_status: 'ACTIVE', active_rule_id: 'R11',
  })), null);
});

test('R06 GPS failure is presented under Node Fault', () => {
  const gpsRecord = v2({
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R06',
  });
  assert.equal(getStreetlightV2LiveStatus(gpsRecord).state, 'NODE_FAULT');
  assert.equal(getStreetlightRulePresentation(gpsRecord).label, 'GPS time failed');
});

test('ON, DIM and OFF require NORMAL V2 rules R02, R03 and R01', () => {
  assert.equal(getStreetlightV2LiveStatus(v2({ lifecycle_status: 'NORMAL', rule_id: 'R01' })).state, 'OFF');
  assert.equal(getStreetlightV2LiveStatus(v2({ lifecycle_status: 'NORMAL', rule_id: 'R02' })).state, 'ON');
  assert.equal(getStreetlightV2LiveStatus(v2({ lifecycle_status: 'NORMAL', rule_id: 'R03' })).state, 'DIM');
  assert.equal(getStreetlightV2LiveStatus(v2({ lifecycle_status: 'NORMAL', lamp_state: 'on' })).state, 'INCOMPLETE_TELEMETRY');
});

test('persisted R01 always overrides stale provider ON text on first render', () => {
  const result = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'NORMAL',
    rule_id: 'R01',
    current_state: 'on',
    lamp_state: 'on',
    pwr: 2,
  }));
  assert.equal(result.state, 'OFF');
  assert.equal(result.ruleId, 'R01');
});

test('R04 requires the complete updated daytime electrical and control evidence', () => {
  const result = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'UNKNOWN',
    health_status: 'UNKNOWN',
    effective_command: 'OFF',
    lamp_ctrl: 0,
    off_ctrl: 0,
    pwr: 10.8,
    irms: 0.101,
    vrms: 252.37,
    zcd: 1,
    source_timestamp: '2026-08-13T02:00:01.000Z', // 10:00:01 MYT
  }));
  assert.equal(result.state, 'DAY_BURNER');
  assert.equal(result.ruleId, 'R04');
});

test('R04 UI fallback rejects current, voltage, control, ZCD and time boundary misses', () => {
  const valid = {
    lifecycle_status: 'UNKNOWN', health_status: 'UNKNOWN', effective_command: 'OFF',
    lamp_ctrl: 0, off_ctrl: 0, pwr: 10.8, irms: 0.101, vrms: 230, zcd: 1,
    source_timestamp: '2026-08-13T02:00:01.000Z',
  };
  const state = (overrides) => getStreetlightV2LiveStatus(v2({ ...valid, ...overrides })).state;

  assert.notEqual(state({ irms: 0.100 }), 'DAY_BURNER');
  assert.notEqual(state({ vrms: 205.99 }), 'DAY_BURNER');
  assert.equal(state({ vrms: 206 }), 'DAY_BURNER');
  assert.equal(state({ vrms: 260 }), 'DAY_BURNER');
  assert.notEqual(state({ vrms: 260.01 }), 'DAY_BURNER');
  assert.notEqual(state({ off_ctrl: 1 }), 'DAY_BURNER');
  assert.notEqual(state({ zcd: 0 }), 'DAY_BURNER');
  assert.equal(state({ source_timestamp: '2026-08-13T01:00:00.000Z' }), 'DAY_BURNER'); // 09:00 MYT
  assert.equal(state({ source_timestamp: '2026-08-13T01:00:01.000Z' }), 'DAY_BURNER'); // 09:00:01 MYT
  assert.notEqual(state({ source_timestamp: '2026-08-13T10:00:00.000Z' }), 'DAY_BURNER'); // 18:00 MYT
});

test('E5B2-style V2 evidence at or below 10 W resolves to R01 OFF', () => {
  const result = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'UNKNOWN',
    effective_command: 'OFF',
    pwr: 4.9,
    irms: 0.025,
    vrms: 252.16,
    zcd: 1,
  }));
  assert.equal(result.state, 'OFF');
  assert.equal(result.ruleId, 'R01');
  assert.equal(result.lifecycle, 'NORMAL');
});

test('latest telemetry 22 power wins over stale persisted classification evidence', () => {
  const result = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'RESOLVED',
    effective_command: 'ON',
    pwr: 0,
    classification_evidence: {
      power_w: 169.3,
      effective_command: 'ON',
    },
  }));
  assert.equal(result.state, 'OFF');
  assert.equal(result.ruleId, 'R01');
});

test('new parliament OFF reading overrides an older normal R02 decision', () => {
  const result = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'NORMAL',
    rule_id: 'R02',
    effective_command: 'ON',
    pwr: 0,
    classification_evidence: {
      power_w: 131.9,
      effective_command: 'ON',
    },
  }));
  assert.equal(result.state, 'OFF');
  assert.equal(result.ruleId, 'R01');
});

test('new SELMOS standby telemetry overrides an older authoritative overview ON label', () => {
  const result = getStreetlightV2LiveStatus(v2({
    status_source: 'analytics_overview_v2',
    status: 'on',
    lifecycle_status: 'NORMAL',
    rule_id: 'R02',
    vrms: 9.26,
    irms: 0.115,
    pwr: 5.4,
  }));
  assert.equal(result.state, 'OFF');
  assert.equal(result.ruleId, 'R01');
});

test('lamp_ctrl=0 with a real load overrides an older authoritative R02/ON label', () => {
  const result = getStreetlightV2LiveStatus(v2({
    status_source: 'analytics_overview_v2',
    status: 'on',
    lifecycle_status: 'NORMAL',
    rule_id: 'R02',
    vrms: 236.68,
    irms: 0.751,
    pwr: 172.2,
    on_ctrl: 1,
    lamp_ctrl: 0,
  }));
  assert.equal(result.state, 'LANTERN_FAULT');
  assert.equal(result.ruleId, 'R17');
});

test('E2 telemetry unconditionally classifies as CRITICAL R12 regardless of power, dim, voltage, or lamp state', () => {
  // E2 in ack_code with zero power, zero voltage, zero brightness, and OFF lamp state
  const res1 = getStreetlightV2LiveStatus({
    ack_code: 'E2',
    pwr: 0,
    vrms: 0,
    brightness: 0,
    lamp_state: 'OFF',
    expected_lantern_on: false,
  });
  assert.equal(res1.state, 'CRITICAL');
  assert.equal(res1.ruleId, 'R12');

  // E2 in status with other operational fields
  const res2 = getStreetlightV2LiveStatus({
    status: 'E2',
    power: 0,
    dim_level: 0,
    lantern_actual_state: 'OFF',
  });
  assert.equal(res2.state, 'CRITICAL');
  assert.equal(res2.ruleId, 'R12');

  // E2 in status_code
  const res3 = getStreetlightV2LiveStatus({
    status_code: 'E2',
    actual_lantern_on: false,
    voltage: 0,
  });
  assert.equal(res3.state, 'CRITICAL');
  assert.equal(res3.ruleId, 'R12');

  // E2 in heartbeat_status
  const res4 = getStreetlightV2LiveStatus({
    heartbeat_status: 'E2',
    pwr: 0,
  });
  assert.equal(res4.state, 'CRITICAL');
  assert.equal(res4.ruleId, 'R12');

  // calculateLanternState with E2 in fresh heartbeat
  const freshTime = new Date().toISOString();
  const res5 = calculateLanternState({
    timestamp: freshTime,
    ack_code: 'E2',
    lamp_state: 'OFF',
    brightness: 0,
    power: 0,
  });
  assert.equal(res5.state, 'CRITICAL');
  assert.equal(res5.displayLabel, 'CRITICAL');
  assert.equal(res5.isTrusted, true);
});

test('lamp_ctrl=0 or standby power <= 10 W strictly evaluates as OFF even if dim_ctrl is 100', () => {
  // Node B243 scenario: lamp_ctrl=0, pwr=6.5W, dim_ctrl=100
  const b243 = getStreetlightV2LiveStatus({
    node_id: 'B243',
    lamp_ctrl: 0,
    off_ctrl: 1,
    on_ctrl: 0,
    pwr: 6.5,
    vrms: 244.09,
    irms: 0.034,
    dim_ctrl: 100,
    brightness: 100,
  });
  assert.equal(b243.state, 'OFF');

  // Standby power <= 10 W without active on-power
  const standby = getStreetlightV2LiveStatus({
    pwr: 8.0,
    dim: 100,
  });
  assert.equal(standby.state, 'OFF');
});

test('lamp_ctrl=0 with real load classifies as R17 lantern fault, not plain ON', () => {
  // Bug report: node 94D6 at 08:02:16 MYT, commanded OFF (lamp_ctrl=0,
  // off_ctrl=0, on_ctrl=0) but drawing 173.5 W -- outside R04's 9am-6pm
  // day-burner detection window, so it must not silently fall through to ON.
  const result = getStreetlightV2LiveStatus(v2({
    node_id: '94D6',
    lifecycle_status: 'UNKNOWN',
    effective_command: 'OFF',
    lamp_ctrl: 0,
    off_ctrl: 0,
    on_ctrl: 0,
    pwr: 173.5,
    irms: 0.733,
    vrms: 243.91,
    zcd: 1,
    source_timestamp: '2026-08-28T00:02:16.000Z', // 08:02:16 MYT
  }));
  assert.equal(result.state, 'LANTERN_FAULT');
  assert.equal(result.ruleId, 'R17');

  // The same symptom during R04's window is still Day Burner, not R17.
  const daytime = getStreetlightV2LiveStatus(v2({
    node_id: '94D6',
    lifecycle_status: 'UNKNOWN',
    effective_command: 'OFF',
    lamp_ctrl: 0,
    off_ctrl: 0,
    on_ctrl: 0,
    pwr: 173.5,
    irms: 0.733,
    vrms: 243.91,
    zcd: 1,
    source_timestamp: '2026-08-28T02:02:16.000Z', // 10:02:16 MYT
  }));
  assert.equal(daytime.state, 'DAY_BURNER');
  assert.equal(daytime.ruleId, 'R04');

  // The legacy/no-V2-authority path must reach the same fault conclusion.
  const legacy = getStreetlightV2LiveStatus({
    node_id: '94D6',
    lamp_ctrl: 0,
    off_ctrl: 0,
    on_ctrl: 0,
    pwr: 173.5,
    irms: 0.733,
    vrms: 243.91,
  });
  assert.equal(legacy.state, 'LANTERN_FAULT');
  assert.equal(legacy.ruleId, 'R17');
});

test('a cleared V2 decision is not overridden by stale legacy power-loss heartbeat evidence', () => {
  // Real SEPUTEH / RND TEST GROUP shape: the Rule Engine V2 row is not an
  // ACTIVE fault (lifecycle UNKNOWN, power_loss_status NORMAL), but the legacy
  // /devices/latest-heartbeats feed still reports the group's resolved feeder
  // event. The map merges that heartbeat over the point row, so honouring the
  // legacy fields painted the lantern CRITICAL while the backend status
  // counters — built from the same V2 decision — reported it as OFF.
  const v2Row = {
    lantern_id: 'RND TESTING 02',
    classification_authority: 'streetlight_rule_engine_v2',
    lifecycle_status: 'UNKNOWN',
    active_rule_id: 'R12',
    rule_id: 'R12',
    health_status: 'UNKNOWN',
    severity: 'normal',
    power_loss_status: 'NORMAL',
    current_state: 'unknown',
    effective_command: 'OFF',
    pwr: 0,
    vrms: 0.84,
    irms: 0.002,
  };
  assert.equal(getStreetlightV2LiveStatus(v2Row).state, 'OFF');

  const mergedWithLegacyHeartbeat = {
    ...v2Row,
    // Fields injected by the realtime heartbeat merge.
    status: 'H1',
    ack_code: 'H1',
    mains_status: 'UNAVAILABLE',
    power_loss_status: 'ACTIVE',
    power_loss_reason: 'explicit_ac_loss_with_low_voltage',
    blackout_status: 'ACTIVE',
    lantern_actual_state: 'OFF',
    availability_status: 'ONLINE',
  };
  assert.equal(getStreetlightV2LiveStatus(mergedWithLegacyHeartbeat).state, 'OFF');

  // An ACTIVE V2 power-loss decision still classifies as CRITICAL.
  assert.equal(getStreetlightV2LiveStatus({
    ...mergedWithLegacyHeartbeat,
    lantern_id: 'RND TESTING 01',
    lifecycle_status: 'ACTIVE',
    health_status: 'SUPPLY_FAULT',
    fault_code: 'POWER_LOSS',
    severity: 'critical',
    current_state: 'power_loss',
  }).state, 'CRITICAL');

  // Records with no V2 decision keep the legacy power-cut fallback.
  assert.equal(getStreetlightV2LiveStatus({
    lantern_id: 'LEGACY-01',
    power_loss_status: 'ACTIVE',
    pwr: 0,
    lamp_state: 'OFF',
  }).state, 'CRITICAL');
});

test('87B2: a lamp load reported on a 22 V supply is never a normal ON', () => {
  // Live drawer reading for node 87B2 (SETIAWANGSA, 04 Sept 08:10): 22.07 V,
  // 0.959 A, 42.70 W. Every normal workbook row requires 206 V <= Vrms <= 260 V,
  // so the engine leaves this unclassified — the browser used to project R02/ON
  // from the 42.70 W alone and print "RULE STATE: NORMAL" beside the 22.07 V.
  const result = getStreetlightV2LiveStatus(v2({
    status_source: 'analytics_overview_v2',
    status: 'on',
    lifecycle_status: 'NORMAL',
    rule_id: 'R02',
    effective_command: 'ON',
    vrms: 22.07,
    irms: 0.959,
    pwr: 42.70,
  }));
  assert.notEqual(result.state, 'ON');
  assert.equal(result.state, 'UNKNOWN');
  assert.equal(result.ruleId, null);
  assert.equal(result.lifecycle, 'HELD');
  assert.equal(result.isTelemetryContradiction, true);
});

test('the 206-260 V band is the only supply a normal lamp row may claim', () => {
  const state = (fields) => getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'NORMAL',
    rule_id: 'R02',
    effective_command: 'ON',
    irms: 0.751,
    pwr: 172.2,
    ...fields,
  }));

  assert.equal(state({ vrms: 206 }).state, 'ON');
  assert.equal(state({ vrms: 236.68 }).state, 'ON');
  assert.equal(state({ vrms: 260 }).state, 'ON');

  // Under-voltage no longer displaces the lamp projection: the threshold is
  // unchanged (206 V is still the boundary) but the result is a warning, so a
  // lantern drawing a real load below it still reads ON.
  const low = state({ vrms: 205.99 });
  assert.equal(low.state, 'ON');
  assert.ok(!FAULT_ISSUE_STATES.includes(low.state));

  // Over-voltage is untouched -- it damages hardware.
  const high = state({ vrms: 260.01 });
  assert.equal(high.state, 'SUPPLY_FAULT');
  assert.equal(high.ruleId, 'R11');

  // R11 carries no power term, so a dark lantern on an over-voltage supply is
  // still a supply fault rather than a normal OFF.
  assert.equal(state({ vrms: 300, pwr: 0, irms: 0 }).ruleId, 'R11');

  // A record with no Vrms at all keeps the existing power projection.
  assert.equal(state({ vrms: undefined }).state, 'ON');
});

test('below 120 V the workbook row depends on ZCD, and a dark lantern still reads OFF', () => {
  const powerLoss = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'NORMAL', rule_id: 'R02', effective_command: 'ON',
    vrms: 3.2, zcd: 0, irms: 0.9, pwr: 41.5,
  }));
  assert.equal(powerLoss.state, 'CRITICAL');
  assert.equal(powerLoss.ruleId, 'R12');

  const sensorFault = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'NORMAL', rule_id: 'R01', effective_command: 'OFF',
    vrms: 5.1, zcd: 1, irms: 0.002, pwr: 0.4,
  }));
  assert.equal(sensorFault.state, 'SENSOR_FAULT');
  assert.equal(sensorFault.ruleId, 'R05');

  // No ZCD and no load: unclassified by the engine, reported OFF by the
  // overview builder, so the browser keeps agreeing with it.
  assert.equal(getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'NORMAL', rule_id: 'R02', vrms: 9.26, irms: 0.115, pwr: 5.4,
  })).state, 'OFF');
});

test('an ACTIVE backend rule still outranks the browser supply projection', () => {
  const result = getStreetlightV2LiveStatus(v2({
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R08',
    vrms: 100,
    irms: 0.02,
    pwr: 4,
  }));
  assert.equal(result.state, 'LANTERN_FAULT');
  assert.equal(result.ruleId, 'R08');
});
