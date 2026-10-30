import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistoricalGroupHierarchy,
  matchesHistoricalFaultType,
} from '../src/features/map/historicalHierarchy.js';

// The 06:00 hour of 8 Oct, cut down: two S_JKL lanterns in a blackout group,
// one power loss of its own, one lamp fault.
const feature = (id, status, extra = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [101.69, 3.07] },
  properties: {
    id,
    status,
    state: status,
    parlimen: 'Parlimen Seputeh',
    group_id: extra.group_id || 'S_JKL',
    ...extra,
  },
});
const hour = [
  feature('D12C', 'CRITICAL', { blackout_group_id: 'BLK-97217' }),
  feature('D177', 'CRITICAL', { blackout_group_id: 'BLK-97217' }),
  feature('BED8', 'CRITICAL', { group_id: 'SP_JRB' }),
  feature('BF0B', 'LANTERN_FAULT', { group_id: 'SP_JRB' }),
];

test('a blackout group lantern stays a Critical Fault', () => {
  const critical = hour.filter((f) => matchesHistoricalFaultType(f.properties, 'CRITICAL'));
  assert.deepEqual(
    critical.map((f) => f.properties.id),
    ['D12C', 'D177', 'BED8'],
  );
  assert.equal(
    hour.filter((f) => matchesHistoricalFaultType(f.properties, 'ALL_FAULTS')).length,
    4,
  );
});

test('picking Blackout shows the critical faults inside the groups', () => {
  const blackout = hour.filter((f) => matchesHistoricalFaultType(f.properties, 'BLACKOUT'));
  assert.deepEqual(
    blackout.map((f) => f.properties.id),
    ['D12C', 'D177'],
  );
  const { groups, totalIssues } = buildHistoricalGroupHierarchy(hour, {
    parliamentName: 'Seputeh',
    faultType: 'BLACKOUT',
  });
  assert.equal(totalIssues, 2);
  assert.deepEqual(
    groups.map((g) => [g.groupId, g.issues, g.states[0].state]),
    [['S_JKL', 2, 'CRITICAL']],
  );
});
