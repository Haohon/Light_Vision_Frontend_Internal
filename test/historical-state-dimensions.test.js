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
