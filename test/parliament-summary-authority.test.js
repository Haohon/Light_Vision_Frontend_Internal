import test from 'node:test';
import assert from 'node:assert/strict';
import { buildParliamentSummaryIndex } from '../src/features/map/parliamentSummary.js';

const normalizeKey = (value) =>
  String(value || '')
    .replace(/^PARLIMEN\s+/i, '')
    .trim()
    .toUpperCase();

const row = (parlimen, counts, extra = {}) => ({
  parlimen,
  total_lanterns: 3074,
  status_counts: {
    on: 0,
    dim: 0,
    off: 0,
    critical: 0,
    lantern_fault: 0,
    supply_fault: 0,
    day_burner: 0,
    node_fault: 0,
    sensor_fault: 0,
    asset_fault: 0,
    incomplete_telemetry: 0,
    offline: 0,
    ...counts,
  },
  issues: 0,
  ...extra,
});

// The bug this guards: the city overview and the parliament-scoped detail call
// are separate server evaluations on separate refresh cycles. When the scoped
// summary was allowed to overwrite the city row, an area showing `1 ON` on the
// full map showed `0 ON` the moment it was selected, then `1 ON` again on the
// way back out.
test('a scoped snapshot cannot overwrite the city count for the same area', () => {
  const index = buildParliamentSummaryIndex({
    cityRows: [row('Parlimen Batu', { on: 1, off: 169, offline: 2904 })],
    scopedRows: [row('Parlimen Batu', { on: 0, off: 169, offline: 2905 })],
    normalizeKey,
  });

  assert.equal(index.size, 1);
  assert.equal(index.get('BATU').status_counts.on, 1, 'the city ON count must survive drill-in');
  assert.equal(index.get('BATU').status_counts.offline, 2904);
});

test('the city count is used no matter which order the snapshots arrive in', () => {
  const cityRows = [row('Parlimen Batu', { on: 1, off: 169, offline: 2904 })];
  const scopedRows = [row('Parlimen Batu', { on: 0, off: 169, offline: 2905 })];

  const scopedFirst = buildParliamentSummaryIndex({ scopedRows, cityRows, normalizeKey });
  const cityFirst = buildParliamentSummaryIndex({ cityRows, scopedRows, normalizeKey });

  assert.equal(scopedFirst.get('BATU').status_counts.on, 1);
  assert.equal(cityFirst.get('BATU').status_counts.on, 1);
});

test('a scoped snapshot still fills an area the city snapshot has not reported', () => {
  const index = buildParliamentSummaryIndex({
    cityRows: [row('Parlimen Cheras', { on: 4 })],
    scopedRows: [row('Parlimen Batu', { on: 0, off: 169, offline: 2905 })],
    normalizeKey,
  });

  assert.deepEqual([...index.keys()].sort(), ['BATU', 'CHERAS']);
  assert.equal(index.get('BATU').status_counts.off, 169, 'cold start still gets counts');
  assert.equal(index.get('CHERAS').status_counts.on, 4);
});

test('every area in the city snapshot is indexed, and rows without a name are dropped', () => {
  const index = buildParliamentSummaryIndex({
    cityRows: [
      row('Parlimen Batu', { on: 1 }),
      row('Parlimen Cheras', { on: 2 }),
      { parliament: 'Parlimen Kepong', status_counts: { on: 3 } },
      row('', { on: 9 }),
      row('   ', { on: 9 }),
    ],
    normalizeKey,
  });

  assert.deepEqual([...index.keys()].sort(), ['BATU', 'CHERAS', 'KEPONG']);
  assert.equal(
    index.get('KEPONG').status_counts.on,
    3,
    'the `parliament` spelling is accepted too',
  );
});

test('missing or malformed breakdowns produce an empty index rather than throwing', () => {
  for (const input of [{}, { cityRows: null, scopedRows: undefined }, { cityRows: 'nope' }]) {
    assert.equal(buildParliamentSummaryIndex({ ...input, normalizeKey }).size, 0);
  }
  assert.equal(buildParliamentSummaryIndex().size, 0);
});

test('without a normaliser, area names still index consistently', () => {
  const index = buildParliamentSummaryIndex({
    cityRows: [row(' Parlimen Batu ', { on: 1 })],
    scopedRows: [row('Parlimen Batu', { on: 0 })],
  });

  assert.equal(index.size, 1, 'the same area must not appear twice');
  assert.equal([...index.values()][0].status_counts.on, 1);
});
