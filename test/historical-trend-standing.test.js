import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import {
  getHistoricalPointFaultCount,
  getHistoricalPointNewlyConfirmedCount,
  HISTORICAL_COUNT_SEMANTICS,
} from '../src/features/map/historicalNight.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// The API's analytics controller and, since its split on 30 Oct 2026, the
// feature modules in analytics/ beside it, as one text.
const readApiController = (path) => {
  const dir = path.replace(/[^/]*$/, 'analytics/');
  let modules = [];
  try {
    modules = readdirSync(dir)
      .filter((name) => name.endsWith('.js'))
      .sort()
      .map((name) => `${dir}${name}`);
  } catch {
    modules = [];
  }
  return [path, ...modules].map((file) => readFileSync(file, 'utf8')).join('\n');
};

/*
| The trend chart plots the same measure the hourly map draws.
|
| It used to plot discrete confirmed outcomes -- each lantern once per day, at
| the hour its outcome was attributed to -- while the hour tile beside it
| reported the faults standing at that hour. At 09 Sep 2026 18:00 that put 6
| on the chart next to 5,141 on the tile, for the same hour, which reads as a
| contradiction rather than as two measures.
|
| The API returns both per hour: `all_faults` is the standing figure the chart
| plots, `newly_confirmed` the discrete one the day headline sums.
*/

// One hour of the shape /historical-issue-trend returns.
const hourPoint = {
  hour: 18,
  time: '18:00',
  critical: 21,
  blackout: 0,
  supply_fault: 797,
  lantern_fault: 4326,
  day_burner: 0,
  sensor_fault: 1,
  node_fault: 0,
  asset_fault: 0,
  all_faults: 5145,
  total: 5145,
  newly_confirmed: 6,
  newly_confirmed_counts: {
    critical: 0,
    blackout: 0,
    supply_fault: 2,
    lantern_fault: 4,
    day_burner: 0,
    sensor_fault: 0,
    node_fault: 0,
    asset_fault: 0,
    all_faults: 6,
  },
};

test('the plotted value is the standing count, not the discrete one', () => {
  assert.equal(getHistoricalPointFaultCount(hourPoint, 'ALL_FAULTS'), 5145);
  assert.equal(getHistoricalPointFaultCount(hourPoint, 'LANTERN_FAULT'), 4326);
});

test('the discrete count stays available alongside it', () => {
  assert.equal(getHistoricalPointNewlyConfirmedCount(hourPoint, 'ALL_FAULTS'), 6);
  assert.equal(getHistoricalPointNewlyConfirmedCount(hourPoint, 'LANTERN_FAULT'), 4);
  assert.equal(getHistoricalPointNewlyConfirmedCount(hourPoint, 'DAY_BURNER'), 0);
});

test('a future hour reports no value rather than zero, on both measures', () => {
  const future = { hour: 5, time: '05:00', all_faults: null, total: null, newly_confirmed: null };
  assert.equal(getHistoricalPointFaultCount(future, 'ALL_FAULTS'), null);
  assert.equal(getHistoricalPointNewlyConfirmedCount(future, 'ALL_FAULTS'), null);
});

test('an older payload without the discrete field degrades to null, not to the standing value', () => {
  const legacy = { hour: 18, all_faults: 5145, total: 5145 };
  assert.equal(getHistoricalPointFaultCount(legacy, 'ALL_FAULTS'), 5145);
  assert.equal(getHistoricalPointNewlyConfirmedCount(legacy, 'ALL_FAULTS'), 0);
  assert.equal(getHistoricalPointNewlyConfirmedCount(legacy, 'LANTERN_FAULT'), null);
});

test('the panel names the V2 series for what it plots', () => {
  const navigator = read('src/components/map/HistoricalCoverageNavigator.jsx');
  assert.match(navigator, /V2 heartbeat issues \/ hour/);
  assert.doesNotMatch(navigator, /newly confirmed \/ hour/);
  assert.match(navigator, /Peak V2 heartbeat issues at/);
  // Both figures still reach the tiles, from their own accessors. Blackout's
  // series counts groups, so its tile is checked against the critical faults
  // inside them; every other type against its own count.
  assert.match(navigator, /detectedOnTrend=\{reviewedTrendCount\}/);
  assert.match(navigator, /blackout_lanterns \?\? null\)\s*: currentHourCount;/);

  const chart = read('src/components/map/HistoricalTrendChart.jsx');
  assert.match(chart, /:00 · V2 heartbeat issues/);
  assert.doesNotMatch(chart, /newly confirmed`/);

  const controls = read('src/components/map/HistoricalTimeControls.jsx');
  assert.match(controls, /persisted V2 classification/);
  assert.match(controls, /HISTORICAL_HEARTBEAT_HINT/);
});

test('the map and the trend series declare the same semantics', (t) => {
  // The two endpoints agree in words as well as in numbers; the map's
  // contract is the one the trend series adopted.
  assert.equal(
    HISTORICAL_COUNT_SEMANTICS.V2_STANDING_OR_ACTIVATED,
    'hourly_v2_standing_or_activated_faults',
  );

  // The API lives in a sibling checkout, which a frontend-only clone may not
  // have. Skip rather than fail there -- the assertion is a cross-repo guard,
  // not a property of this package.
  const apiController =
    process.env.S5_API_CONTROLLER ||
    '/opt/s5/source/s5_main_server/s5-api/src/controllers/analyticsController.js';
  let controller;
  try {
    controller = readApiController(apiController);
  } catch {
    return t.skip(`API source not available at ${apiController}`);
  }
  const trend = controller.slice(
    controller.indexOf('async function sendHistoricalV2IssueTrend'),
    controller.indexOf('export async function historicalIssueMap'),
  );
  assert.match(trend, /series_semantics: HISTORICAL_V2_MAP_COUNT_SEMANTICS/);
  assert.doesNotMatch(controller, /const useTelemetrySnapshot = String\(query\.snapshot/);
  assert.match(controller, /hourly_v2_standing_or_activated_faults/);
});

/*
| An hour is a state of the network, not the hour's new alarms.
|
| Both endpoints used to count ONLY the V2 ACTIVATED transitions stamped
| inside the reviewed hour. Two RND test lanterns latched R12 power loss at
| 16 Sep 2026 19:00:04 and kept reporting it every 15 minutes until 01:00:03,
| and the engine held them ACTIVE throughout -- yet 20:00 through 01:00 each
| reported 0 critical faults, because a standing fault re-confirmed by a
| heartbeat emits no new ACTIVATED event.
|
| The fix is additive on both paths: an hour keeps every activation it already
| counted, and adds the faults still standing at its close on lanterns that
| reported inside it. These assertions pin the two halves and the probe that
| keeps the second one honest, because their regression is silent -- the
| numbers simply go back to being the hour's new alarms.
*/
test('an hour counts faults still standing in it, not only the ones that started in it', (t) => {
  const apiController =
    process.env.S5_API_CONTROLLER ||
    '/opt/s5/source/s5_main_server/s5-api/src/controllers/analyticsController.js';
  let controller;
  try {
    controller = readApiController(apiController);
  } catch {
    return t.skip(`API source not available at ${apiController}`);
  }

  // The map's window: activated inside the hour, OR unresolved at its close.
  assert.match(controller, /coalesce\(e\.superseded_at, 'infinity'::timestamptz\) > :to/);
  // ...and the trend's, hour by hour, against the same intervals.
  assert.match(controller, /coalesce\(a\.superseded_at, 'infinity'::timestamptz\) > h\.h_end/);

  // A carried-in fault has to be backed by an observation from inside that
  // hour, probed on the reading's own clock -- the same axis the hour itself
  // is measured on, so "was it reporting during this hour" and "was it faulted
  // during this hour" cannot answer for different hours.
  assert.match(
    controller,
    /FROM canonical_node_observations o\s+WHERE o\.identity_key = e\.identity_key\s+AND o\.source_timestamp >= :from/,
  );
  assert.match(controller, /ON o\.source_timestamp >= h\.h_start/);

  // And the hour buckets themselves run on that clock rather than on ingest.
  assert.match(
    controller,
    /const HISTORICAL_V2_OBSERVED_AT = (["'])coalesce\(e\.source_timestamp, e\.occurred_at\)\1/,
  );

  // The day total is the union of the hours, so one lantern carrying one
  // fault through six hours is one lantern, not six.
  assert.match(controller, /summary_semantics: 'operation_day_unique_lantern_faults'/);
});
