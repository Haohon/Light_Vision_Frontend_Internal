import assert from 'node:assert/strict';
import test from 'node:test';

import {
  controlOf,
  controlTargetAt,
  describeDefaultProfile,
  getControlProfiles,
  nextControlChangeMs,
  setControlProfiles,
} from '../src/features/map/controlProfile.js';
import {
  countStateDimensions,
  matchesStateFilter,
  STATE_FILTER,
} from '../src/features/map/stateDimensions.js';

// The Control Profile section (user spec 2026-10-20): every lantern on P0.
const myt = (iso) => Date.parse(`${iso}+08:00`);
const P0 = getControlProfiles().profiles[0];

test('P0: OFF in the day, DIM 19:00-19:05, ON through the night', () => {
  assert.equal(controlTargetAt(P0, myt('2026-10-20T18:59:00')).target, 'OFF');
  assert.equal(controlTargetAt(P0, myt('2026-10-20T19:00:00')).target, 'DIM');
  assert.equal(controlTargetAt(P0, myt('2026-10-20T19:05:00')).target, 'ON');
  assert.equal(controlTargetAt(P0, myt('2026-10-21T03:00:00')).target, 'ON');
  assert.equal(controlTargetAt(P0, myt('2026-10-21T07:00:00')).target, 'OFF');
});

test('the next change and the line under the title', () => {
  assert.equal(nextControlChangeMs(P0, myt('2026-10-20T12:00:00')), myt('2026-10-20T19:00:00'));
  assert.equal(nextControlChangeMs(P0, myt('2026-10-20T19:02:00')), myt('2026-10-20T19:05:00'));
  assert.equal(nextControlChangeMs(P0, myt('2026-10-20T22:00:00')), myt('2026-10-21T07:00:00'));
  assert.equal(
    describeDefaultProfile(myt('2026-10-20T22:00:00')),
    'P0 · ON 100% since 19:05 · next: OFF at 07:00',
  );
  assert.equal(
    describeDefaultProfile(myt('2026-10-21T02:00:00')),
    'P0 · ON 100% since 19:05 · next: OFF at 07:00',
  );
  assert.equal(
    describeDefaultProfile(myt('2026-10-20T19:02:00')),
    'P0 · DIM 50% since 19:00 · next: ON 100% at 19:05',
  );
  assert.equal(
    describeDefaultProfile(myt('2026-10-20T12:00:00')),
    'P0 · OFF since 07:00 · next: DIM 50% at 19:00',
  );
});

test('a manual command counts as manual only when it differs from the timetable', () => {
  const night = myt('2026-10-20T22:00:00');
  assert.deepEqual(controlOf({ manual_command: 'OFF' }, night), {
    target: 'OFF',
    source: 'MANUAL',
  });
  assert.deepEqual(controlOf({ manual_command: 'ON' }, night), {
    target: 'ON',
    source: 'TIMETABLE',
  });
  assert.deepEqual(controlOf({}, night), { target: 'ON', source: 'TIMETABLE' });
});

test('inheritance: lantern, then group, then the default', () => {
  const late = { ...P0, t_on: { h: 20, m: 0, d: 100 }, t1: { en: false, h: 20, m: 5, d: 100 } };
  setControlProfiles({
    ...getControlProfiles(),
    group_overrides: { SP_JDBK: { index: 1, profile: late } },
  });
  try {
    const at = myt('2026-10-20T19:30:00');
    assert.equal(controlOf({ group_id: 'sp_jdbk' }, at).target, 'OFF');
    assert.equal(controlOf({ group_id: 'OTHER' }, at).target, 'ON');
  } finally {
    setControlProfiles(null);
  }
});

test('the rows count and filter the same set; out of service is left out', () => {
  const at = myt('2026-10-20T22:00:00');
  const devices = [
    { node_id: 'A' },
    { node_id: 'B', manual_command: 'OFF' },
    { node_id: 'C', field_report_id: 3, field_report_type: 'project' },
  ];
  const counts = countStateDimensions(devices, { at });
  assert.deepEqual(counts.control, { ON: 1, DIM: 0, OFF: 1, TIMETABLE: 1, MANUAL: 1 });
  for (const [token, key] of [
    [STATE_FILTER.CONTROL_ON, 'ON'],
    [STATE_FILTER.CONTROL_OFF, 'OFF'],
    [STATE_FILTER.CONTROL_DIM, 'DIM'],
    [STATE_FILTER.CONTROL_TIMETABLE, 'TIMETABLE'],
    [STATE_FILTER.CONTROL_MANUAL, 'MANUAL'],
  ]) {
    assert.equal(
      devices.filter((device) => matchesStateFilter(device, token, at)).length,
      counts.control[key],
      token,
    );
  }
});
