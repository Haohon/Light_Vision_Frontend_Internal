import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import {
  LAMP_DARK_BELOW_W,
  LAMP_LIT_ABOVE_W,
  LANTERN_FAULT_CLEAR_W,
  isLanternFaultMonitoringPower,
  isDarkByPower,
  isLitByPower,
} from '../src/utils/engineLampBand.js';

/*
| One lamp band, the rule engine's (user, 22 Oct: "15-20 W for every lamp
| test"; 23 Oct: no copies of the rules outside the engine). The browser cannot
| import the engine's settings, so it mirrors the two numbers once, in
| src/utils/engineLampBand.js, and nothing else in src may draw a lamp line.
| Until 23 Oct it had four: 10 W in the live status and the evening hold,
| 15 W for a fault's ON / OFF, 30 W in the Active Timetable.
*/

test("the band mirrors the engine's, which the API pins to the same numbers", () => {
  // s5-api test/engine-lamp-band.test.js pins the engine's settings to these.
  // Change the band and both fail until both say the same.
  // Lit from 21 W since 11 Nov (20 W from 6 Nov, 15 W before).
  assert.deepEqual([LAMP_DARK_BELOW_W, LAMP_LIT_ABOVE_W], [21, 21]);
  // A lantern fault clears only from 50 W (user, 18 Nov 2026).
  assert.equal(LANTERN_FAULT_CLEAR_W, 50);
});

test('the monitoring band: 21 to under 50 W', () => {
  assert.equal(isLanternFaultMonitoringPower(20.9), false, 'still the fault band');
  assert.equal(isLanternFaultMonitoringPower(21), true);
  assert.equal(isLanternFaultMonitoringPower('32.5'), true);
  assert.equal(isLanternFaultMonitoringPower(49.9), true);
  assert.equal(isLanternFaultMonitoringPower(50), false, 'clears from 50 W');
  assert.equal(isLanternFaultMonitoringPower(null), false);
});

test('lit and dark as the engine reads a lamp', () => {
  assert.equal(isLitByPower(13), false, '6AA9 all night: a powered driver, lamp dark');
  assert.equal(isDarkByPower(13), true);
  // D14A, 5 Nov: 16.9 W told ON is a lantern fault, not lit (user, 6 Nov).
  assert.equal(isLitByPower(15), false);
  assert.equal(isLitByPower(16.9), false);
  // Lit from 21 W since 11 Nov: 20 W is still dark.
  assert.equal(isLitByPower(20), false);
  assert.equal(isLitByPower(21), true);
  assert.equal(isLitByPower('171.9'), true);
  assert.equal(isLitByPower(null), false);
  assert.equal(isDarkByPower(null), false, 'no reading is neither');
});

// Formatting a figure for display is not a lamp line.
const ALLOWED = new Set(['utils/formatters.js', 'utils/engineLampBand.js']);
const LAMP_LINE =
  /\b(pwr|power|power_w|active_power|powerW|watts|actualPower|directPower|activePower|rawPower)\b[\w.)\]?]{0,4}\s*(<=|>=|<|>)\s*[1-9]\d*(\.\d+)?\b/;
const NAMED_LINE =
  /\b[A-Z_]*(POWER_ON_WATTS|LAMP_ON_POWER|LIT_MIN_POWER|LANTERN_ON_WATTS|LAMP_ON_CURRENT|FAULT_MAX_POWER|POWER_OFF_MAX)[A-Z_]*\b/;

function sources(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path, base);
    return /\.(js|jsx)$/.test(name) ? [path.slice(base.length + 1)] : [];
  });
}

test('no browser code draws a lit / dark line of its own', () => {
  const root = new URL('../src', import.meta.url).pathname;
  const found = [];
  for (const file of sources(root)) {
    if (ALLOWED.has(file)) continue;
    readFileSync(join(root, file), 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        if (LAMP_LINE.test(line) || NAMED_LINE.test(line))
          found.push(`${file}:${index + 1}: ${line.trim().slice(0, 100)}`);
      });
  }
  assert.deepEqual(found, [], "use src/utils/engineLampBand.js (the engine's band) instead");
});

test('the browser judges no fault from a reading', () => {
  const presentation = readFileSync(
    new URL('../src/utils/streetlightRulePresentation.js', import.meta.url),
    'utf8',
  );
  for (const copy of [
    'hasDayBurnerEvidence',
    'offCommandFailed',
    'getSupplyVoltageProjection',
    'SELMOS_LAMP_ON_POWER_WATTS',
    'V2_VOLTAGE',
  ]) {
    assert.ok(!presentation.includes(copy), `${copy} is back in the browser`);
  }
  const status = readFileSync(new URL('../src/utils/lanternStatus.js', import.meta.url), 'utf8');
  const dayBurner = status.slice(
    status.indexOf('export const isDayBurnerCondition'),
    status.indexOf('const MAX_SNAPSHOT_CLOCK_GRACE_MS'),
  );
  assert.ok(!/vrms|irms|pwr/.test(dayBurner), "a day burner is the engine's R04 alone");
});
