import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMapDetailOverviewQueryKey,
  getMapDetailOverviewRefreshInterval,
  LIVE_MAP_OVERVIEW_PARAMS,
  MAP_SCOPED_DETAIL_REFRESH_MS,
  MAP_UNSCOPED_DETAIL_REFRESH_MS,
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
  assert.equal(
    matchesMapDetailClassificationScope(buildMapDetailOverviewQueryKey('Parlimen Batu'), {}),
    true,
  );
  assert.equal(
    matchesMapDetailClassificationScope(queryKeys.analytics.overview(LIVE_MAP_OVERVIEW_PARAMS), {}),
    false,
  );
});

test('both detail views poll, the scoped one never slower than the city-wide safety net', () => {
  // The unscoped fetch used to return `false` -- no poll at all -- and leaned
  // entirely on the realtime socket push, which defers while the tab is
  // hidden. A dropped event left city-wide fault status stale indefinitely, so
  // it now carries a bounded safety-net poll of its own. A blank parliament
  // counts as unscoped. Both now poll once a minute, the server's own revision
  // cadence: polling the scoped view faster only re-downloads the same revision.
  assert.equal(
    getMapDetailOverviewRefreshInterval('Parlimen Bandar Tun Razak'),
    MAP_SCOPED_DETAIL_REFRESH_MS,
  );
  assert.equal(getMapDetailOverviewRefreshInterval(), MAP_UNSCOPED_DETAIL_REFRESH_MS);
  assert.equal(getMapDetailOverviewRefreshInterval('  '), MAP_UNSCOPED_DETAIL_REFRESH_MS);
  assert.ok(MAP_SCOPED_DETAIL_REFRESH_MS <= MAP_UNSCOPED_DETAIL_REFRESH_MS);
  assert.ok(MAP_UNSCOPED_DETAIL_REFRESH_MS > 0);
});

test('fault issue states cover all 8 active categories for 3D pillar presentation', async () => {
  const { FAULT_ISSUE_STATES } = await import('../src/features/map/mapConstants.js');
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
});

test('every fault state is either reachable from a filter or a declared diagnostic', async () => {
  const {
    FAULT_ISSUE_STATES,
    ISSUE_AREA_TYPE_FILTERS,
    LIVE_MAP_DIAGNOSTIC_STATES,
    LIVE_HEX_COLUMN_STATES,
  } = await import('../src/features/map/mapConstants.js');

  // The filters are a dispatch grouping, not the classification: the site's
  // own infrastructure faults collapse into one Site issue row, so a filter's
  // `states` is what it counts and `state` is only its representative. This
  // used to assert one filter per fault state, which the grouping broke.
  const filtered = new Set(
    ISSUE_AREA_TYPE_FILTERS.flatMap(
      (filter) => filter.states || (filter.state ? [filter.state] : []),
    ),
  );
  const diagnostics = new Set(LIVE_MAP_DIAGNOSTIC_STATES);

  // What still has to hold: nothing a lantern can be classified as quietly
  // falls out of the live map. Every fault state is either reachable from a
  // filter or explicitly declared a diagnostic the map does not dispatch on.
  const unreachable = FAULT_ISSUE_STATES.filter(
    (state) => !filtered.has(state) && !diagnostics.has(state),
  );
  assert.deepEqual(unreachable, []);

  // And the reverse: no filter counts a state that is not a fault at all.
  assert.deepEqual(
    [...filtered].filter((state) => !FAULT_ISSUE_STATES.includes(state)),
    [],
  );
  // Diagnostics stay out of the filters rather than being silently counted.
  assert.deepEqual(
    [...diagnostics].filter((state) => filtered.has(state)),
    [],
  );

  // A grouped filter's representative must be one its own set contains, or the
  // hex column it selects would not be the column it counts.
  ISSUE_AREA_TYPE_FILTERS.filter((filter) => filter.states).forEach((filter) =>
    assert.ok(
      filter.states.includes(filter.state),
      `${filter.key} represents ${filter.state}, which it does not count`,
    ),
  );
  const siteIssue = ISSUE_AREA_TYPE_FILTERS.find((filter) => filter.key === 'siteIssue');
  assert.ok(LIVE_HEX_COLUMN_STATES.includes(siteIssue.state));
});
