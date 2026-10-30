import test from 'node:test';
import assert from 'node:assert/strict';

import { formatElectricalValue, getElectricalTelemetry } from '../src/utils/electricalTelemetry.js';

test('popup electrical telemetry accepts canonical and provider field aliases including zero', () => {
  assert.deepEqual(
    getElectricalTelemetry({
      vrms: 231.25,
      irms: 0,
      active_power: 42.5,
      power_factor: 0.917,
    }),
    {
      voltage: 231.25,
      current: 0,
      power: 42.5,
      powerFactor: 0.917,
      powerFactorSource: '',
    },
  );
});

test('popup electrical telemetry falls back to nested raw readings without inventing values', () => {
  assert.deepEqual(
    getElectricalTelemetry({
      raw_telemetry: {
        raw_vrms: '228.4',
        raw_irms: '0.145',
        raw_pwr: '31.2',
        raw_pf: '0.88',
        power_factor_source: 'provider_raw',
      },
    }),
    {
      voltage: 228.4,
      current: 0.145,
      power: 31.2,
      powerFactor: 0.88,
      powerFactorSource: 'provider_raw',
    },
  );
  assert.equal(formatElectricalValue(null, 2, 'V'), '--');
  assert.equal(formatElectricalValue(230, 2, 'V'), '230 V');
  assert.equal(formatElectricalValue(0.9, 3), '0.9');
});
