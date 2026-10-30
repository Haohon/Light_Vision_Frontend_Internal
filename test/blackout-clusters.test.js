import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clusterBlackoutRows,
  clusterDarkMinutes,
  clusterStartClock,
  clusterStreetSummary,
  getBlackoutClusters,
} from '../src/features/map/blackoutClusters.js';
import { isDeviceInGroup } from '../src/features/map/lanternIdentity.js';

// The 2 Oct case as the API sends it (summary.blackout_groups).
const cluster = {
  id: 'BG-S3_GW_01-20261002-0559',
  name: 'SP_JRB + SP_SJRB',
  parlimen: 'Parlimen Seputeh',
  gateway: 's3-gw-01',
  member_count: 9,
  member_ids: ['8F52', '8F53', '8F54', '8F58', '8F59', '8E9C', '8E9D', '8EA6', '8EA7'],
  streets: [
    { group_id: 'SP_JRB', count: 5 },
    { group_id: 'SP_SJRB', count: 4 },
  ],
  started_at: '2026-10-01T21:59:48.000Z',
  center: { lat: 3.0686, lon: 101.6927 },
  recurring_days: 9,
};

test('one group, counted once, whose row counts its lanterns', () => {
  const rows = clusterBlackoutRows(getBlackoutClusters({ blackout_groups: [cluster] }));
  assert.equal(rows.length, 1, 'the badge counts groups');
  const [row] = rows;
  assert.equal(row.kind, 'cluster');
  assert.equal(row.name, cluster.id, 'selected by its id');
  assert.equal(row.label, 'SP_JRB + SP_SJRB');
  assert.equal(row.memberCount, 9, 'the row counts lanterns');
  assert.deepEqual(row.center, { lat: 3.0686, lng: 101.6927 });
  assert.equal(clusterStartClock(row), '05:59');
  assert.equal(clusterDarkMinutes(row, Date.parse('2026-10-01T22:30:48.000Z')), 31);
  assert.equal(clusterStreetSummary(row), '5 on SP_JRB · 4 on SP_SJRB');
});

test('a group shows only in its own parliament', () => {
  assert.equal(clusterBlackoutRows([cluster], 'Parlimen Seputeh').length, 1);
  assert.equal(clusterBlackoutRows([cluster], 'Parlimen Batu').length, 0);
});

test('a lantern in the group matches the group id like a street name, and keeps its street', () => {
  const lantern = { node_id: '8F52', group_id: 'SP_JRB', blackout_cluster_id: cluster.id };
  assert.equal(isDeviceInGroup(lantern, cluster.id), true);
  assert.equal(isDeviceInGroup(lantern, 'SP_JRB'), true);
  assert.equal(
    isDeviceInGroup({ node_id: '8F3E', group_id: 'SP_JRB' }, cluster.id),
    false,
    'its lit neighbour',
  );
});

test('"repeats daily" counts today, with "+" when the look-back ran out first', async () => {
  const { clusterRepeatLabel } = await import('../src/features/map/blackoutClusters.js');
  const [capped] = clusterBlackoutRows([
    { ...cluster, recurring_days: 14, recurring_lookback_days: 14 },
  ]);
  assert.equal(clusterRepeatLabel(capped), 'repeats daily at 05:59 (15+ days)');
  const [short] = clusterBlackoutRows([
    { ...cluster, recurring_days: 2, recurring_lookback_days: 14 },
  ]);
  assert.equal(clusterRepeatLabel(short), 'repeats daily at 05:59 (3 days)');
  const [first] = clusterBlackoutRows([{ ...cluster, recurring_days: 0 }]);
  assert.equal(clusterRepeatLabel(first), null);
});

test('a group across two gateways, with silent members, says so', async () => {
  const { clusterEvidenceLabel, clusterGatewayLabel } = await import(
    '../src/features/map/blackoutClusters.js'
  );
  const [row] = clusterBlackoutRows([
    {
      ...cluster,
      gateways: ['s3-gw-01', 's3-gw-55'],
      member_count: 9,
      confirmed_count: 6,
      silent_count: 3,
    },
  ]);
  assert.equal(clusterGatewayLabel(row), 'gateways s3-gw-01 + s3-gw-55');
  assert.equal(clusterEvidenceLabel(row), '6 confirmed · 3 silent since 05:59');
  const [allE2] = clusterBlackoutRows([cluster]);
  assert.equal(clusterGatewayLabel(allE2), 'gateway s3-gw-01', 'an older group with one gateway');
  assert.equal(clusterEvidenceLabel(allE2), null, 'every member sent E2');
});
