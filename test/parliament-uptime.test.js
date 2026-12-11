import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_NIGHT_WINDOW_MINUTES,
  combineParliamentUptimeRows,
  getPossibleMinutesPerLantern,
  isUptimeAliasedToReporting,
} from '../src/utils/parliamentUptime.js';

/*
 * Rows below are taken from a live /analytics/night-operation-summary response
 * for operation_date 2026-09-07, so the arithmetic is pinned against what the
 * backend actually sends rather than against invented numbers.
 */
const LIVE_WINDOW = { from: '2026-09-06T11:00:00.000Z', to: '2026-09-06T23:00:00.000Z' };

const LIVE_ROWS = [
  {
    name: 'Seputeh',
    total_lanterns: 44,
    operational_uptime_pct: 0,
    reporting_availability_pct: 0,
    issue_minutes: 31680,
  },
  {
    name: 'Parlimen Segambut',
    total_lanterns: 4381,
    operational_uptime_pct: 14.6,
    reporting_availability_pct: 14.6,
    issue_minutes: 2693888.6666666665,
  },
  {
    name: 'Parlimen Titiwangsa',
    total_lanterns: 1408,
    operational_uptime_pct: 17.4,
    reporting_availability_pct: 17.4,
    issue_minutes: 837391.55,
  },
  {
    name: 'Parlimen Seputeh',
    total_lanterns: 4617,
    operational_uptime_pct: 19.1,
    reporting_availability_pct: 19.1,
    issue_minutes: 2690253,
  },
];

test('the denominator comes from the report window, not a fixed 12 hours', () => {
  // The live window happens to be exactly 12 hours, which is why a hard-coded
  // 720 would go unnoticed.
  assert.equal(getPossibleMinutesPerLantern(LIVE_WINDOW), DEFAULT_NIGHT_WINDOW_MINUTES);

  // A 24-hour window -- the span the historical map's operational day uses
  // -- must double it. Against a hard-coded 720 every percentage would have
  // been wrong by a factor of two with nothing to signal it.
  assert.equal(
    getPossibleMinutesPerLantern({ from: '2026-09-07T10:00:00Z', to: '2026-09-08T10:00:00Z' }),
    1440,
  );
  // Accepts the start/end spelling too, since the payload uses both.
  assert.equal(
    getPossibleMinutesPerLantern({ start: '2026-09-07T10:00:00Z', end: '2026-09-07T16:00:00Z' }),
    360,
  );
  // Missing, malformed or inverted windows fall back rather than dividing by
  // zero or producing a negative denominator.
  [
    null,
    undefined,
    {},
    { from: 'nope', to: 'also nope' },
    { from: '2026-09-07T10:00:00Z', to: '2026-09-07T10:00:00Z' },
    { from: '2026-09-07T12:00:00Z', to: '2026-09-07T10:00:00Z' },
  ].forEach((window) => {
    assert.equal(getPossibleMinutesPerLantern(window), DEFAULT_NIGHT_WINDOW_MINUTES);
  });
});

test('combined rows reproduce the backend percentage for the same window', () => {
  const combined = combineParliamentUptimeRows(LIVE_ROWS, LIVE_WINDOW);
  const byName = new Map(combined.map((row) => [row.name, row]));

  // Untouched rows must come back at the value the backend computed.
  assert.equal(byName.get('Parlimen Segambut').operational_uptime_pct, 14.6);
  assert.equal(byName.get('Parlimen Titiwangsa').operational_uptime_pct, 17.4);
});

test('one parliament split across two spellings merges by weight, not average', () => {
  const combined = combineParliamentUptimeRows(LIVE_ROWS, LIVE_WINDOW);
  // 4 input rows, 3 parliaments: "Seputeh" and "Parlimen Seputeh" are one.
  assert.equal(combined.length, 3);

  const seputeh = combined.find((row) => row.name === 'Parlimen Seputeh');
  assert.equal(seputeh.total_lanterns, 44 + 4617);

  // Weighted, so the 44-lantern fragment barely moves the 4,617-lantern row.
  const possible = (44 + 4617) * 720;
  const expected = Number((((possible - (31680 + 2690253)) / possible) * 100).toFixed(1));
  assert.equal(seputeh.operational_uptime_pct, expected);
  // 19.1% over 4,617 lanterns plus 0% over 44 lands at 18.9 -- the fragment
  // moves the parliament by two tenths of a point, which is what weighting by
  // possible minutes is for.
  assert.equal(seputeh.operational_uptime_pct, 18.9);

  // A plain mean of the two rows would have been ~9.6% -- half the real
  // figure -- which is the mistake the weighting exists to prevent.
  assert.ok(seputeh.operational_uptime_pct > 15);
});

test('the aliased-metric detector fires on the live data', () => {
  // In the live response, operational_uptime_pct equalled
  // reporting_availability_pct in 12 of 12 parliament rows and 250 of 250
  // jalan rows: the backend is returning heartbeat reporting rate under both
  // names, so the UI must not claim to be showing operational uptime.
  assert.ok(isUptimeAliasedToReporting(LIVE_ROWS));

  // Once the backend computes a real lit-time figure the two diverge, and the
  // labels have to switch back on their own.
  assert.ok(
    !isUptimeAliasedToReporting([
      { operational_uptime_pct: 96.2, reporting_availability_pct: 63.7 },
      { operational_uptime_pct: 88.1, reporting_availability_pct: 61.0 },
    ]),
  );

  // A single coincidental match is not evidence of aliasing.
  assert.ok(
    !isUptimeAliasedToReporting([
      { operational_uptime_pct: 63.7, reporting_availability_pct: 63.7 },
    ]),
  );
  assert.ok(!isUptimeAliasedToReporting([]));
  // Rows missing either field cannot be compared and must not decide it.
  assert.ok(
    !isUptimeAliasedToReporting([
      { operational_uptime_pct: 50 },
      { reporting_availability_pct: 50 },
    ]),
  );
});

test('a wider window lowers uptime for the same issue minutes', () => {
  // Same numerator, twice the possible minutes: the lantern was operational
  // for the same time out of a longer night, so uptime cannot stay equal.
  const row = [{ name: 'Parlimen Batu', total_lanterns: 100, issue_minutes: 36000 }];
  const twelveHour = combineParliamentUptimeRows(row, LIVE_WINDOW)[0];
  const twentyFourHour = combineParliamentUptimeRows(row, {
    from: '2026-09-07T10:00:00Z',
    to: '2026-09-08T10:00:00Z',
  })[0];

  assert.equal(twelveHour.operational_uptime_pct, 50);
  assert.equal(twentyFourHour.operational_uptime_pct, 75);
});
