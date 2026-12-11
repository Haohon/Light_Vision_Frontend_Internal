import assert from 'node:assert/strict';
import test from 'node:test';

import {
  countForToken,
  countForTokens,
  countHistoricalRecords,
  decodeHistoricalPoints,
  historicalIssueStateOf,
  historicalPresentationFor,
  matchesHistoricalFilter,
} from '../src/features/map/historicalStateDimensions.js';
import { STATE_FILTER } from '../src/features/map/stateDimensions.js';

// The Historical right panel reads the API's classification of the hour
// (user spec 2026-10-20); these are the live panel's rows over those tokens.
const FIELDS = [
  'identity_key',
  'lantern_id',
  'node_id',
  'eui64',
  'group_id',
  'lat',
  'lng',
  'operating',
  'inferred',
  'device',
  'site',
  'lifecycle',
  'newly_installed',
  'control_target',
  'control_source',
  'rule_id',
  'fresh',
  'late_power_on_min',
  'field_report_type',
  'blackout_group_id',
];
const DEFAULTS = {
  identity_key: 'A1',
  lantern_id: 'A1',
  node_id: 'A1',
  group_id: 'G1',
  lat: 3.1,
  lng: 101.7,
  operating: 'ON',
  control_target: 'ON',
  control_source: 'TIMETABLE',
};
const row = (overrides = {}) =>
  FIELDS.map((field) => (field in overrides ? overrides[field] : (DEFAULTS[field] ?? null)));

test('points decode into records the map helpers can draw', () => {
  const [record, outOfService] = decodeHistoricalPoints(FIELDS, [
    row(),
    row({ identity_key: 'A2', operating: 'LIFECYCLE', lifecycle: 'PROJECT' }),
  ]);
  assert.equal(record.lng, 101.7);
  assert.equal(record.lon, 101.7);
  assert.equal(record.field_report_id, undefined);
  assert.equal(outOfService.field_report_id, true);
});

test('every row of the live panel has its filter', () => {
  const [lit, dark, sensor, cut, late, project] = decodeHistoricalPoints(FIELDS, [
    row(),
    row({
      identity_key: 'B',
      operating: 'OFF',
      device: 'LANTERN',
      control_source: 'MANUAL',
      control_target: 'OFF',
    }),
    row({ identity_key: 'C', device: 'NODE', site: 'UNDER_VOLTAGE' }),
    row({ identity_key: 'D', operating: 'OFF', site: 'GROUP_POWER_LOSS', blackout_group_id: 9 }),
    row({ identity_key: 'E', site: 'LATE_POWER_ON' }),
    row({
      identity_key: 'F',
      operating: 'LIFECYCLE',
      lifecycle: 'PROJECT',
      control_target: null,
      control_source: null,
    }),
  ]);
  assert.ok(matchesHistoricalFilter(lit, STATE_FILTER.ON));
  assert.ok(matchesHistoricalFilter(dark, STATE_FILTER.DEVICE_LANTERN));
  assert.ok(matchesHistoricalFilter(dark, STATE_FILTER.CONTROL_MANUAL));
  assert.ok(matchesHistoricalFilter(dark, STATE_FILTER.CONTROL_OFF));
  assert.ok(matchesHistoricalFilter(sensor, STATE_FILTER.DEVICE_NODE));
  assert.ok(matchesHistoricalFilter(sensor, STATE_FILTER.SITE_VOLTAGE));
  assert.ok(matchesHistoricalFilter(cut, STATE_FILTER.SITE_GROUP_POWER_LOSS));
  assert.ok(matchesHistoricalFilter(late, STATE_FILTER.SITE_LATE_POWER_ON));
  assert.ok(matchesHistoricalFilter(project, STATE_FILTER.OUT_OF_SERVICE));
  assert.ok(matchesHistoricalFilter(project, STATE_FILTER.LIFECYCLE_PROJECT));
  assert.ok(!matchesHistoricalFilter(project, STATE_FILTER.CONTROL_TIMETABLE));
  assert.equal(historicalIssueStateOf(cut), 'BLACKOUT');
  assert.equal(historicalIssueStateOf(dark), 'LANTERN_FAULT');
});

test('a filter is drawn the way the live map draws it', () => {
  assert.deepEqual(historicalPresentationFor([]), { presentation: 'operating', filters: false });
  assert.equal(historicalPresentationFor([STATE_FILTER.DEVICE_NODE]).presentation, 'highlight');
  assert.equal(historicalPresentationFor([STATE_FILTER.DEVICE_NODE]).filters, false);
  assert.equal(historicalPresentationFor([STATE_FILTER.SITE_GROUP_POWER_LOSS]).filters, true);
  assert.equal(historicalPresentationFor([STATE_FILTER.ON]).filters, true);
  assert.equal(historicalPresentationFor([STATE_FILTER.CONTROL_DIM]).presentation, 'operating');
});

test('the counts are the set each filter shows', () => {
  const records = decodeHistoricalPoints(FIELDS, [
    row(),
    row({ identity_key: 'B', operating: 'OFF', device: 'LANTERN', fresh: true }),
    row({ identity_key: 'D', operating: 'OFF', site: 'GROUP_POWER_LOSS', blackout_group_id: 9 }),
    row({ identity_key: 'E', site: 'LATE_POWER_ON', group_id: 'G2' }),
  ]);
  const counts = countHistoricalRecords(records);
  assert.equal(counts.total, 4);
  assert.equal(counts.fresh, 1);
  assert.equal(counts.operating.OFF, 2);
  assert.equal(counts.blackoutGroups, 1);
  assert.equal(counts.latePowerOnStreets, 1);
  for (const [token, value] of [
    [STATE_FILTER.OFF, counts.operating.OFF],
    [STATE_FILTER.DEVICE_LANTERN, counts.device.LANTERN],
    [STATE_FILTER.CONTROL_ON, counts.control.ON],
  ]) {
    assert.equal(
      records.filter((record) => matchesHistoricalFilter(record, token)).length,
      value,
      token,
    );
  }
});

// The chart of a picked row plots countForToken of each hour's counts, so its
// point at the reviewed hour must be the row's own figure: the lanterns the
// filter shows, or the groups for Group power loss (user, 2026-10-20).
test('a picked row charts the number its filter shows', () => {
  const records = decodeHistoricalPoints(FIELDS, [
    row(),
    row({
      identity_key: 'B',
      operating: 'OFF',
      device: 'LANTERN',
      control_source: 'MANUAL',
      control_target: 'OFF',
    }),
    row({ identity_key: 'C', device: 'NODE', site: 'UNDER_VOLTAGE', control_target: 'DIM' }),
    row({ identity_key: 'D', operating: 'OFF', site: 'GROUP_POWER_LOSS', blackout_group_id: 9 }),
    row({ identity_key: 'D2', operating: 'OFF', site: 'GROUP_POWER_LOSS', blackout_group_id: 9 }),
    row({ identity_key: 'E', site: 'LATE_POWER_ON', newly_installed: true }),
    row({
      identity_key: 'F',
      operating: 'LIFECYCLE',
      lifecycle: 'ACCIDENT',
      control_target: null,
      control_source: null,
    }),
    row({ identity_key: 'G', operating: 'UNKNOWN', site: 'OVER_VOLTAGE', device: 'LANTERN' }),
    row({ identity_key: 'H', operating: 'OFF', site: 'POWER_LOSS' }),
  ]);
  const counts = countHistoricalRecords(records);
  for (const token of Object.values(STATE_FILTER)) {
    if (token === STATE_FILTER.SITE_GROUP_POWER_LOSS || token === STATE_FILTER.LIFECYCLE_REVIEW_DUE)
      continue;
    const shown = records.filter((record) => matchesHistoricalFilter(record, token)).length;
    if (countForToken(counts, token) === null) continue;
    assert.equal(countForToken(counts, token), shown, token);
  }
  assert.equal(countForToken(counts, STATE_FILTER.SITE_GROUP_POWER_LOSS), 1);
  // H alone plus D and D2 in the group: every lantern that lost power.
  assert.equal(countForToken(counts, STATE_FILTER.SITE_POWER_LOSS), 3);
  assert.equal(countForToken(counts, STATE_FILTER.SITE_VOLTAGE), 2);
  assert.equal(countForTokens(counts, [STATE_FILTER.DEVICE_LANTERN, STATE_FILTER.DEVICE_NODE]), 3);
  assert.equal(countForToken(null, STATE_FILTER.ON), null);
  assert.equal(countForTokens(counts, []), null);
});

// Node degraded (user, 27 Oct): its own row in Historical as on the live map,
// drawn red as the node problem it is.
test('Historical: a Node degraded lantern has its own row and is drawn as a node fault', () => {
  const records = [
    { identity_key: 'D1', operating: 'ON', device: 'NODE_DEGRADED' },
    { identity_key: 'N1', operating: 'OFF', device: 'NODE' },
  ];
  assert.equal(historicalIssueStateOf(records[0]), 'NODE_FAULT');
  const counts = countHistoricalRecords(records);
  assert.equal(counts.device.NODE_DEGRADED, 1);
  assert.equal(counts.device.NODE, 1);
  assert.equal(countForToken(counts, STATE_FILTER.DEVICE_NODE_DEGRADED), 1);
  assert.deepEqual(
    records
      .filter((r) => matchesHistoricalFilter(r, STATE_FILTER.DEVICE_NODE_DEGRADED))
      .map((r) => r.identity_key),
    ['D1'],
  );
  assert.deepEqual(
    records
      .filter((r) => matchesHistoricalFilter(r, STATE_FILTER.DEVICE_NODE))
      .map((r) => r.identity_key),
    ['N1'],
  );
});

// The API's own field order takes the one-literal-per-lantern decoder (20 Nov
// 2026: the city's ~40,000 lanterns took 220-300 ms field by field). It must
// give exactly what the field-by-field fill gave.
const API_FIELDS = [...FIELDS, 'last_heartbeat_at'];
const referenceDecode = (fields, points) =>
  points.map((values, index) => {
    const record = {};
    fields.forEach((field, column) => {
      record[field] = values[column] ?? null;
    });
    record.id = record.identity_key;
    record.lon = record.lng;
    record.historical_index = index;
    if (record.lifecycle) record.field_report_id = true;
    return record;
  });

test('the API field order decodes exactly as the field-by-field fill did', () => {
  const points = [
    [...row(), '2026-11-19T12:00:00.000Z'],
    [...row({ identity_key: 'A2', operating: 'LIFECYCLE', lifecycle: 'PROJECT' }), null],
    [...row({ identity_key: 'A3', device: 'LANTERN', rule_id: 'R08', fresh: true }), undefined],
    ['A4', 'A4'],
  ];
  // An API from before 27 Nov 2026 sends no review_due: none is due.
  assert.deepEqual(
    decodeHistoricalPoints(API_FIELDS, points),
    referenceDecode(API_FIELDS, points).map((record) => ({ ...record, review_due: null })),
  );
  const [, outOfService, , short] = decodeHistoricalPoints(API_FIELDS, points);
  assert.equal(outOfService.field_report_id, true);
  assert.equal('field_report_id' in short, false);
  assert.equal(short.lng, null);
  assert.equal(short.last_heartbeat_at, null);
});

test('an unknown field order still decodes by name', () => {
  const fields = [...API_FIELDS].reverse();
  const points = [[...row({ identity_key: 'B1', lng: 101.5 }), 'x'].reverse()];
  const [record] = decodeHistoricalPoints(fields, points);
  assert.deepEqual(record, referenceDecode(fields, points)[0]);
  assert.equal(record.identity_key, 'B1');
  assert.equal(record.lon, 101.5);
});

// Since 27 Nov 2026 the API sends review_due last: the Pending Review row
// counted 0 (and its filter showed nothing) whenever the lanterns were here,
// though the API's own counts had 16.
const API_FIELDS_WITH_REVIEW = [...API_FIELDS, 'review_due'];

test('the API field order with review_due decodes as the field-by-field fill did', () => {
  const points = [
    [...row(), '2026-11-19T12:00:00.000Z', null],
    [...row({ identity_key: 'R2', operating: 'LIFECYCLE', lifecycle: 'PROJECT' }), null, true],
  ];
  assert.deepEqual(
    decodeHistoricalPoints(API_FIELDS_WITH_REVIEW, points),
    referenceDecode(API_FIELDS_WITH_REVIEW, points),
  );
});

test('a lantern due for review counts in Pending Review and its filter shows it', () => {
  const records = decodeHistoricalPoints(API_FIELDS_WITH_REVIEW, [
    [...row({ identity_key: 'P1', operating: 'LIFECYCLE', lifecycle: 'PROJECT' }), null, true],
    [...row({ identity_key: 'P2', operating: 'LIFECYCLE', lifecycle: 'PROJECT' }), null, null],
  ]);
  assert.equal(countHistoricalRecords(records).lifecycleReviewDue, 1);
  assert.deepEqual(
    records
      .filter((record) => matchesHistoricalFilter(record, STATE_FILTER.LIFECYCLE_REVIEW_DUE))
      .map((record) => record.identity_key),
    ['P1'],
  );
});
