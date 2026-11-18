import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  getHistoricalPointFaultCount,
  getHistoricalTrendPoint,
  getHistoricalPointNewlyConfirmedCount,
} from '../src/features/map/historicalNight.js';
import { readMapViewSource } from './helpers/mapViewSource.js';

/*
| The Historical panel carries two measures that are NOT interchangeable, and
| it used to present one while the map showed the other.
|
|   STANDING  lanterns faulted AT the reviewed hour -- what the map draws and
|             the trend plots. 10 Sep 2026 18:00: 4,126.
|   STARTED   unique lanterns whose fault BEGAN in the 24h window, each counted
|             once at its starting hour. 10 Sep 2026: 2,006.
|
| Most faults standing at any hour began before the window, so STARTED is
| routinely far smaller. Showing it as the headline put 2,006 directly above a
| map of 4,126, and the per-type filter list built from the same summary
| disagreed with the map on every row.
|
| The fixtures below are the real 2026-09-10 API response, trimmed.
*/

// GET /analytics/historical-issue-trend?date=2026-09-10 -> trend[hour=18]
const HOUR_18_STANDING = {
  hour: 18,
  time: '18:00',
  critical: 28,
  blackout: 0,
  supply_fault: 37,
  lantern_fault: 4056,
  day_burner: 0,
  sensor_fault: 4,
  node_fault: 1,
  asset_fault: 0,
  all_faults: 4126,
  total: 4126,
  newly_confirmed: 0,
  newly_confirmed_counts: {
    critical: 0,
    blackout: 0,
    supply_fault: 0,
    lantern_fault: 0,
    day_burner: 0,
    sensor_fault: 0,
    node_fault: 0,
    asset_fault: 0,
    all_faults: 0,
  },
};

// ...and the same response's `summary`, which is summary_semantics
// 'hourly_discrete_confirmed_outcomes'.
const DAY_SUMMARY = {
  critical: 5,
  blackout: 0,
  supply_fault: 44,
  lantern_fault: 1948,
  day_burner: 0,
  sensor_fault: 9,
  node_fault: 0,
  asset_fault: 0,
  all_faults: 2006,
};

test('the two measures genuinely differ, and standing is the larger one', () => {
  assert.equal(getHistoricalPointFaultCount(HOUR_18_STANDING, 'ALL_FAULTS'), 4126);
  assert.equal(getHistoricalPointFaultCount(DAY_SUMMARY, 'ALL_FAULTS'), 2006);

  // Not a rounding quibble: they disagree on the direction of individual
  // types too, which is why one cannot be presented as a summary of the other.
  assert.equal(getHistoricalPointFaultCount(HOUR_18_STANDING, 'CRITICAL'), 28);
  assert.equal(getHistoricalPointFaultCount(DAY_SUMMARY, 'CRITICAL'), 5);
  assert.equal(getHistoricalPointFaultCount(HOUR_18_STANDING, 'NODE_FAULT'), 1);
  assert.equal(getHistoricalPointFaultCount(DAY_SUMMARY, 'NODE_FAULT'), 0);
  assert.equal(getHistoricalPointFaultCount(HOUR_18_STANDING, 'SUPPLY_FAULT'), 37);
  assert.equal(getHistoricalPointFaultCount(DAY_SUMMARY, 'SUPPLY_FAULT'), 44);
});

test('nothing standing at 18:00 started in that hour, which is why the day total is smaller', () => {
  // Every one of the 4,126 began before the window opened. A day total that
  // counts only what started inside it can never describe this map.
  assert.equal(getHistoricalPointNewlyConfirmedCount(HOUR_18_STANDING, 'ALL_FAULTS'), 0);
  assert.ok(
    getHistoricalPointFaultCount(DAY_SUMMARY, 'ALL_FAULTS') <
      getHistoricalPointFaultCount(HOUR_18_STANDING, 'ALL_FAULTS'),
    'the day total is smaller than a single hour of standing faults',
  );
});

test('the hour point is selected by hour, not by position in the array', () => {
  // The array runs 07:00..23:00 then 00:00..06:00, so index order is not
  // window order and a positional lookup silently reads a different hour.
  const trend = [{ hour: 7, all_faults: 4615 }, HOUR_18_STANDING, { hour: 6, all_faults: 2034 }];
  assert.equal(getHistoricalTrendPoint(trend, 18)?.all_faults, 4126);
  assert.equal(getHistoricalTrendPoint(trend, 7)?.all_faults, 4615);
});

/*
| The panel wiring. Asserted against the source in the style of the other
| map-panel tests: these are one-line expression swaps whose regression is
| silent -- the numbers simply go back to describing a different measure.
*/
const panel = readFileSync(
  new URL('../src/components/map/HistoricalCoverageNavigator.jsx', import.meta.url),
  'utf8',
);
const mapView = readMapViewSource();

// The Historical request parameters moved out of MapView (26 Oct).
const historicalMode = readFileSync(
  new URL('../src/features/map/hooks/useHistoricalMode.js', import.meta.url),
  'utf8',
);

const historicalMapData = readFileSync(
  new URL('../src/features/map/hooks/useHistoricalMapData.js', import.meta.url),
  'utf8',
);

test('historical requests use the V2 replay, not raw telemetry heuristics', () => {
  assert.doesNotMatch(mapView, /snapshot: 'telemetry'/);
  assert.doesNotMatch(historicalMode, /snapshot: 'telemetry'/);
  assert.match(historicalMode, /persisted V2 rule-engine replay/);
});

test('the right panel is the live panel, its rows counted from the hour (user spec 2026-10-20)', () => {
  // The fault-type list went with the old layout: the hex bars stand for all
  // faults, and the live panel's sections count the reviewed hour.
  assert.doesNotMatch(panel, /HISTORICAL_FAULT_OPTIONS/);
  assert.match(panel, /const selectedFaultType = ALL_FAULTS\.key/);
  assert.match(mapView, /\{isHistoricalMode && \(\s*<MapDataPanel/);
  assert.match(mapView, /stateCounts=\{historicalArea\.counts\}/);
  // Its rows filter everywhere (user, 20 Oct): a picked row raises bars of
  // its own lanterns, or narrows an area's lantern view.
  assert.match(mapView, /setSelectedMapStatuses=\{setHistoricalMapStatuses\}/);
  assert.match(
    historicalMapData,
    /if \(historicalMapStatuses\.length\) \{\s*if \(!historicalArea\.matches\) return emptyFeatureCollection;/,
  );
  // The chart below follows the picked row (user, 20 Oct), on its street.
  // Stacked rows plot the fault / issue row alone (user, 17 Nov 2026).
  assert.match(mapView, /rowTokens=\{historicalTrendTokens\}/);
  assert.match(mapView, /groupName=\{selectedParliamentData \? selectedHistoricalGroup : null\}/);
  assert.match(panel, /useHistoricalRowSeries\(/);
  assert.match(panel, /chartDataKey=\{forRow \? 'value' : 'all_faults'\}/);
});

test('the headline is the fresh-heartbeat figure', () => {
  assert.match(panel, /const detectedCount = Math\.max\(/);
  assert.match(panel, /detectedCount\.toLocaleString\('en-MY'\)/);
  assert.match(panel, /V2 heartbeat issues/i);
});

test('a fresh-heartbeat headline is compared against the same hour', () => {
  assert.match(panel, /const previousDetectedCount = previousHourPoint/);
  assert.match(panel, /getHistoricalTrendPoint\(previousTrendData, historicalHour\)/);
  assert.doesNotMatch(panel, /previousSummary|summary \|\| latestNonFuturePoint/);
});

test('hourLabel is declared before dailyChange reads it', () => {
  // A component-body const used above its declaration is a render-time crash
  // and a blank map, which lint here does not catch.
  assert.ok(
    panel.indexOf('const hourLabel =') < panel.indexOf('const dailyChange ='),
    'hourLabel must be declared above dailyChange',
  );
});
