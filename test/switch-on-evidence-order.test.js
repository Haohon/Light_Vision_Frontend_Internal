import assert from 'node:assert/strict';
import test from 'node:test';

import {
  countWithReadings,
  sortSwitchOnEvidence,
  switchOnRank,
} from '../src/features/statistics/switchOnEvidence.js';

const row = (id, status, extra = {}) => ({
  lantern_id: id,
  turn_on_status: status,
  heartbeat_count: 20,
  ...extra,
});

test('switch-on problems first, lanterns with no readings last', () => {
  const rows = [
    row('A', 'no_data', { heartbeat_count: 0 }),
    row('B', 'on_time', { turn_on_delay_minutes: 12 }),
    row('C', 'never_on'),
    row('D', 'late_on', { turn_on_delay_minutes: 150 }),
    row('E', 'on_time', { early_off_at: '2026-10-02T21:59:48.000Z' }),
    row('F', 'late_on', { turn_on_delay_minutes: 300 }),
  ];
  assert.deepEqual(
    sortSwitchOnEvidence(rows).map((r) => r.lantern_id),
    ['F', 'D', 'C', 'E', 'B', 'A'],
  );
});

test('an early off lifts an on-time lantern, never a late or dark one', () => {
  assert.equal(switchOnRank(row('E', 'on_time', { early_off_at: '2026-10-02T21:59:48Z' })), 2);
  assert.equal(switchOnRank(row('D', 'late_on', { early_off_at: '2026-10-02T21:59:48Z' })), 0);
  assert.equal(switchOnRank({}), 4, 'no status is no data');
});

test('the sort is cached per list and leaves the original order alone', () => {
  const rows = [row('B', 'on_time'), row('C', 'never_on')];
  const first = sortSwitchOnEvidence(rows);
  assert.equal(sortSwitchOnEvidence(rows), first);
  assert.deepEqual(
    rows.map((r) => r.lantern_id),
    ['B', 'C'],
  );
  assert.equal(countWithReadings([row('A', 'no_data', { heartbeat_count: 0 }), ...rows]), 2);
});

test('the table keeps only lanterns that were late, never on, or off early', async () => {
  const { switchOnProblemRows, switchOnProblems } = await import(
    '../src/features/statistics/switchOnEvidence.js'
  );
  const rows = [
    row('A', 'on_time'),
    row('B', 'no_data', { heartbeat_count: 0 }),
    row('C', 'never_on', {
      early_off_status: 'early_off',
      early_off_at: '2026-10-05T11:00:08.000Z',
    }),
    row('D', 'late_on', { turn_on_delay_minutes: 690 }),
    row('E', 'on_time', {
      early_off_status: 'early_off',
      early_off_at: '2026-10-05T22:57:13.000Z',
    }),
    row('F', 'never_on'),
  ];
  assert.deepEqual(
    switchOnProblemRows(rows).map((r) => r.lantern_id),
    ['D', 'C', 'F', 'E'],
  );
  assert.deepEqual(
    switchOnProblems(rows[2]),
    ['never_on', 'early_off'],
    'an RND unit: dark all night and out at 05:00',
  );
  assert.deepEqual(switchOnProblems(rows[0]), []);
});

test('an early off that began before 05:00 reads as still out, not as a 19:00 cut', async () => {
  const { isStandingEarlyOff } = await import('../src/features/statistics/switchOnEvidence.js');
  assert.equal(isStandingEarlyOff({ early_off_at: '2026-10-05T11:00:08.000Z' }), true, '19:00 MYT');
  assert.equal(
    isStandingEarlyOff({ early_off_at: '2026-10-05T22:57:13.000Z' }),
    false,
    '06:57 MYT',
  );
  assert.equal(isStandingEarlyOff({}), false);
});
