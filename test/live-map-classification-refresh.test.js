import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMapDetailOverviewQueryKey,
  getMapDetailOverviewRefreshInterval,
  LIVE_MAP_OVERVIEW_PARAMS,
  MAP_SCOPED_DETAIL_REFRESH_MS,
  matchesMapDetailClassificationScope,
} from '../src/features/map/liveMapOverviewQuery.js';
import { queryKeys } from '../src/query/queryKeys.js';

test('a classification update invalidates only detail snapshots containing its parliament', () => {
  const bandarTunRazak = buildMapDetailOverviewQueryKey('Parlimen Bandar Tun Razak');
  const bukitBintang = buildMapDetailOverviewQueryKey('Parlimen Bukit Bintang');
  const globalDetail = buildMapDetailOverviewQueryKey();
  const update = { parlimen: 'parlimen bandar tun razak', node_id: 'A2B8' };

  assert.equal(matchesMapDetailClassificationScope(bandarTunRazak, update), true);
  assert.equal(matchesMapDetailClassificationScope(bukitBintang, update), false);
  assert.equal(matchesMapDetailClassificationScope(globalDetail, update), true);
});

test('an update without scope safely invalidates all detail snapshots, not the issue feed', () => {
  assert.equal(matchesMapDetailClassificationScope(
    buildMapDetailOverviewQueryKey('Parlimen Batu'),
    {}
  ), true);
  assert.equal(matchesMapDetailClassificationScope(
    queryKeys.analytics.overview(LIVE_MAP_OVERVIEW_PARAMS),
    {}
  ), false);
});

test('only parliament-scoped detail views use the 30-second polling fallback', () => {
  assert.equal(
    getMapDetailOverviewRefreshInterval('Parlimen Bandar Tun Razak'),
    MAP_SCOPED_DETAIL_REFRESH_MS
  );
  assert.equal(getMapDetailOverviewRefreshInterval(), false);
  assert.equal(getMapDetailOverviewRefreshInterval('  '), false);
});

test('fault issue states include all 8 active categories for 3D pillar presentation', async () => {
  const { FAULT_ISSUE_STATES, ISSUE_AREA_TYPE_FILTERS } = await import('../src/features/map/mapConstants.js');
  const expectedFaultStates = [
    'CRITICAL',
    'LANTERN_FAULT',
    'SUPPLY_FAULT',
    'DAY_BURNER',
    'NODE_FAULT',
    'SENSOR_FAULT',
    'BLACKOUT',
    'ASSET_FAULT',
  ];
  assert.deepEqual([...FAULT_ISSUE_STATES].sort(), [...expectedFaultStates].sort());
  const filterStates = ISSUE_AREA_TYPE_FILTERS
    .map((filter) => filter.state)
    .filter(Boolean);
  assert.deepEqual([...filterStates].sort(), [...expectedFaultStates].sort());
});

