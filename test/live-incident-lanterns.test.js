import assert from 'node:assert/strict';
import test from 'node:test';

import { faultIncidentLanterns, problemNameFor } from '../src/features/map/liveIncidentLanterns.js';

const lantern = (id, bucket, extra = {}) => ({
  id,
  bucket,
  group_id: 'SP_LP',
  parlimen: 'Parlimen Seputeh',
  ...extra,
});
const options = () => ({
  bucketOf: (device) => device.bucket,
  stateOf: (device) => device.state || 'LANTERN_FAULT',
  describe: (device) => ({
    key: device.id,
    id: device.id,
    group: device.group_id,
    parlimen: device.parlimen,
  }),
});

test('one row per lantern the Device faults and Site issues rows count, site issues first', () => {
  const rows = faultIncidentLanterns(
    [
      lantern('A1', 'LANTERN'),
      lantern('B1', 'NODE'),
      lantern('C1', 'UNDER_VOLTAGE'),
      lantern('D1', 'POWER_LOSS', { state: 'CRITICAL' }),
      lantern('E1', null),
      lantern('G1', 'GROUP_POWER_LOSS', { state: 'CRITICAL' }),
      lantern('H1', 'OVER_VOLTAGE', { state: 'SUPPLY_FAULT' }),
    ],
    options(),
  );
  assert.deepEqual(
    rows.map((row) => row.id),
    ['G1', 'D1', 'H1', 'A1', 'B1'],
  );
  assert.deepEqual(
    rows.map((row) => row.bucketLabel),
    ['Group power loss', 'Supply loss', 'Over-voltage', 'Lantern fault', 'Node fault'],
  );
  assert.ok(
    rows.every((row) => row.tone),
    'each row carries its colour',
  );
});

test('under-voltage is a warning on a lit lantern, not an incident', () => {
  assert.equal(faultIncidentLanterns([lantern('C1', 'UNDER_VOLTAGE')], options()).length, 0);
});

test('the same lantern twice is one row', () => {
  const rows = faultIncidentLanterns(
    [lantern('A1', 'LANTERN'), lantern('A1', 'LANTERN')],
    options(),
  );
  assert.equal(rows.length, 1);
});

test('the problem is named in plain words, from the rule only when it explains the state', () => {
  assert.equal(problemNameFor({ active_rule_id: 'R08' }, 'LANTERN_FAULT'), 'Lamp not lighting');
  // R18 is the controller's (user, 22 Oct: one meaning per rule).
  assert.equal(problemNameFor({ active_rule_id: 'R18' }, 'NODE_FAULT'), "Light won't switch off");
  assert.equal(problemNameFor({ active_rule_id: 'R12' }, 'CRITICAL'), 'No power');
  // A stale lantern keeps its last rule id; it does not name a different fault.
  assert.equal(problemNameFor({ active_rule_id: 'R06' }, 'CRITICAL'), 'No power');
  assert.equal(problemNameFor({}, 'BLACKOUT'), 'Area blackout');
  assert.equal(problemNameFor({}, 'DAY_BURNER'), 'Light on during the day');
});
