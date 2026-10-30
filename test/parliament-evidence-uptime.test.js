import test from 'node:test';
import assert from 'node:assert/strict';

import {
  combineParliamentUptimeRows,
  hasEvidenceBasedUptime,
} from '../src/utils/parliamentUptime.js';

/*
 * Rows below are the real 2026-09-09 aggregates from night_operation_lantern_daily,
 * so the arithmetic is pinned against the fleet rather than invented numbers.
 *
 * The metric this replaces divided lit time by the whole 720-minute night, so
 * ~6 heartbeats per lantern put every parliament under 25% while the lanterns
 * were lit for ~99.8% of every minute actually observed.
 */

const LIVE_WINDOW = { from: '2026-09-08T11:00:00.000Z', to: '2026-09-08T23:00:00.000Z' };

const LIVE_ROWS = [
  // One parliament, two name spellings -- the 44-lantern fragment is entirely
  // silent, the 4,616-lantern one is not.
  {
    name: 'Seputeh',
    total_lanterns: 44,
    observed_lanterns: 0,
    heartbeat_count: 0,
    lit_uptime_pct: null,
    observation_coverage_pct: 0,
    silent_lantern_pct: 100,
  },
  {
    name: 'Parlimen Seputeh',
    total_lanterns: 4616,
    observed_lanterns: 2815,
    heartbeat_count: 27691,
    lit_uptime_pct: 99.7,
    observation_coverage_pct: 21,
    silent_lantern_pct: 39,
  },
  {
    name: 'Parlimen Segambut',
    total_lanterns: 4381,
    observed_lanterns: 1734,
    heartbeat_count: 20175,
    lit_uptime_pct: 99.8,
    observation_coverage_pct: 15.1,
    silent_lantern_pct: 60.4,
  },
];

const byName = (rows, name) => rows.find((row) => row.name === name);

test('an entirely silent name fragment cannot drag its parliament toward zero', () => {
  const combined = combineParliamentUptimeRows(LIVE_ROWS, LIVE_WINDOW);
  const seputeh = byName(combined, 'Parlimen Seputeh');

  assert.equal(seputeh.total_lanterns, 4660, '44 + 4616 merge into one parliament');
  // Averaging the two percentages would give ~49.9; weighting by evidence keeps
  // the figure the reporting lanterns actually support.
  assert.equal(seputeh.lit_uptime_pct, 99.7);
});

test('a parliament with no evidence at all reports null, never zero', () => {
  const combined = combineParliamentUptimeRows(
    [
      {
        name: 'Seputeh',
        total_lanterns: 44,
        observed_lanterns: 0,
        lit_uptime_pct: null,
        observation_coverage_pct: 0,
      },
    ],
    LIVE_WINDOW,
  );
  // 0 would render as "every lantern dark" -- the exact misreading this replaces.
  assert.equal(combined[0].lit_uptime_pct, null);
  assert.notEqual(combined[0].lit_uptime_pct, 0);
});

test('coverage and silence are reported separately from uptime', () => {
  const combined = combineParliamentUptimeRows(LIVE_ROWS, LIVE_WINDOW);
  const seputeh = byName(combined, 'Parlimen Seputeh');

  // 2815 of 4660 lanterns reported at all.
  assert.equal(seputeh.observed_lanterns, 2815);
  assert.equal(seputeh.silent_lantern_pct, 39.6);
  // Evidence covers ~21% of the possible minutes across the merged pair.
  assert.equal(seputeh.observation_coverage_pct, 20.8);
  assert.equal(seputeh.heartbeat_count, 27691);
});

test('the worst coverage is not the worst uptime -- the old chart inverted this', () => {
  const combined = combineParliamentUptimeRows(LIVE_ROWS, LIVE_WINDOW);
  const segambut = byName(combined, 'Parlimen Segambut');
  const seputeh = byName(combined, 'Parlimen Seputeh');

  // Segambut has the lowest coverage of the fleet...
  assert.ok(segambut.observation_coverage_pct < seputeh.observation_coverage_pct);
  // ...and yet its lanterns were lit for MORE of the time anyone looked.
  assert.ok(segambut.lit_uptime_pct > seputeh.lit_uptime_pct);
});

test('evidence fields are detected, not assumed', () => {
  assert.equal(hasEvidenceBasedUptime(LIVE_ROWS), true);
  // A fleet whose first row is silent still counts as the new shape, because
  // `lit_uptime_pct` is present-but-null rather than absent.
  assert.equal(hasEvidenceBasedUptime([{ name: 'X', lit_uptime_pct: null }]), true);
  // The old backend shape must fall back rather than render blanks.
  assert.equal(
    hasEvidenceBasedUptime([
      { name: 'X', operational_uptime_pct: 14.6, reporting_availability_pct: 14.6 },
    ]),
    false,
  );
  assert.equal(hasEvidenceBasedUptime([]), false);
});

test('rows from the old backend still merge exactly as before', () => {
  const legacy = [
    {
      name: 'Seputeh',
      total_lanterns: 44,
      operational_uptime_pct: 0,
      reporting_availability_pct: 0,
      issue_minutes: 31680,
    },
    {
      name: 'Parlimen Seputeh',
      total_lanterns: 4617,
      operational_uptime_pct: 19.1,
      reporting_availability_pct: 19.1,
      issue_minutes: 2690253,
    },
  ];
  const combined = combineParliamentUptimeRows(legacy, LIVE_WINDOW);
  assert.equal(combined.length, 1);
  assert.equal(combined[0].total_lanterns, 4661);
  // No evidence fields present -> uptime is null, and the legacy figures stand.
  assert.equal(combined[0].lit_uptime_pct, null);
  assert.ok(combined[0].operational_uptime_pct > 0);
});
