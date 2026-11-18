import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getStreetlightRulePresentation,
  getStreetlightRuleWarning,
  getStreetlightV2LiveStatus,
  hasExplicitStreetlightV2Authority,
} from '../src/utils/streetlightRulePresentation.js';
import { FAULT_ISSUE_STATES } from '../src/features/map/mapConstants.js';

const v2 = (fields) => ({
  classification_authority: 'streetlight_rule_engine_v2',
  ...fields,
});

/*
 * The live status is the rule engine's verdict, never one of the browser's
 * own (user, 23 Oct: no copies of the rules outside the engine). In order: the
 * overview's resolved status, an ACTIVE fault rule, a NORMAL R01 / R02 / R03
 * verdict; a record no verdict covers is the lamp lit or dark by its reading
 * on the engine's lamp band (engineLampBand.js: lit from 15 W), never a
 * fault. Until 23 Oct the browser also re-judged readings ahead of the engine:
 * a supply fault, power loss or sensor fault from the raw voltage, a day
 * burner and a "won't switch off" from copies of the R04 / R18 rows, ON / OFF
 * on the retired V2 engine's 10 W line, and an invented R16 for anything else.
 */

test('legacy and raw telemetry can report operation but cannot claim a fault status', () => {
  assert.equal(hasExplicitStreetlightV2Authority({ rule_id: 'R04' }), false);
  assert.equal(getStreetlightV2LiveStatus({ status: 'faulty', pwr: 180 }).state, 'ON');
  assert.equal(getStreetlightV2LiveStatus({ rule_id: 'R04', pwr: 0 }).state, 'OFF');
});

test('a record the engine has not settled shows its lamp, never an invented rule', () => {
  const result = getStreetlightV2LiveStatus(
    v2({
      lifecycle_status: 'CANDIDATE',
      candidate_rule_id: 'R08',
      lamp_state: 'off',
    }),
  );
  assert.equal(result.state, 'OFF');
  assert.equal(result.lifecycle, 'CANDIDATE');
  assert.notEqual(result.ruleId, 'R16', 'no incomplete-telemetry rule the engine did not raise');
  assert.ok(!FAULT_ISSUE_STATES.includes(result.state));
});

test("a bare reading is lit or dark by the engine's lamp band", () => {
  // From 21 W lit (since 11 Nov; 20 W from 6 Nov, 15 W before), whatever a
  // provider's own text says; under it dark.
  assert.equal(getStreetlightV2LiveStatus({ lamp_state: 'off', pwr: 21.2 }).state, 'ON');
  assert.equal(getStreetlightV2LiveStatus({ lamp_state: 'on', pwr: 20.2 }).state, 'OFF');
  assert.equal(getStreetlightV2LiveStatus({ lamp_state: 'on', pwr: 16.9 }).state, 'OFF');
  assert.equal(getStreetlightV2LiveStatus({ lamp_state: 'on', pwr: 3.2 }).state, 'OFF');
  // 6AA9 all night: 13 W is a powered driver with its lamp dark.
  assert.equal(getStreetlightV2LiveStatus({ lamp_state: 'on', pwr: 13 }).state, 'OFF');
  assert.equal(getStreetlightV2LiveStatus({ effective_command: 'DIM', pwr: 90 }).state, 'DIM');
});

test('all active V2 fault rules map to the documented map categories', () => {
  const expected = {
    R04: 'DAY_BURNER',
    R05: 'SENSOR_FAULT',
    R06: 'NODE_FAULT',
    R07: 'SENSOR_FAULT',
    // R10 is absent: under-voltage is a warning, not a fault, so it produces
    // no fault state. Its own case is asserted below.
    R08: 'LANTERN_FAULT',
    R09: 'LANTERN_FAULT',
    R11: 'SUPPLY_FAULT',
    R12: 'CRITICAL',
    R13: 'BLACKOUT',
    R14: 'ASSET_FAULT',
    R15: 'SUPPLY_FAULT',
  };
  for (const [ruleId, state] of Object.entries(expected)) {
    assert.equal(
      getStreetlightV2LiveStatus(
        v2({
          lifecycle_status: 'ACTIVE',
          active_rule_id: ruleId,
        }),
      ).state,
      state,
      ruleId,
    );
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
  const dark = getStreetlightV2LiveStatus(
    v2({
      lifecycle_status: 'ACTIVE',
      active_rule_id: 'R10',
      rule_id: 'R10',
      vrms: 150,
      pwr: 0,
      irms: 0,
    }),
  );
  assert.ok(!FAULT_ISSUE_STATES.includes(dark.state), `dark under-voltage read as ${dark.state}`);

  // Over-voltage is untouched: it damages hardware and stays a supply fault.
  assert.equal(
    getStreetlightRuleWarning(
      v2({
        lifecycle_status: 'ACTIVE',
        active_rule_id: 'R11',
      }),
    ),
    null,
  );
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
  assert.equal(
    getStreetlightV2LiveStatus(v2({ lifecycle_status: 'NORMAL', rule_id: 'R01' })).state,
    'OFF',
  );
  assert.equal(
    getStreetlightV2LiveStatus(v2({ lifecycle_status: 'NORMAL', rule_id: 'R02' })).state,
    'ON',
  );
  assert.equal(
    getStreetlightV2LiveStatus(v2({ lifecycle_status: 'NORMAL', rule_id: 'R03' })).state,
    'DIM',
  );
  // NORMAL with no rule to read: the lamp as reported, no rule invented.
  const unnamed = getStreetlightV2LiveStatus(v2({ lifecycle_status: 'NORMAL', lamp_state: 'on' }));
  assert.equal(unnamed.state, 'ON');
  assert.equal(unnamed.ruleId, null);
});

test('persisted R01 always overrides stale provider ON text on first render', () => {
  const result = getStreetlightV2LiveStatus(
    v2({
      lifecycle_status: 'NORMAL',
      rule_id: 'R01',
      current_state: 'on',
      lamp_state: 'on',
      pwr: 2,
    }),
  );
  assert.equal(result.state, 'OFF');
  assert.equal(result.ruleId, 'R01');
});

test('the browser never judges a day burner or a stuck-ON control from a reading', () => {
  // Lit while told OFF in the day (the R04 row) and at 08:02 with the OFF bit
  // failed (the R18 row): the engine's to raise, so here only a lit lamp.
  for (const source_timestamp of ['2026-08-13T02:00:01.000Z', '2026-08-28T00:02:16.000Z']) {
    for (const record of [
      v2({
        lifecycle_status: 'UNKNOWN',
        effective_command: 'OFF',
        lamp_ctrl: 0,
        off_ctrl: 0,
        on_ctrl: 1,
        dim_ctrl: 1,
        pwr: 173.5,
        irms: 0.733,
        vrms: 243.91,
        zcd: 1,
        source_timestamp,
      }),
      {
        lamp_ctrl: 0,
        off_ctrl: 0,
        on_ctrl: 1,
        dim_ctrl: 1,
        pwr: 173.5,
        irms: 0.733,
        vrms: 243.91,
        source_timestamp,
      },
    ]) {
      const result = getStreetlightV2LiveStatus(record);
      assert.equal(result.state, 'ON');
      assert.ok(!['R04', 'R18'].includes(result.ruleId));
    }
  }
  // The engine's own R04 and R18 are shown as it has them.
  assert.equal(
    getStreetlightV2LiveStatus(v2({ lifecycle_status: 'ACTIVE', active_rule_id: 'R04' })).state,
    'DAY_BURNER',
  );
  const r18 = getStreetlightV2LiveStatus(v2({ lifecycle_status: 'ACTIVE', active_rule_id: 'R18' }));
  // R18 is the controller's (Rule Matrix: Node Degraded), user 22 Oct.
  assert.equal(r18.state, 'NODE_FAULT');
  assert.equal(r18.ruleId, 'R18');
});

test('a reading the engine has not judged invents no normal rule', () => {
  // E5B2: 4.9 W -- dark by the band, and no R01 claimed for it.
  const e5b2 = getStreetlightV2LiveStatus(
    v2({
      lifecycle_status: 'UNKNOWN',
      effective_command: 'OFF',
      pwr: 4.9,
      irms: 0.025,
      vrms: 252.16,
      zcd: 1,
    }),
  );
  assert.equal(e5b2.state, 'OFF');
  assert.equal(e5b2.ruleId, null);
  assert.equal(e5b2.lifecycle, 'UNKNOWN');
  // The newest power on the record, not a persisted evidence snapshot.
  assert.equal(
    getStreetlightV2LiveStatus(
      v2({
        lifecycle_status: 'RESOLVED',
        effective_command: 'ON',
        pwr: 0,
        classification_evidence: { power_w: 169.3, effective_command: 'ON' },
      }),
    ).state,
    'OFF',
  );
});

test("the engine's verdict and the API's status are shown, not overruled by a reading", () => {
  // A NORMAL R02 stands; the stored operating state, not this, says whether
  // the lantern is on now.
  assert.equal(
    getStreetlightV2LiveStatus(
      v2({
        lifecycle_status: 'NORMAL',
        rule_id: 'R02',
        effective_command: 'ON',
        pwr: 0,
        classification_evidence: { power_w: 131.9, effective_command: 'ON' },
      }),
    ).state,
    'ON',
  );
  // The overview's resolved status is the API's: no browser R01 or R18 over it.
  const overview = (fields) =>
    getStreetlightV2LiveStatus(
      v2({
        status_source: 'analytics_overview_v2',
        status: 'on',
        lifecycle_status: 'NORMAL',
        rule_id: 'R02',
        ...fields,
      }),
    );
  assert.equal(overview({ vrms: 9.26, irms: 0.115, pwr: 5.4 }).state, 'ON');
  const lampCtrlOff = overview({
    vrms: 236.68,
    irms: 0.751,
    pwr: 172.2,
    on_ctrl: 1,
    dim_ctrl: 1,
    off_ctrl: 0,
    lamp_ctrl: 0,
  });
  assert.equal(lampCtrlOff.state, 'ON');
  assert.notEqual(lampCtrlOff.ruleId, 'R18');
});

test('a power-cut message alone is not a power loss in the browser', () => {
  // E2 with no engine verdict: the lamp is dark, and a power loss is the
  // engine's R12 to raise (it does, while the lantern is due on).
  for (const record of [
    {
      ack_code: 'E2',
      pwr: 0,
      vrms: 0,
      brightness: 0,
      lamp_state: 'OFF',
      expected_lantern_on: false,
    },
    { status: 'E2', power: 0, dim_level: 0, lantern_actual_state: 'OFF' },
    { status_code: 'E2', actual_lantern_on: false, voltage: 0 },
    { heartbeat_status: 'E2', pwr: 0 },
  ]) {
    const result = getStreetlightV2LiveStatus(record);
    assert.equal(result.state, 'OFF');
    assert.notEqual(result.ruleId, 'R12');
  }
  assert.equal(
    getStreetlightV2LiveStatus(v2({ lifecycle_status: 'ACTIVE', active_rule_id: 'R12' })).state,
    'CRITICAL',
  );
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
  assert.equal(
    getStreetlightV2LiveStatus({
      ...mergedWithLegacyHeartbeat,
      lantern_id: 'RND TESTING 01',
      lifecycle_status: 'ACTIVE',
      health_status: 'SUPPLY_FAULT',
      fault_code: 'POWER_LOSS',
      severity: 'critical',
      current_state: 'power_loss',
    }).state,
    'CRITICAL',
  );

  // A record with no engine verdict has no power-cut fallback of its own any
  // more (23 Oct): a dark lamp, and the engine's R12 where there is one.
  assert.equal(
    getStreetlightV2LiveStatus({
      lantern_id: 'LEGACY-01',
      power_loss_status: 'ACTIVE',
      pwr: 0,
      lamp_state: 'OFF',
    }).state,
    'OFF',
  );
});

test("the browser holds no supply rows of its own: the supply is the engine's to judge", () => {
  const normal = (fields) =>
    getStreetlightV2LiveStatus(
      v2({
        lifecycle_status: 'NORMAL',
        rule_id: 'R02',
        effective_command: 'ON',
        irms: 0.751,
        pwr: 172.2,
        ...fields,
      }),
    );
  // A NORMAL verdict stands whatever the raw voltage on the record: 87B2's
  // 22 V, under-voltage, over-voltage, and below 120 V with or without a
  // zero-cross. The engine holds an impossible reading and raises R10, R11,
  // R12 or R05 itself; the browser used to raise them from the record.
  for (const vrms of [22.07, 120, 205.99, 206, 236.68, 260, 260.01, 300, 3.2]) {
    const result = normal({ vrms, zcd: 0 });
    assert.equal(result.state, 'ON', `${vrms} V`);
    assert.equal(result.ruleId, 'R02');
  }
  assert.equal(normal({ vrms: undefined }).state, 'ON');
  // The engine's supply verdicts are shown as it has them.
  assert.equal(
    getStreetlightV2LiveStatus(v2({ lifecycle_status: 'ACTIVE', active_rule_id: 'R11' })).state,
    'SUPPLY_FAULT',
  );
  assert.equal(
    getStreetlightV2LiveStatus(v2({ lifecycle_status: 'ACTIVE', active_rule_id: 'R05' })).state,
    'SENSOR_FAULT',
  );
  // Under-voltage stays a warning beside a lit lamp.
  const low = getStreetlightV2LiveStatus(
    v2({
      lifecycle_status: 'ACTIVE',
      active_rule_id: 'R10',
      rule_id: 'R10',
      pwr: 172.2,
      effective_command: 'ON',
    }),
  );
  assert.equal(low.state, 'ON');
  assert.ok(!FAULT_ISSUE_STATES.includes(low.state));
});

test('an ACTIVE backend rule is shown whatever the reading on the record', () => {
  const result = getStreetlightV2LiveStatus(
    v2({
      lifecycle_status: 'ACTIVE',
      active_rule_id: 'R08',
      vrms: 100,
      irms: 0.02,
      pwr: 4,
    }),
  );
  assert.equal(result.state, 'LANTERN_FAULT');
  assert.equal(result.ruleId, 'R08');
});
