import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import {
  countStateDimensions,
  getDeviceFault,
  hasReportedFault,
  getLanternLifecycle,
  getOperatingState,
  getSiteCondition,
  isControllerHoldingLampOff,
  lifecycleOfReport,
  matchesStateFilter,
  supplyLossCount,
  STATE_FILTER,
} from '../src/features/map/stateDimensions.js';

/*
| The right panel's four sections (user rule 2026-10-13). Every row is a set
| of lanterns the map can show, so the counts and the filters must be the same
| function -- and a lantern is in exactly one row of each section.
*/

afterEach(() => mock.timers.reset());
// 07:30 MYT, 13 Oct: the readings below are from the last 40 minutes.
const at = () =>
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-12T23:30:00.000Z') });
const NOW = Date.parse('2026-10-12T23:30:00.000Z');

const engine = {
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: 'ACTIVE',
  controller_status: 'stale',
  availability_status: 'STALE',
};
const lampFault = (id, nodeOutputs, extra = {}) => ({
  ...engine,
  lantern_id: id,
  eui64: id,
  node_id: id,
  node_class: 'node-ftd',
  group_id: 'SP_JRIA8',
  status: 'faulty',
  current_state: 'faulty',
  lamp_state: 'on',
  health_status: 'FAULTY',
  fault_code: 'LANTERN_FAULT_ON',
  fault_domain: 'lantern_or_controller',
  severity: 'major',
  rule_id: 'R08',
  active_rule_id: 'R08',
  rule_category: 'LANTERN_FAULT',
  effective_command: 'ON',
  last_seen: '2026-10-12T22:50:45.066Z',
  pwr: 10.2,
  vrms: 247.83,
  irms: 0.156,
  zcd: 1,
  node_outputs: nodeOutputs,
  ...extra,
});
const ruleFault = (id, rule, status, health, category, extra = {}) => ({
  ...engine,
  lantern_id: id,
  eui64: id,
  node_id: id,
  node_class: 'node-ftd',
  group_id: 'SP_X',
  status,
  current_state: status,
  lamp_state: 'off',
  health_status: health,
  rule_id: rule,
  active_rule_id: rule,
  rule_category: category,
  effective_command: 'ON',
  last_seen: '2026-10-12T23:10:00.000Z',
  pwr: 4,
  vrms: 240,
  irms: 0.02,
  zcd: 1,
  ...extra,
});
const healthyOn = (id, extra = {}) => ({
  ...engine,
  lifecycle_status: 'NORMAL',
  lantern_id: id,
  eui64: id,
  node_id: id,
  node_class: 'node-ftd',
  group_id: 'SP_X',
  status: 'on',
  current_state: 'on',
  lamp_state: 'on',
  health_status: 'NORMAL',
  rule_id: 'R02',
  active_rule_id: null,
  rule_category: 'NORMAL',
  effective_command: 'ON',
  last_seen: '2026-10-12T23:20:00.000Z',
  pwr: 170,
  vrms: 240,
  irms: 0.73,
  zcd: 1,
  ...extra,
});

test('the controller outputs split a dark lamp between the lamp and the controller', () => {
  assert.equal(isControllerHoldingLampOff('0/1/1'), true);
  assert.equal(isControllerHoldingLampOff('0/0/1'), true);
  assert.equal(isControllerHoldingLampOff('0/1/0'), true);
  assert.equal(isControllerHoldingLampOff('1/1/1'), false, 'switched on: the lamp');
  assert.equal(isControllerHoldingLampOff('0/0/0'), false, 'outputs not reported');
  assert.equal(isControllerHoldingLampOff(null), false, 'no status byte (SELMOS)');

  at();
  // Since 6 Nov the controller's hold is counted as the lantern's too.
  assert.equal(getDeviceFault(lampFault('ADAB', '0/1/1')), 'LANTERN');
  assert.equal(getDeviceFault(lampFault('7C6B', '1/1/1')), 'LANTERN');
  assert.equal(getDeviceFault(lampFault('61CC', '0/0/0')), 'LANTERN');
  assert.equal(getDeviceFault(lampFault('SELM', null)), 'LANTERN');
});

test('relay, controller and sensor faults count as lantern faults (6 Nov); power and voltage are the site', () => {
  at();
  assert.equal(
    getDeviceFault(
      ruleFault('61D4', 'R18', 'faulty', 'FAULTY', 'LANTERN_FAULT', {
        effective_command: 'OFF',
        pwr: 173.7,
      }),
    ),
    'LANTERN',
  );
  assert.equal(
    getDeviceFault(ruleFault('6B73', 'R17', 'node_fault', 'NODE_FAULT', 'NODE_FAULT')),
    'LANTERN',
  );
  // The failed voltage sensor is Node degraded (device fault layer 3, 29 Oct).
  assert.equal(
    getDeviceFault(
      ruleFault('8E90', 'R05', 'sensor_fault', 'SENSOR_FAULT', 'NODE_FAULT', {
        effective_command: 'OFF',
        vrms: 0,
      }),
    ),
    'NODE_DEGRADED',
  );
  assert.equal(
    getDeviceFault(
      ruleFault('8E91', 'R07', 'sensor_fault', 'SENSOR_FAULT', 'NODE_FAULT', {
        effective_command: 'OFF',
      }),
    ),
    'LANTERN',
  );

  const cut = ruleFault('ADA5', 'R12', 'power_loss', 'SUPPLY_FAULT', 'POWER_FAULT', {
    vrms: 0,
    pwr: 0,
    power_loss_status: 'ACTIVE',
  });
  assert.equal(getDeviceFault(cut), null, 'a power cut is not the device');
  assert.equal(getSiteCondition(cut), 'POWER_LOSS');
  assert.equal(
    getSiteCondition({ ...cut, blackout_cluster_id: 'BG-20261013-0613-D12D' }),
    'GROUP_POWER_LOSS',
  );

  const over = ruleFault('E2C9', 'R11', 'supply_fault', 'SUPPLY_FAULT', 'POWER_FAULT', {
    vrms: 262.3,
    pwr: 191.9,
  });
  assert.equal(getDeviceFault(over), null);
  assert.equal(getSiteCondition(over), 'OVER_VOLTAGE');

  const under = healthyOn('6B80', { warning_rule_id: 'R10', vrms: 198 });
  assert.equal(getSiteCondition(under), 'UNDER_VOLTAGE');
  assert.equal(getDeviceFault(under), null);
  assert.equal(getOperatingState(under), 'ON', 'still lit');
});

test('no reading for 48 hours is UNKNOWN, with no fault or site issue however its rule is latched', () => {
  at();
  const frozenSelmos = ruleFault('9D7F', 'R18', 'faulty', 'FAULTY', 'LANTERN_FAULT', {
    node_class: 'selmos',
    last_seen: '2026-09-29T06:45:00.000Z',
  });
  assert.equal(getOperatingState(frozenSelmos), 'UNKNOWN');
  assert.equal(getDeviceFault(frozenSelmos), null);
  assert.equal(getSiteCondition(frozenSelmos), null);
  assert.equal(getOperatingState({ lantern_id: 'NEVER' }), 'UNKNOWN', 'never reported');
  const future = healthyOn('CLK', { last_seen: '2026-10-13T05:00:00.000Z' });
  assert.equal(getOperatingState(future), 'UNKNOWN', 'a reading stamped in the future');
});

test('a lantern in a lifecycle exception raises no fault or site issue', () => {
  at();
  const removed = lampFault('ADAB', '0/1/1', { field_report_id: 4, field_report_type: 'accident' });
  assert.equal(getLanternLifecycle(removed), 'ACCIDENT');
  assert.equal(getDeviceFault(removed), null);
  assert.equal(getSiteCondition({ ...removed, warning_rule_id: 'R10' }), null);
  assert.equal(
    getLanternLifecycle({ field_report_id: 1, field_report_type: 'node_issue' }),
    'PROJECT',
  );
  assert.equal(
    getLanternLifecycle({ field_report_id: 2 }),
    'PROJECT',
    'a report from before types',
  );
  assert.equal(
    getLanternLifecycle({ field_report_id: 3, field_report_type: 'decommissioned' }),
    'DECOMMISSIONED',
  );
  assert.equal(getLanternLifecycle({}), null);
  assert.equal(lifecycleOfReport({ id: 9, problem_type: 'decommissioned' }), 'DECOMMISSIONED');
});

test('every count is the set its row filters, and operating state adds up to Registered', () => {
  at();
  const devices = [
    lampFault('ADAB', '0/1/1'),
    lampFault('7C6B', '1/1/1'),
    ruleFault('6B73', 'R17', 'node_fault', 'NODE_FAULT', 'NODE_FAULT'),
    ruleFault('ADA5', 'R12', 'power_loss', 'SUPPLY_FAULT', 'POWER_FAULT', { vrms: 0, pwr: 0 }),
    ruleFault('D12D', 'R12', 'power_loss', 'SUPPLY_FAULT', 'POWER_FAULT', {
      vrms: 0,
      pwr: 0,
      blackout_cluster_id: 'BG-1',
    }),
    ruleFault('E2C9', 'R11', 'supply_fault', 'SUPPLY_FAULT', 'POWER_FAULT', {
      vrms: 262,
      pwr: 191.9,
    }),
    healthyOn('6B80', { warning_rule_id: 'R10', vrms: 198 }),
    healthyOn('F606'),
    { ...healthyOn('9D7F'), node_class: 'selmos', last_seen: '2026-09-29T06:45:00.000Z' },
    { ...healthyOn('XRMV'), field_report_id: 8, field_report_type: 'accident' },
  ];
  const counts = countStateDimensions(devices, { blackoutGroups: [{ name: 'BG-1' }], at: NOW });
  assert.equal(counts.total, 10);
  // User rule 2026-10-14: a lantern under a field report is its own operating
  // state, so ON, OFF, it and UNKNOWN add up to every lantern.
  assert.equal(
    counts.operating.ON +
      counts.operating.OFF +
      counts.operating.LIFECYCLE +
      counts.operating.UNKNOWN,
    counts.total,
  );
  assert.equal(counts.operating.UNKNOWN, 1);
  assert.equal(counts.operating.LIFECYCLE, 1);
  assert.deepEqual(counts.device, { LANTERN: 3, NODE: 0, NODE_DEGRADED: 0 });
  assert.equal(counts.site.GROUP_POWER_LOSS, 1);
  assert.equal(counts.site.POWER_LOSS, 1);
  assert.equal(counts.site.OVER_VOLTAGE, 1);
  assert.equal(counts.site.UNDER_VOLTAGE, 1);
  assert.equal(counts.site.LATE_POWER_ON, 0);
  assert.equal(counts.latePowerOnStreets, 0);
  assert.equal(counts.lifecycle.ACCIDENT, 1);
  assert.equal(counts.blackoutGroups, 1, 'the group row counts groups');

  const shown = (token) =>
    devices.filter((device) => matchesStateFilter(device, token, NOW)).length;
  assert.equal(shown(STATE_FILTER.ON), counts.operating.ON);
  assert.equal(shown(STATE_FILTER.OFF), counts.operating.OFF);
  assert.equal(shown(STATE_FILTER.UNKNOWN), counts.operating.UNKNOWN);
  assert.equal(shown(STATE_FILTER.OUT_OF_SERVICE), counts.operating.LIFECYCLE);
  assert.equal(shown(STATE_FILTER.DEVICE_LANTERN), counts.device.LANTERN);
  assert.equal(shown(STATE_FILTER.DEVICE_NODE), counts.device.NODE);
  // Individual supply loss is every lantern that lost power, the group's
  // members too (user, 28 Oct).
  assert.equal(shown(STATE_FILTER.SITE_POWER_LOSS), supplyLossCount(counts.site));
  assert.equal(
    shown(STATE_FILTER.SITE_POWER_LOSS),
    counts.site.POWER_LOSS + counts.site.GROUP_POWER_LOSS,
  );
  assert.ok(counts.site.GROUP_POWER_LOSS > 0);
  assert.equal(shown(STATE_FILTER.SITE_GROUP_POWER_LOSS), counts.site.GROUP_POWER_LOSS);
  assert.equal(
    shown(STATE_FILTER.SITE_VOLTAGE),
    counts.site.OVER_VOLTAGE + counts.site.UNDER_VOLTAGE,
  );
  assert.equal(shown(STATE_FILTER.LIFECYCLE_ACCIDENT), counts.lifecycle.ACCIDENT);
});

test('late power ON is judged against the timetable: its own site row, not a supply loss', () => {
  at();
  // B5ED and B603 (SP_4/109F) powered up 28 minutes after their 19:00
  // switch-on; 7CE4 (SP_JRN1) alone on its street. Now lit and healthy.
  const late = (id, street, minutes) =>
    healthyOn(id, { group_id: street, late_power_on_min: minutes, late_power_on_nights: 4 });
  const devices = [
    late('B5ED', 'SP_4/109F', 28),
    late('B603', 'SP_4/109F', 28),
    late('7CE4', 'SP_JRN1', 29),
    healthyOn('F606'),
  ];
  assert.equal(getSiteCondition(devices[0]), 'LATE_POWER_ON');
  assert.equal(getDeviceFault(devices[0]), null);
  assert.equal(getOperatingState(devices[0]), 'ON');
  assert.equal(getSiteCondition(devices[3]), null);
  const counts = countStateDimensions(devices, { at: NOW });
  assert.equal(counts.site.LATE_POWER_ON, 3, 'counted by lantern');
  assert.equal(counts.latePowerOnStreets, 2, 'streets, for the hint');
  assert.equal(counts.site.POWER_LOSS, 0, 'not a supply loss');
  assert.equal(
    devices.filter((device) => matchesStateFilter(device, STATE_FILTER.SITE_LATE_POWER_ON, NOW))
      .length,
    3,
  );

  // A power cut now outranks it; over-voltage does not.
  const cutNow = ruleFault('B5ED', 'R12', 'power_loss', 'SUPPLY_FAULT', 'POWER_FAULT', {
    vrms: 0,
    pwr: 0,
    late_power_on_min: 28,
  });
  assert.equal(getSiteCondition(cutNow), 'POWER_LOSS');
  const overToo = ruleFault('E2C9', 'R11', 'supply_fault', 'SUPPLY_FAULT', 'POWER_FAULT', {
    vrms: 262,
    late_power_on_min: 40,
  });
  assert.equal(getSiteCondition(overToo), 'LATE_POWER_ON');
  // A lantern taken out of service is not late.
  assert.equal(
    getSiteCondition({ ...devices[0], field_report_id: 3, field_report_type: 'decommissioned' }),
    null,
  );
});

test("the API's stored operating state wins, and an inferred one is counted as waiting for a reading", () => {
  // lanternStateService: ON at the cycle start, inferred until a heartbeat.
  const inferred = {
    ...healthyOn('B5ED'),
    operating_state: 'ON',
    state_source: 'schedule',
    state_confirmed: false,
  };
  const confirmed = {
    ...healthyOn('F606'),
    operating_state: 'OFF',
    state_source: 'telemetry',
    state_confirmed: true,
  };
  const unknown = {
    ...healthyOn('9D7F'),
    operating_state: 'UNKNOWN',
    state_source: 'schedule',
    state_confirmed: false,
  };
  const counts = countStateDimensions([inferred, confirmed, unknown], { at: NOW });
  assert.deepEqual(counts.operating, { ON: 1, OFF: 1, LIFECYCLE: 0, UNKNOWN: 1 });
  assert.deepEqual(counts.inferred, { ON: 1, OFF: 0 });
  assert.equal(getOperatingState(inferred, NOW), 'ON');
});

test('project / construction and accident pole each have their own row, and a lantern past its period is due for review', async () => {
  const {
    STATE_FILTER: FILTER,
    matchesStateFilter: matches,
    isLifecycleReviewDue,
    lifecycleOfReport,
  } = await import('../src/features/map/stateDimensions.js');
  assert.equal(
    getLanternLifecycle({ field_report_id: 1, field_report_type: 'project' }),
    'PROJECT',
  );
  assert.equal(
    getLanternLifecycle({ field_report_id: 3, field_report_type: 'accident' }),
    'ACCIDENT',
  );
  assert.equal(lifecycleOfReport({ id: 4, problem_type: 'accident' }), 'ACCIDENT');
  const due = { field_report_id: 5, field_report_type: 'accident', field_report_review_due: true };
  const running = {
    field_report_id: 6,
    field_report_type: 'project',
    field_report_review_due: false,
  };
  assert.equal(isLifecycleReviewDue(due), true);
  assert.equal(isLifecycleReviewDue(running), false);
  assert.equal(
    isLifecycleReviewDue({ field_report_review_due: true }),
    false,
    'no open report, nothing to review',
  );
  assert.equal(matches(due, FILTER.LIFECYCLE_REVIEW_DUE), true);
  assert.equal(matches(running, FILTER.LIFECYCLE_REVIEW_DUE), false);
  assert.equal(matches(due, FILTER.LIFECYCLE_ACCIDENT), true, 'still listed under its own row');
  assert.equal(matches(running, FILTER.LIFECYCLE_PROJECT), true);
  // An area's panel counts its own lanterns.
  const counts = countStateDimensions([
    due,
    running,
    { field_report_id: 7, field_report_type: 'node_issue' },
  ]);
  assert.equal(counts.lifecycleReviewDue, 1);
  assert.deepEqual([counts.lifecycle.PROJECT, counts.lifecycle.ACCIDENT], [2, 1]);
});

test('a decommissioned lantern hidden from the map is counted only under Decommissioned', async () => {
  const { isHiddenFromMap } = await import('../src/features/map/stateDimensions.js');
  at();
  const hidden = {
    ...healthyOn('D0A1'),
    field_report_id: 31,
    field_report_type: 'decommissioned',
    field_report_hidden: true,
  };
  const shown = { ...healthyOn('D0A2'), field_report_id: 32, field_report_type: 'decommissioned' };
  assert.equal(isHiddenFromMap(hidden), true);
  assert.equal(isHiddenFromMap(shown), false);
  assert.equal(
    isHiddenFromMap({ field_report_hidden: true }),
    false,
    'no open report, nothing to hide',
  );
  const counts = countStateDimensions([hidden, shown, healthyOn('F606')], { at: NOW });
  assert.equal(counts.total, 2, 'not in Registered');
  assert.equal(
    counts.operating.ON +
      counts.operating.OFF +
      counts.operating.LIFECYCLE +
      counts.operating.UNKNOWN,
    counts.total,
  );
  assert.equal(counts.lifecycle.DECOMMISSIONED, 2, 'both still listed under Decommissioned');
  assert.equal(counts.hiddenFromMap, 1);
});

// Node degraded (user, 27 Oct): the node reports a failed command while the
// lamp did what it was told (R21 / R22). Its own warning row, not Node fault.
test('a Node degraded lantern is counted and filtered on its own row', () => {
  at();
  const devices = [
    ruleFault('7D68', 'R21', 'node_fault', 'NODE_FAULT', 'NODE_FAULT', { pwr: 192.8 }),
    ruleFault('7D6A', 'R22', 'node_fault', 'NODE_FAULT', 'NODE_FAULT', {
      effective_command: 'OFF',
      pwr: 4.6,
    }),
    ruleFault('6B73', 'R17', 'node_fault', 'NODE_FAULT', 'NODE_FAULT'),
  ];
  assert.equal(getDeviceFault(devices[0], NOW), 'NODE_DEGRADED');
  assert.equal(getDeviceFault(devices[1], NOW), 'NODE_DEGRADED');
  assert.equal(getDeviceFault(devices[2], NOW), 'LANTERN');
  const counts = countStateDimensions(devices, { at: NOW });
  assert.deepEqual(counts.device, { LANTERN: 1, NODE: 0, NODE_DEGRADED: 2 });
  const shown = (token) =>
    devices.filter((device) => matchesStateFilter(device, token, NOW)).length;
  assert.equal(shown(STATE_FILTER.DEVICE_NODE_DEGRADED), 2);
  assert.equal(shown(STATE_FILTER.DEVICE_NODE), 0);
});

// User rule 6 Nov 2026: Node fault holds only what an operator reports by hand
// from the Field report tab, and every Device faults / Site issues row can be
// reported so. The report wins its section, keeps the lantern in service and
// counts whether or not the lantern still reports.
test('an issue reported by hand counts in its row, in service, one row per section', () => {
  at();
  const r17 = ruleFault('6B73', 'R17', 'node_fault', 'NODE_FAULT', 'NODE_FAULT');
  const reportedNode = { ...r17, field_issue_type: 'node_fault', field_issue_report_id: 9 };
  assert.equal(getDeviceFault(r17, NOW), 'LANTERN', 'detected: the lantern');
  assert.equal(getDeviceFault(reportedNode, NOW), 'NODE', 'reported: Node fault');
  assert.equal(getOperatingState(reportedNode, NOW), getOperatingState(r17, NOW), 'in service');

  // A silent lantern with a report still counts.
  const silent = {
    node_id: 'SIL1',
    identity_key: 'SIL1',
    last_seen: '2026-10-01T00:00:00.000Z',
    field_issue_type: 'late_power_on',
  };
  assert.equal(getSiteCondition(silent, NOW), 'LATE_POWER_ON');
  assert.equal(getDeviceFault(silent, NOW), null);

  // A site report leaves the detected device fault alone.
  const under = { ...r17, field_issue_type: 'under_voltage' };
  assert.equal(getDeviceFault(under, NOW), 'LANTERN');
  assert.equal(getSiteCondition(under, NOW), 'UNDER_VOLTAGE');

  // Out of service wins: no fault, no site issue.
  const out = { ...reportedNode, field_report_id: 3, field_report_type: 'accident' };
  assert.equal(getDeviceFault(out, NOW), null);

  const group = {
    ...silent,
    node_id: 'GRP1',
    identity_key: 'GRP1',
    field_issue_type: 'group_power_loss',
  };
  const counts = countStateDimensions([r17, reportedNode, silent, under, group], { at: NOW });
  assert.deepEqual(counts.device, { LANTERN: 2, NODE: 1, NODE_DEGRADED: 0 });
  assert.equal(counts.site.LATE_POWER_ON, 1);
  assert.equal(counts.site.UNDER_VOLTAGE, 1);
  assert.equal(counts.site.GROUP_POWER_LOSS, 1);
  assert.equal(counts.blackoutGroups, 1, 'a reported group power loss is a group of its own');
  assert.equal(
    [r17, reportedNode, silent, under, group].filter((device) =>
      matchesStateFilter(device, STATE_FILTER.DEVICE_NODE, NOW),
    ).length,
    1,
  );
  assert.equal(hasReportedFault(reportedNode), true);
  assert.equal(hasReportedFault(silent), false, 'late power ON is a warning, not a fault');
  assert.equal(lifecycleOfReport({ id: 1, problem_type: 'node_fault' }), null);
  assert.equal(lifecycleOfReport({ id: 2, problem_type: 'accident' }), 'ACCIDENT');
});
