import test from 'node:test';
import assert from 'node:assert/strict';

import {
  countReportedHistoryHours,
  expectedValueAt,
  isLitByMeasuredPower,
  resolveFullLoadWatts,
  shouldUseDerivedDutySeries,
  toOutputPercent,
} from '../src/features/map/timetableActualSeries.js';
import { LAMP_DARK_BELOW_W } from '../src/utils/engineLampBand.js';

const derivedNight = Array.from({ length: 13 }, (_, index) => ({
  key: `duty-${index}`,
  minutes: 1080 + index * 60,
  value: index < 12 ? 100 : 0,
  derived: true,
}));

test('the live reading buys the reported series no coverage', () => {
  const reported = [
    { key: 'stored-0705', minutes: 1845, value: 0 },
    { key: 'latest-actual', minutes: 1943, value: 0, synthetic: true },
  ];
  assert.equal(countReportedHistoryHours(reported), 1);
});

test('one stored dim level does not displace a night of derived readings', () => {
  // The exact shape that regressed: the drawer painted the 13-point derived
  // night, then SELMOS telemetry resolved to its single canonical row and the
  // chart collapsed to two dots at the live reading.
  const reported = [
    { key: 'stored-0705', minutes: 1845, value: 0 },
    { key: 'latest-actual', minutes: 1943, value: 0, synthetic: true },
  ];
  assert.equal(shouldUseDerivedDutySeries(reported, derivedNight), true);
  // Nor does the live reading on its own, with nothing stored at all.
  assert.equal(
    shouldUseDerivedDutySeries(
      [{ key: 'latest-actual', minutes: 1943, value: 0, synthetic: true }],
      derivedNight,
    ),
    true,
  );
});

test('a reported series that really spans the night keeps the chart', () => {
  const reportedNight = Array.from({ length: 14 }, (_, index) => ({
    key: `actual-hour-${index}`,
    minutes: 1080 + index * 60,
    value: index < 12 ? 70 : 0,
  }));
  assert.equal(shouldUseDerivedDutySeries(reportedNight, derivedNight), false);
  // A tie goes to the reported dim levels: they are measured, not inferred.
  assert.equal(shouldUseDerivedDutySeries(reportedNight.slice(0, 13), derivedNight), false);
});

test('the derived track never stands in when it has nothing to say', () => {
  const reported = [{ key: 'latest-actual', minutes: 1943, value: 0, synthetic: true }];
  assert.equal(shouldUseDerivedDutySeries(reported, []), false);
  assert.equal(shouldUseDerivedDutySeries(reported, [derivedNight[0]]), false);
  assert.equal(shouldUseDerivedDutySeries(undefined, undefined), false);
});

test('standby draw is not lit', () => {
  // 8E8F, 22 Sept 18:58: a 1.1W heartbeat drew a fully LIT hour on the chart
  // while the drawer's own badge, the backend status and the map all read OFF.
  assert.equal(isLitByMeasuredPower(1.1), false);
  assert.equal(isLitByMeasuredPower(0), false);
  // A powered driver with its lamp dark draws up to 14 W (6AA9: 13 W).
  assert.equal(isLitByMeasuredPower(14.9), false);
});

// The engine's lamp band (23 Oct; until then a 30 W line of its own).
test("real lamp output is lit, on the engine's lamp band", () => {
  assert.equal(LAMP_DARK_BELOW_W, 21);
  // Lit from 21 W (since 11 Nov), as the engine reads a lamp, so the boundary
  // itself is ON.
  assert.equal(isLitByMeasuredPower(LAMP_DARK_BELOW_W), true);
  assert.equal(isLitByMeasuredPower(173.8), true);
});

test('a missing reading is never lit', () => {
  assert.equal(isLitByMeasuredPower(null), false);
  assert.equal(isLitByMeasuredPower(undefined), false);
  assert.equal(isLitByMeasuredPower(Number.NaN), false);
});

// P1 as the drawer plots it, in chart-window minutes (0 = 18:00): off, 10% at
// 19:00, full from 19:15, then 30/20/10% after midnight, off at 07:00.
const p1Expected = [
  { minutes: 0, value: 0 },
  { minutes: 60, value: 10 },
  { minutes: 75, value: 100 },
  { minutes: 360, value: 30 },
  { minutes: 420, value: 20 },
  { minutes: 540, value: 10 },
  { minutes: 690, value: 100 },
  { minutes: 780, value: 0 },
];
const reading = (minutes, watts) => ({ minutes, watts, lit: isLitByMeasuredPower(watts) });

test('the profile holds each stage until the next one', () => {
  assert.equal(expectedValueAt(p1Expected, 0), 0);
  assert.equal(expectedValueAt(p1Expected, 74), 10);
  assert.equal(expectedValueAt(p1Expected, 75), 100);
  assert.equal(expectedValueAt(p1Expected, 400), 30);
  assert.equal(expectedValueAt([], 100), null);
});

test("full output is the median lit draw during the profile's 100% hours", () => {
  const night = [
    reading(58, 1.1), // 18:58 standby: excluded, and not a 100% hour anyway
    reading(80, 150), // caught mid-ramp just after 19:15
    reading(120, 173.8),
    reading(240, 173.4),
    reading(300, 174.0),
    reading(407, 173.2), // 00:47 at "30%": not a 100% hour, not a sample
  ];
  assert.ok(Math.abs(resolveFullLoadWatts(night, p1Expected) - 173.6) < 1e-9);
});

test('a lantern that never dims plots at 100% through the dimming stages', () => {
  // 8E8F, night of 22 Sept: 173.2W at 00:47 while P1 expected 30%.
  const fullLoad = resolveFullLoadWatts([reading(120, 173.8), reading(240, 173.4)], p1Expected);
  assert.equal(toOutputPercent(173.2, fullLoad), 100);
  // A lantern that really dims shows it.
  assert.equal(toOutputPercent(52, fullLoad), 30);
});

test('standby is 0% at any scale, and a lit reading without a reference has no percentage', () => {
  assert.equal(toOutputPercent(1.1, 173.6), 0);
  assert.equal(toOutputPercent(1.1, null), 0);
  assert.equal(toOutputPercent(173.2, null), null);
  // No reading during a 100% stage: nothing honest to scale by.
  assert.equal(resolveFullLoadWatts([reading(407, 173.2)], p1Expected), null);
  // A profile capped below 100% never supplies one, however bright the lantern.
  assert.equal(resolveFullLoadWatts([reading(120, 120)], [{ minutes: 0, value: 70 }]), null);
});
