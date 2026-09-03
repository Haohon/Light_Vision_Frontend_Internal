import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HISTORICAL_ISSUE_CACHE_VERSION,
  HISTORICAL_NIGHT_HOURS,
  getHistoricalNightHourAtIndex,
  getHistoricalNightHourIndex,
  getHistoricalPointFaultCount,
  getHistoricalTrendPoint,
} from '../src/features/map/historicalNight.js';
import { normalize24HourTrendData } from '../src/features/map/hooks/useHistoricalTrend.js';

test('historical replay covers 24 hours starting from 7 AM (07:00) through 6 AM (06:00)', () => {
  assert.equal(HISTORICAL_ISSUE_CACHE_VERSION, 'hourly-telemetry-v4');
  assert.equal(HISTORICAL_NIGHT_HOURS.length, 24);
  assert.equal(getHistoricalNightHourIndex(7), 0);
  assert.equal(getHistoricalNightHourIndex(23), 16);
  assert.equal(getHistoricalNightHourIndex(0), 17);
  assert.equal(getHistoricalNightHourIndex(6), 23);
  assert.equal(getHistoricalNightHourAtIndex(0), 7);
  assert.equal(getHistoricalNightHourAtIndex(16), 23);
  assert.equal(getHistoricalNightHourAtIndex(17), 0);
  assert.equal(getHistoricalNightHourAtIndex(23), 6);
});

test('all-fault totals require the canonical all_faults field', () => {
  assert.equal(getHistoricalPointFaultCount({ all_faults: 5, critical: 4 }, 'ALL_FAULTS'), 5);
  assert.equal(getHistoricalPointFaultCount({ critical: 1144 }, 'ALL_FAULTS'), 0);
  assert.equal(getHistoricalPointFaultCount({ asset_fault: 2 }, 'ASSET_FAULT'), 2);
  assert.equal(getHistoricalPointFaultCount({ blackout: 3 }, 'BLACKOUT'), 3);
});

test('trend selection finds actual hours instead of using hour as an array index', () => {
  const trend = [
    { hour: 0, all_faults: 4 },
    { hour: 9, all_faults: 4 },
    { hour: 23, all_faults: 5 },
  ];
  assert.equal(getHistoricalTrendPoint(trend, 23)?.all_faults, 5);
  assert.equal(getHistoricalTrendPoint(trend, 12), null);
});

test('normalize24HourTrendData creates full 24-hour array with 0s for missing or future hours', () => {
  const partialTrend = [
    { hour: 0, all_faults: 4, critical: 4 },
    { hour: 2, all_faults: 5, critical: 4, supply_fault: 1 },
    { hour: 6, all_faults: 5, critical: 4, supply_fault: 1 },
  ];
  const normalized = normalize24HourTrendData(partialTrend);
  assert.equal(normalized.length, 24);
  assert.equal(getHistoricalTrendPoint(normalized, 0)?.all_faults, 4);
  assert.equal(getHistoricalTrendPoint(normalized, 2)?.all_faults, 5);
  assert.equal(getHistoricalTrendPoint(normalized, 6)?.all_faults, 5);
  // Daytime hours and future hours without data are 0
  assert.equal(getHistoricalTrendPoint(normalized, 12)?.all_faults, 0);
  assert.equal(getHistoricalTrendPoint(normalized, 22)?.all_faults, 0);
  assert.equal(getHistoricalTrendPoint(normalized, 23)?.all_faults, 0);
});
