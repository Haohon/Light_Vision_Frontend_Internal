import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTelemetryTableRows,
  isEmptyTelemetryValue,
} from '../src/features/map/lanternTelemetryTable.js';

// What flattenRawTelemetry hands the drawer: [field, stringValue], nulls as 'null'.
const selmosEntries = [
  ['time_stamp', '2026-09-28T01:26:51.000Z'],
  ['dc_status', 'null'],
  ['vrms', '0.38'],
  ['irms', '0.002'],
  ['pwr', '0'],
  ['pf', 'null'],
  ['node_id', '94D6'],
  ['ack_code', 'H1'],
  ['msg_id', '4471'],
  ['siv', 'null'],
  ['hdop', 'null'],
  ['gps_timefix', 'null'],
  ['ac_status', '0'],
  ['zcd', '1'],
  ['vsensor', '0'],
  ['off_ctrl', '1'],
  ['on_ctrl', '0'],
  ['dim_ctrl', '0'],
  ['auto_profile', '2'],
  ['ctrl_mode', '1'],
  ['lamp_ctrl', '2'],
  ['queue_msg', '0'],
];

const byLabel = (rows) => Object.fromEntries(rows.map((row) => [row.label, row]));

test('every documented SELMOS field gets a named row, electrical first', () => {
  const { readings, others } = buildTelemetryTableRows(selmosEntries);
  assert.equal(readings.length, selmosEntries.length);
  assert.equal(others.length, 0);
  assert.deepEqual(
    readings.slice(0, 4).map((row) => row.label),
    ['Voltage', 'Current', 'Power', 'Power factor'],
  );
  // The mock-up puts the reading time last; so does the table.
  assert.equal(readings[readings.length - 1].label, 'Reading time');
});

test('electrical readings carry units and fixed decimals', () => {
  const rows = byLabel(buildTelemetryTableRows(selmosEntries).readings);
  assert.deepEqual([rows.Voltage.value, rows.Voltage.unit], ['0.38', 'V']);
  assert.deepEqual([rows.Current.value, rows.Current.unit], ['0.002', 'A']);
  assert.deepEqual([rows.Power.value, rows.Power.unit], ['0.00', 'W']);
  assert.equal(rows['Power factor'].unit, '');
});

test("a switched-off lantern's fraction of a volt is not given a status", () => {
  // Calling 0.38 V "low" would be wrong on every lantern switched off for the day.
  const rows = byLabel(buildTelemetryTableRows(selmosEntries).readings);
  assert.equal(rows.Voltage.status, '');
  assert.equal(rows.Power.status, '');
});

test('coded registers are decoded from their documented tables only', () => {
  const rows = byLabel(buildTelemetryTableRows(selmosEntries).readings);
  assert.equal(rows['Message type'].status, 'Server polling');
  // lamp_ctrl is tri-state: 2 is DIM, not "truthy therefore ON".
  assert.equal(rows['Lamp command'].status, 'Commanded DIM');
  assert.deepEqual([rows['Mains supply'].status, rows['Mains supply'].tone], ['No mains', 'bad']);
  // The bit alone is not a fault: only the engine's layer 3 (R05) is.
  assert.deepEqual(
    [rows['Voltage sensor'].status, rows['Voltage sensor'].tone],
    ['Reports 0, not a fault', null],
  );
  const failed = byLabel(
    buildTelemetryTableRows(selmosEntries, { voltageSensorFailed: true }).readings,
  );
  assert.deepEqual(
    [failed['Voltage sensor'].status, failed['Voltage sensor'].tone],
    ['Failed (Node degraded)', 'bad'],
  );
  // ctrl_mode 1 is manual control: measured against the E4 acknowledgement.
  assert.deepEqual(
    [rows['Control mode'].status, rows['Control mode'].tone],
    ['Manual control', 'warn'],
  );
  // Single status-byte bits are shown as sent.
  assert.equal(rows['Off control'].status, '');
  assert.equal(rows['Off control'].unit, '');
});

test('empty values are flagged, not printed as the word null', () => {
  const rows = byLabel(buildTelemetryTableRows(selmosEntries).readings);
  assert.equal(rows['Power factor'].empty, true);
  assert.equal(rows['Power factor'].value, '');
  assert.equal(rows['Power factor'].status, '');
  ['null', 'undefined', '', null, undefined].forEach((value) =>
    assert.equal(isEmptyTelemetryValue(value), true),
  );
  ['0', 'false', 'H1'].forEach((value) => assert.equal(isEmptyTelemetryValue(value), false));
});

test('compact hex ACK codes and the FAKE placeholder decode', () => {
  const status = (code) => buildTelemetryTableRows([['ack_code', code]]).readings[0].status;
  assert.equal(status('31'), 'Power cut');
  assert.equal(status('0x32'), 'Fault');
  assert.equal(status('E2'), 'Power cut');
  assert.equal(status('FAKE'), 'Provider placeholder');
  assert.equal(status('ZZ'), '');
});

test('the first non-empty spelling of a reading wins; the others stay listed raw', () => {
  const { readings, others } = buildTelemetryTableRows([
    ['pwr', 'null'],
    ['power_w', '174.4'],
    ['vrms', '244.6'],
    ['voltage', '244.47'],
  ]);
  const rows = byLabel(readings);
  assert.deepEqual([rows.Power.field, rows.Power.value], ['power_w', '174.40']);
  assert.deepEqual([rows.Voltage.field, rows.Voltage.value], ['vrms', '244.60']);
  assert.deepEqual(
    others.map((row) => row.field),
    ['pwr', 'voltage'],
  );
});

test('a canonical heartbeat keeps every field, unknown ones under their raw names', () => {
  const entries = [
    ['node_id', '9810'],
    ['status', 'H1'],
    ['ack_code', 'H1'],
    ['vrms', '235.25'],
    ['irms', '0.786'],
    ['pwr', '180.5'],
    ['pf', 'null'],
    ['lat', '3.071846667'],
    ['ts_ms', '1790549256000'],
    ['status_counts_24h.H1', '0'],
  ];
  const { readings, others } = buildTelemetryTableRows(entries);
  assert.equal(readings.length + others.length, entries.length);
  assert.deepEqual(
    others.map((row) => row.field),
    ['status', 'lat', 'status_counts_24h.H1'],
  );
  assert.equal(others[0].label, 'status');
  assert.equal(byLabel(readings)['Reading time'].field, 'ts_ms');
});

test("time fields use the drawer's formatter and fall back to the value as sent", () => {
  const formatted = buildTelemetryTableRows([['ts_ms', '1790549256000']], {
    formatTimestamp: (value) => `formatted:${value}`,
  }).readings[0];
  assert.equal(formatted.value, 'formatted:1790549256000');

  const unreadable = buildTelemetryTableRows([['time_stamp', 'not a time']], {
    formatTimestamp: () => null,
  }).readings[0];
  assert.equal(unreadable.value, 'not a time');
});

test('a power factor derived from P / (V x I) says so', () => {
  const derived = buildTelemetryTableRows([['pf', '0.979']], { powerFactorSource: 'derived_pv_i' })
    .readings[0];
  assert.equal(derived.status, 'Calculated from P ÷ (V × I)');
  const reported = buildTelemetryTableRows([['pf', '0.979']], { powerFactorSource: 'reported' })
    .readings[0];
  assert.equal(reported.status, '');
});

test('malformed input never throws', () => {
  assert.deepEqual(buildTelemetryTableRows(undefined), { readings: [], others: [] });
  assert.deepEqual(buildTelemetryTableRows(null), { readings: [], others: [] });
  assert.deepEqual(
    buildTelemetryTableRows([null, 'x', ['vrms']]).readings.map((row) => row.empty),
    [true],
  );
});
