import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

// electricalHistory imports its neighbours without an extension, as Vite allows;
// let Node try '.js' the same way.
register(
  `data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && /^\\.\\.?\\//.test(specifier) && !/\\.[cm]?jsx?$/.test(specifier)) return next(specifier + '.js', context);
    throw error;
  }
}`)}`,
);

/*
 * The drawer's electrical history chart fitted each axis to the night's own
 * readings: A38D, a lamp drawing 0-13 W all night, had its power drawn as high
 * as 245 V and looked exactly like a healthy lantern at 176 W (testers,
 * 3 Nov 2026). Both axes are now fixed.
 */
const { getFixedScale, POWER_SCALE, VOLTAGE_SCALE } = await import(
  '../src/components/map/lanternDrawer/electricalHistory.js'
);

test('a faulty and a healthy lantern get the same power axis', () => {
  const faulty = getFixedScale([2.9, 7.5, 12.9, 8.2, 0], POWER_SCALE);
  const healthy = getFixedScale([0, 176.3, 170.1, 169.8, 0], POWER_SCALE);
  assert.deepEqual(faulty, healthy);
  assert.deepEqual(faulty.domain, [0, 250]);
  assert.deepEqual(faulty.ticks, [0, 50, 100, 150, 200, 250]);
});

test('voltage is fixed at 0-300 V in the same five steps, so the ticks share grid lines', () => {
  const scale = getFixedScale([246.67, 243.1, 0], VOLTAGE_SCALE);
  assert.deepEqual(scale.domain, [0, 300]);
  assert.deepEqual(scale.ticks, [0, 60, 120, 180, 240, 300]);
  assert.equal(scale.ticks.length, getFixedScale([], POWER_SCALE).ticks.length);
});

test('a reading above the top grows the axis instead of leaving the chart', () => {
  assert.deepEqual(getFixedScale([241, 328.64], VOLTAGE_SCALE), {
    domain: [0, 360],
    ticks: [0, 60, 120, 180, 240, 300, 360],
  });
  // 840.5 W, the highest reading in the fleet: the step doubles to 200 W
  // rather than printing seventeen 50 W ticks.
  assert.deepEqual(getFixedScale([170, 840.5], POWER_SCALE), {
    domain: [0, 1000],
    ticks: [0, 200, 400, 600, 800, 1000],
  });
});

test('missing readings leave the fixed scale alone', () => {
  assert.deepEqual(getFixedScale([null, undefined, NaN], POWER_SCALE).domain, [0, 250]);
  assert.deepEqual(getFixedScale([], VOLTAGE_SCALE).domain, [0, 300]);
});

test('the chart draws both axes on the fixed scales and their own ticks', () => {
  const chart = readFileSync(
    new URL('../src/components/map/lanternDrawer/ElectricalHistoryChart.jsx', import.meta.url),
    'utf8',
  );
  for (const axis of ['voltage', 'power']) {
    assert.ok(chart.includes(`domain={${axis}Scale.domain}`), `${axis} axis uses the fixed domain`);
    assert.ok(chart.includes(`ticks={${axis}Scale.ticks}`), `${axis} axis uses the fixed ticks`);
  }
  assert.doesNotMatch(chart, /getChartDomain/);
});
