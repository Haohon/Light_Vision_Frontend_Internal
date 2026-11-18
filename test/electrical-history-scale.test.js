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
const { getFixedScale, normalizeElectricalHistoryRows, POWER_SCALE, VOLTAGE_SCALE } = await import(
  '../src/components/map/lanternDrawer/electricalHistory.js'
);
const { ackCodeLabel, isEventAck } = await import('../src/features/map/lanternTelemetryTable.js');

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

/*
| 4 Nov (user): a node event -- E1 power up, E2 power cut, E3 fault, E4 manual
| override -- gets a red dot by the time in the tooltip; a routine H1 / H2
| heartbeat keeps the plain one. 8F31's first reading of 2 Nov was an E1.
*/
test('each point keeps its ack code, and only E1-E4 are events', () => {
  const rows = normalizeElectricalHistoryRows([
    { timestamp: '2026-11-02T10:46:17.000Z', ack_code: 'E1', vrms: 246.5, power_w: 3.2 },
    { timestamp: '2026-11-02T11:01:17.000Z', ack_code: 'H1', vrms: 245.6, power_w: 12.5 },
    { timestamp: '2026-11-02T11:31:38.000Z', ack_code: '31', vrms: 0, power_w: 0 },
    { timestamp: '2026-11-02T11:46:38.000Z', vrms: 249, power_w: 9.5 },
  ]);
  assert.deepEqual(
    rows.map((row) => row.ackCode),
    ['E1', 'H1', 'E2', null],
    'the compact 31 reads as E2',
  );
  assert.deepEqual(
    rows.map((row) => isEventAck(row.ackCode)),
    [true, false, true, false],
  );
  for (const code of ['E1', 'E2', 'E3', 'E4']) assert.equal(isEventAck(ackCodeLabel(code)), true);
  for (const code of ['H1', 'H2', 'H3', 'H4', 'FAKE', '', null])
    assert.equal(isEventAck(ackCodeLabel(code)), false);
});

test('the tooltip puts a red dot in its top-right corner for an event only', () => {
  const chart = readFileSync(
    new URL('../src/components/map/lanternDrawer/ElectricalHistoryChart.jsx', import.meta.url),
    'utf8',
  );
  assert.match(chart, /const event = isEventAck\(point\.ackCode\)/);
  assert.match(
    chart,
    /\{point\.dateLabel\} · \{point\.timestamp\}[\s\S]*?\{event && \([\s\S]*?ml-auto[\s\S]*?bg-rose-500/,
  );
});
