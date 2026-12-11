import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ISSUE_DENSITY_BANDS,
  LIVE_HEX_COLUMN_STATES,
  getIssueDensityBand,
} from '../src/features/map/mapConstants.js';
import {
  buildIssueAreaBaselineBins,
  buildIssueAreaGeoJson,
} from '../src/features/map/mapGeoJson.js';

const point = (id, state, coordinates) => ({
  id,
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties: { state },
});

test('live 3D hex columns are restricted to critical faults', () => {
  assert.deepEqual(LIVE_HEX_COLUMN_STATES, ['CRITICAL']);

  const result = buildIssueAreaGeoJson(
    {
      type: 'FeatureCollection',
      features: [
        point('critical', 'CRITICAL', [101.6869, 3.139]),
        point('lantern', 'LANTERN_FAULT', [101.688, 3.14]),
        point('supply', 'SUPPLY_FAULT', [101.689, 3.141]),
      ],
    },
    45,
    LIVE_HEX_COLUMN_STATES,
  );

  assert.equal(result.features.length, 1);
  assert.equal(result.features[0].properties.dominantState, 'CRITICAL');
  assert.equal(result.features[0].properties.count, 1);
});

/*
 * A hex column is a density reading. Its colour is the share of the bin's
 * registered lanterns that are faulted, on the four ISSUE_DENSITY_BANDS bands,
 * and never the colour of whichever fault type happens to dominate the bin.
 *
 * The dominant type used to win, which meant two bins with the same density
 * looked like different severities, and the density legend's filter -- which
 * compares against a band colour -- could never match a bar painted with a
 * fault-type colour.
 */

const BAND_COLORS = new Set(ISSUE_DENSITY_BANDS.map((band) => band.color));
const FAULT_TYPE_COLORS = new Set(['#f43f5e', '#c084fc', '#facc15', '#ef4444', '#f97316']);

// One bin: `faulted` lanterns of `total` registered, all of one state.
const bin = (state, faulted, total) => {
  // Spacing must keep every point inside ONE 45m hex: 0.00002 deg (~2.2m per
  // step) already straddled two bins, which split the baseline total and
  // inflated the density.
  const at = (index) => [101.7 + index * 0.000002, 3.08 + index * 0.000002];
  const registered = Array.from({ length: total }, (_, index) =>
    point(`n${index}`, state, at(index)),
  );
  const issues = registered.slice(0, faulted);
  return {
    baseline: buildIssueAreaBaselineBins(registered, (feature) => feature.geometry.coordinates, 45),
    issues: { type: 'FeatureCollection', features: issues },
  };
};

const colorFor = (state, faulted, total) => {
  const { baseline, issues } = bin(state, faulted, total);
  const [feature] = buildIssueAreaGeoJson(issues, 45, [state], baseline, null).features;
  return feature?.properties;
};

test('every fault type at the same density gets the same colour', () => {
  const states = [
    'CRITICAL',
    'LANTERN_FAULT',
    'SUPPLY_FAULT',
    'DAY_BURNER',
    'SENSOR_FAULT',
    'NODE_FAULT',
    'ASSET_FAULT',
    'BLACKOUT',
  ];
  const colors = new Set(states.map((state) => colorFor(state, 9, 10).color));
  assert.equal(
    colors.size,
    1,
    `expected one colour for one density, got ${[...colors].join(', ')}`,
  );
  assert.ok(BAND_COLORS.has([...colors][0]), 'and it must be a density band colour');
});

test('colour follows the density band, not the fault type', () => {
  const bands = [
    [1, 10, 'under-25'], // 10%
    [3, 10, '25-49'], // 30%
    [6, 10, '50-74'], // 60%
    [9, 10, '75-100'], // 90%
  ];
  const seen = [];
  for (const [faulted, total, expectedBand] of bands) {
    // LANTERN_FAULT previously forced #f43f5e at every density.
    const props = colorFor('LANTERN_FAULT', faulted, total);
    assert.equal(props.densityBand, expectedBand, `${faulted}/${total}`);
    assert.equal(
      props.color,
      ISSUE_DENSITY_BANDS.find((band) => band.key === expectedBand).color,
      `${faulted}/${total} must use its band's colour`,
    );
    seen.push(props.color);
  }
  assert.equal(new Set(seen).size, 4, 'the four bands must be four distinct colours');
});

test('no hex column is ever painted a fault-type colour', () => {
  for (const state of ['LANTERN_FAULT', 'NODE_FAULT', 'SENSOR_FAULT', 'DAY_BURNER']) {
    for (const faulted of [1, 3, 6, 9]) {
      const { color } = colorFor(state, faulted, 10);
      assert.ok(BAND_COLORS.has(color), `${state} ${faulted}/10 -> ${color}`);
      // #ef4444 and #f97316 are legitimately band colours too, so only the
      // type-only colours are asserted absent.
      if (!BAND_COLORS.has(color)) assert.ok(!FAULT_TYPE_COLORS.has(color));
    }
  }
});

test('the density legend filter now matches the bars it describes', () => {
  const { baseline, issues } = bin('LANTERN_FAULT', 9, 10);
  const band = ISSUE_DENSITY_BANDS.find((entry) => entry.key === '75-100');
  const matching = buildIssueAreaGeoJson(issues, 45, ['LANTERN_FAULT'], baseline, band.color);
  const other = buildIssueAreaGeoJson(
    issues,
    45,
    ['LANTERN_FAULT'],
    baseline,
    ISSUE_DENSITY_BANDS[0].color,
  );
  assert.equal(matching.features.length, 1, 'filtering by its own band keeps the bar');
  assert.equal(other.features.length, 0, 'filtering by another band drops it');
});

// 8 Dec 2026, user: "i want to modify the threshold x < 25, 25>=x<50,
// 50>=x<75, 75>=x<100".
test('the density bands are quarters, edges included where the user put them', () => {
  assert.deepEqual(
    ISSUE_DENSITY_BANDS.map((band) => band.label),
    ['< 25%', '25-49%', '50-74%', '75-100%'],
  );
  const cases = [
    [0, 'under-25'],
    [24, 'under-25'],
    [25, '25-49'],
    [49, '25-49'],
    [50, '50-74'],
    [74, '50-74'],
    [75, '75-100'],
    [99, '75-100'],
    [100, '75-100'],
  ];
  for (const [percent, key] of cases) {
    assert.equal(getIssueDensityBand(percent).key, key, `${percent}%`);
  }
  // On the map: 1 of 4 lanterns (25%) is the second band, 3 of 4 (75%) the top.
  assert.equal(colorFor('LANTERN_FAULT', 1, 4).densityBand, '25-49');
  assert.equal(colorFor('LANTERN_FAULT', 3, 4).densityBand, '75-100');
  assert.equal(colorFor('LANTERN_FAULT', 4, 4).densityBand, '75-100');
});
