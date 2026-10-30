import test from 'node:test';
import assert from 'node:assert/strict';

import { getNightOutcomeBucket } from '../src/utils/parliamentUptime.js';

/*
| "How last night went" buckets a lantern by the API's live-map verdict for the
| night (nightStateDimensions) when the row carries one (user rule 2026-10-13).
*/

const stamped = (extra) => ({
  worst_state: 'normal',
  operating_state: 'ON',
  device_fault: null,
  site_condition: null,
  lifecycle: null,
  ...extra,
});

test('device faults and incident site issues are Faulty; low voltage and late power need checking', () => {
  assert.equal(
    getNightOutcomeBucket(stamped({ worst_state: 'node_fault', device_fault: 'NODE' })),
    'faulted',
    'a controller fault is a fault',
  );
  assert.equal(
    getNightOutcomeBucket(
      stamped({ worst_state: 'lantern_fault', device_fault: 'LANTERN', operating_state: 'OFF' }),
    ),
    'faulted',
  );
  assert.equal(
    getNightOutcomeBucket(stamped({ worst_state: 'critical', site_condition: 'GROUP_POWER_LOSS' })),
    'faulted',
  );
  assert.equal(
    getNightOutcomeBucket(stamped({ worst_state: 'supply_fault', site_condition: 'OVER_VOLTAGE' })),
    'faulted',
  );
  assert.equal(
    getNightOutcomeBucket(stamped({ worst_state: 'warning', site_condition: 'UNDER_VOLTAGE' })),
    'warning',
  );
  assert.equal(getNightOutcomeBucket(stamped({ site_condition: 'LATE_POWER_ON' })), 'warning');
  assert.equal(getNightOutcomeBucket(stamped({})), 'healthy');
  assert.equal(
    getNightOutcomeBucket(stamped({ worst_state: 'no_data', operating_state: 'UNKNOWN' })),
    'silent',
  );
  assert.equal(
    getNightOutcomeBucket(stamped({ worst_state: 'lantern_fault', lifecycle: 'PROJECT' })),
    'other',
    'out of service',
  );
});

test('an unstamped row still counts node, day-burner and blackout nights as faults, not unknown', () => {
  for (const state of [
    'node_fault',
    'day_burner',
    'asset_fault',
    'blackout',
    'lantern_fault',
    'critical',
  ]) {
    assert.equal(getNightOutcomeBucket({ worst_state: state }), 'faulted', state);
  }
  assert.equal(getNightOutcomeBucket('no_data'), 'silent', 'a bare worst_state still works');
});
