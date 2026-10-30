import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HISTORICAL_ISSUE_CACHE_VERSION,
  HISTORICAL_NIGHT_HOURS,
  HISTORICAL_OPERATIONAL_WINDOW_MINUTES,
  buildHistoricalTimeSteps,
  formatHistoricalStamp,
  getHistoricalNightHourAtIndex,
  getHistoricalNightHourIndex,
  getHistoricalPointFaultCount,
  getHistoricalTrendPoint,
  isWithinOperationalWindow,
  HISTORICAL_COUNT_SEMANTICS,
  HISTORICAL_HEARTBEAT_LABEL,
  HISTORICAL_HEARTBEAT_HINT,
  getHistoricalCursorWindowEnd,
  isStandingAtHistoricalCursor,
  resolveHistoricalCalendarDate,
  resolveHistoricalRequestDate,
  historicalWindowParams,
} from '../src/features/map/historicalNight.js';
import {
  normalize24HourTrendData,
  spliceOperationalDayTrend,
} from '../src/features/map/hooks/useHistoricalTrend.js';

test('the historical rail is one operational day, 18:00 to 18:00', () => {
  assert.equal(HISTORICAL_ISSUE_CACHE_VERSION, 'hourly-v2-heartbeat-v5');
  assert.equal(HISTORICAL_NIGHT_HOURS.length, 24);
  // Rail order, not clock order: it walks forward in real time from 18:00, so
  // a night is contiguous instead of split across the two ends.
  assert.equal(getHistoricalNightHourAtIndex(0), 18);
  assert.equal(getHistoricalNightHourAtIndex(5), 23);
  assert.equal(getHistoricalNightHourAtIndex(6), 0);
  assert.equal(getHistoricalNightHourAtIndex(12), 6);
  assert.equal(getHistoricalNightHourAtIndex(13), 7);
  assert.equal(getHistoricalNightHourAtIndex(23), 17);
  assert.equal(getHistoricalNightHourIndex(18), 0);
  assert.equal(getHistoricalNightHourIndex(0), 6);
  assert.equal(getHistoricalNightHourIndex(7), 13);
  assert.equal(getHistoricalNightHourIndex(17), 23);
});

test('the lit window is 18:00-07:00 and the daytime tail is not', () => {
  assert.equal(HISTORICAL_OPERATIONAL_WINDOW_MINUTES, 13 * 60);
  [
    [18, 0],
    [23, 59],
    [0, 0],
    [3, 30],
    [6, 59],
  ].forEach(([hour, minute]) => {
    assert.ok(isWithinOperationalWindow(hour, minute), `${hour}:${minute} should be lit window`);
  });
  // 07:00 is the boundary itself, and everything after it is daytime.
  [
    [7, 0],
    [12, 0],
    [17, 45],
  ].forEach(([hour, minute]) => {
    assert.ok(!isWithinOperationalWindow(hour, minute), `${hour}:${minute} should be daytime`);
  });
});

test('a rail position asks the API for the calendar day it is actually on', () => {
  const D = '2026-09-07';
  // Verified against /analytics/historical-issue-map: the API resolves hours
  // 0-6 onto the following day itself, but does NOT roll 7-17.
  assert.equal(resolveHistoricalRequestDate(D, 18), D);
  assert.equal(resolveHistoricalRequestDate(D, 23), D);
  assert.equal(resolveHistoricalRequestDate(D, 0), D);
  assert.equal(resolveHistoricalRequestDate(D, 6), D);
  // The daytime tail belongs to the next calendar day and must say so, or the
  // API answers with the wrong day -- a full 24 hours off, silently.
  assert.equal(resolveHistoricalRequestDate(D, 7), '2026-09-08');
  assert.equal(resolveHistoricalRequestDate(D, 12), '2026-09-08');
  assert.equal(resolveHistoricalRequestDate(D, 17), '2026-09-08');

  // The date a position is displayed under is a separate question: the rail
  // crosses midnight, so everything from 00:00 on is the following day.
  assert.equal(resolveHistoricalCalendarDate(D, 18), D);
  assert.equal(resolveHistoricalCalendarDate(D, 23), D);
  assert.equal(resolveHistoricalCalendarDate(D, 0), '2026-09-08');
  assert.equal(resolveHistoricalCalendarDate(D, 7), '2026-09-08');
  assert.equal(resolveHistoricalCalendarDate(D, 17), '2026-09-08');
});

test('steps walk the whole rail at the selected gap and end on the closing 18:00', () => {
  const D = '2026-09-07';
  [15, 30, 60].forEach((gap) => {
    const steps = buildHistoricalTimeSteps(D, gap);
    assert.equal(steps.length, (24 * 60) / gap + 1, `${gap}m step count`);
    assert.equal(steps[0].label, '18:00');
    assert.equal(steps[0].date, D);
    assert.equal(steps.at(-1).label, '18:00');
    // The closing 18:00 is the NEXT day's, not a second copy of the first.
    assert.equal(steps.at(-1).date, '2026-09-08');
    assert.ok(steps.at(-1).isRailEnd);
    // Monotonic in real time, which is what keeps the night contiguous.
    steps.forEach((step, index) => {
      if (index > 0) assert.ok(step.offsetMinutes > steps[index - 1].offsetMinutes);
    });
  });

  const quarterly = buildHistoricalTimeSteps(D, 15);
  assert.deepEqual(
    quarterly.slice(0, 5).map((step) => step.label),
    ['18:00', '18:15', '18:30', '18:45', '19:00'],
  );
  // Midnight lands on the next calendar day.
  const midnight = quarterly.find((step) => step.label === '00:00');
  assert.equal(midnight.date, '2026-09-08');
  assert.equal(midnight.offsetMinutes, 6 * 60);
});

test('30-minute stepping walks 21:30 to 22:00 to 22:30, as specified', () => {
  const steps = buildHistoricalTimeSteps('2026-09-07', 30);
  const start = steps.findIndex((step) => step.label === '21:30');
  assert.ok(start > 0);
  assert.deepEqual(
    steps.slice(start, start + 3).map((step) => step.label),
    ['21:30', '22:00', '22:30'],
  );
});

// Until 23 Oct every request was a whole hour, so 22:15 and 22:45 were the
// same map. Each 15- and 30-minute position is now its own window.
test('a sub-hour position asks for its own window inside its hour', () => {
  const steps = buildHistoricalTimeSteps('2026-09-07', 15);
  const quarterPast = steps.find((step) => step.label === '22:15');
  const quarterTo = steps.find((step) => step.label === '22:45');
  assert.equal(quarterPast.snapshotHour, 22);
  assert.equal(quarterTo.snapshotHour, 22);
  assert.deepEqual(historicalWindowParams(15, quarterPast.minute), { minute: 15, span: 15 });
  assert.deepEqual(historicalWindowParams(15, quarterTo.minute), { minute: 45, span: 15 });
  assert.deepEqual(historicalWindowParams(30, 45), { minute: 30, span: 30 }, 'aligned to its span');
  assert.deepEqual(historicalWindowParams(60, 30), {}, 'a whole hour adds nothing');
});

test('the scrub stamp names the date as well as the time', () => {
  assert.equal(formatHistoricalStamp('2026-09-07', 22, 15), '07 Sep 2026 · 22:15');
  // Past midnight it must name the following day, not the selected one.
  assert.equal(formatHistoricalStamp('2026-09-07', 2, 30), '08 Sep 2026 · 02:30');
  assert.equal(formatHistoricalStamp('2026-09-07', 12, 0), '08 Sep 2026 · 12:00');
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

test('the trend rail splices two backend operation days onto the right hours', () => {
  // The endpoint answers for a 07:00-based operation day, so an 18:00 rail
  // spans two of them. Asking only for D returns D's OWN daytime for hours
  // 7-17 -- 24 hours before where those hours sit on the rail.
  const dayD = [
    { hour: 7, all_faults: 40 },
    { hour: 12, all_faults: 0 },
    { hour: 18, all_faults: 8 },
    { hour: 19, all_faults: 864 },
    { hour: 23, all_faults: 283 },
    { hour: 2, all_faults: 184 },
  ];
  const dayNext = [
    { hour: 7, all_faults: 2832 },
    { hour: 12, all_faults: 2 },
    { hour: 18, all_faults: 9999 },
    { hour: 2, all_faults: 9999 },
  ];
  const spliced = spliceOperationalDayTrend(dayD, dayNext);
  const at = (hour) => spliced.find((row) => row.hour === hour)?.all_faults;

  // Evening and small hours stay on the selected day.
  assert.equal(at(18), 8);
  assert.equal(at(19), 864);
  assert.equal(at(23), 283);
  assert.equal(at(2), 184);
  // The daytime tail comes from the following day, where the rail puts it.
  assert.equal(at(7), 2832);
  assert.equal(at(12), 2);
  // Rail order, so the chart reads left to right in real time.
  assert.equal(spliced[0].hour, 18);
});

test('a sub-hour cursor asks about the state as of the end of its own block', () => {
  const D = '2026-09-07';
  // 22:15 with 15-minute resolution means "as of 22:29", the same way the
  // hourly view means "as of :59".
  const end = getHistoricalCursorWindowEnd(D, 22, 15, 15);
  assert.equal(new Date(end).toISOString(), '2026-09-07T14:29:59.999Z');
  // Half-hour resolution snaps to the containing half.
  assert.equal(
    new Date(getHistoricalCursorWindowEnd(D, 22, 15, 30)).toISOString(),
    '2026-09-07T14:29:59.999Z',
  );
  // Hourly resolution is the whole hour.
  assert.equal(
    new Date(getHistoricalCursorWindowEnd(D, 22, 0, 60)).toISOString(),
    '2026-09-07T14:59:59.999Z',
  );
});

test('sub-hour filtering keeps standing faults, not just ones confirmed in the block', () => {
  // Measured against one real hour: of 1682 records in hour 22, 1381 were
  // confirmed BEFORE the hour began. Bucketing by confirmed_at would drop all
  // of them and answer a different question -- new confirmations -- which is
  // the standing-versus-discrete confusion this map has been fixed for once.
  const cursorEnd = getHistoricalCursorWindowEnd('2026-09-07', 22, 15, 15);

  const earlierInTheNight = { confirmed_at: '2026-09-07T11:02:00.000Z' }; // 19:02 MYT
  const insideTheBlock = { confirmed_at: '2026-09-07T14:10:11.424Z' }; // 22:10
  const laterInTheHour = { confirmed_at: '2026-09-07T14:55:11.167Z' }; // 22:55

  assert.ok(isStandingAtHistoricalCursor(earlierInTheNight, cursorEnd));
  assert.ok(isStandingAtHistoricalCursor(insideTheBlock, cursorEnd));
  // Not yet confirmed at 22:29, so correctly absent.
  assert.ok(!isStandingAtHistoricalCursor(laterInTheHour, cursorEnd));
  // Present once the cursor reaches its block.
  assert.ok(
    isStandingAtHistoricalCursor(
      laterInTheHour,
      getHistoricalCursorWindowEnd('2026-09-07', 22, 45, 15),
    ),
  );

  // The hour's payload is the authority on what was standing in it, so a
  // record with no usable timestamp is kept rather than silently dropped.
  assert.ok(isStandingAtHistoricalCursor({}, cursorEnd));
  assert.ok(isStandingAtHistoricalCursor({ confirmed_at: 'not-a-date' }, cursorEnd));
  // And with no cursor at all, nothing is filtered.
  assert.ok(isStandingAtHistoricalCursor(laterInTheHour, null));
});

test('the two hourly counts are named after the semantics the API declares', () => {
  // Both endpoints return a count_semantics field, and these are the exact
  // values observed. If either ever changes, the labels below are describing
  // something the API is no longer doing.
  assert.equal(
    HISTORICAL_COUNT_SEMANTICS.V2_STANDING_OR_ACTIVATED,
    'hourly_v2_standing_or_activated_faults',
  );
  // The old name is kept as an alias so a consumer that has not migrated
  // still points at the measure the API actually serves.
  assert.equal(
    HISTORICAL_COUNT_SEMANTICS.V2_HEARTBEAT_CLASSIFIED,
    HISTORICAL_COUNT_SEMANTICS.V2_STANDING_OR_ACTIVATED,
  );

  // The labels have to distinguish the questions, not restate "faults".
  assert.match(HISTORICAL_HEARTBEAT_LABEL, /V2 heartbeat/i);
  assert.match(HISTORICAL_HEARTBEAT_HINT, /V2/i);
});
