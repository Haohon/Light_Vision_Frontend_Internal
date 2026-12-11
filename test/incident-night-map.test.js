import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildIncidentNightHierarchy,
  filterIncidentNightRecords,
  incidentNightBounds,
  incidentNightClock,
  incidentNightGeoJson,
  normalizeIncidentNightResponse,
  summarizeIncidentNightRecords,
} from '../src/features/incidents/incidentNightMap.js';

const feature = (properties, coordinates = [101.7, 3.15]) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties,
});

const RESPONSE = {
  date: '2026-08-19',
  summary: { still_affected: 2, recovered: 1, repeated: 1, total_incidents: 3, impacted_groups: 2 },
  hierarchy: [],
  data: {
    type: 'FeatureCollection',
    features: [
      feature({
        id: 'A1',
        lantern_id: 'JDU-1246',
        parliament: 'Seputeh',
        group_id: 'SP_JDU',
        status: 'affected',
        incident_type: 'lantern_fault',
        type_label: 'Lantern Fault',
        rule_id: 'R08',
        occurrences_window: 3,
        repeated: true,
        history: 'reoccurring',
        fault_runs: 2,
        night_pattern: 'FF??..F',
        lat: 3.15,
        lon: 101.7,
      }),
      feature({
        id: 'A2',
        lantern_id: 'JDU-1250',
        parliament: 'Seputeh',
        group_id: 'SP_JDU',
        status: 'recovered',
        incident_type: 'voltage',
        type_label: 'Under-voltage / Over-voltage',
        rule_id: 'R10',
        occurrences_window: 1,
        history: 'continuous',
        night_pattern: 'FF??FFF',
        lat: 3.151,
        lon: 101.701,
      }),
      feature({
        id: 'B1',
        lantern_id: 'BKT-9',
        parliament: 'Bukit Bintang',
        group_id: 'BB_JSI',
        status: 'affected',
        // An unknown classification must not vanish from the map.
        incident_type: 'not_a_real_type',
        rule_id: 'R99',
        occurrences_window: 2,
        lat: 3.16,
        lon: 101.72,
      }),
    ],
  },
};

test('every faulted lantern survives normalisation as its own record', () => {
  const night = normalizeIncidentNightResponse(RESPONSE);
  assert.equal(night.records.length, 3);
  // Clustering is what this view exists to avoid: three lanterns, three records.
  assert.deepEqual(
    night.records.map((record) => record.id),
    ['A1', 'A2', 'B1'],
  );
  assert.equal(night.records[0].repeated, true);
  assert.equal(night.records[0].history, 'reoccurring');
  // A record without a history (an older API) reads as New, never Reoccurring.
  assert.equal(night.records[2].history, 'new');
  assert.equal(night.records[2].repeated, false);
  assert.equal(night.records[1].status, 'recovered');
  // An unrecognised backend type degrades to "other" rather than breaking the icon lookup.
  assert.equal(night.records[2].incident_type, 'other');
});

test('an empty or missing payload yields an empty night instead of throwing', () => {
  const night = normalizeIncidentNightResponse(null);
  assert.deepEqual(night.records, []);
  assert.equal(night.summary.still_affected, 0);
});

test('filters narrow by scope, type, state and free text together', () => {
  const { records } = normalizeIncidentNightResponse(RESPONSE);

  assert.equal(filterIncidentNightRecords(records, { parliament: 'Seputeh' }).length, 2);
  assert.equal(filterIncidentNightRecords(records, { groupId: 'SP_JDU' }).length, 2);
  assert.equal(filterIncidentNightRecords(records, { state: 'recovered' }).length, 1);
  assert.equal(filterIncidentNightRecords(records, { state: 'affected' }).length, 2);
  // The last nights are a second filter that combines with the status one.
  assert.equal(filterIncidentNightRecords(records, { history: 'reoccurring' }).length, 1);
  assert.equal(filterIncidentNightRecords(records, { history: 'continuous' }).length, 1);
  assert.equal(
    filterIncidentNightRecords(records, { state: 'recovered', history: 'reoccurring' }).length,
    0,
  );
  assert.equal(filterIncidentNightRecords(records, { type: 'voltage' }).length, 1);
  assert.equal(filterIncidentNightRecords(records, { query: 'jdu-1246' })[0].id, 'A1');
  assert.equal(
    filterIncidentNightRecords(records, { parliament: 'Seputeh', type: 'lantern_fault' }).length,
    1,
  );
});

test('the hierarchy counts agree with the records it was built from', () => {
  const { records } = normalizeIncidentNightResponse(RESPONSE);
  const hierarchy = buildIncidentNightHierarchy(records);

  assert.equal(hierarchy.length, 2);
  // Parliaments are ordered by what still needs attention.
  assert.equal(hierarchy[0].parliament, 'Seputeh');
  assert.equal(hierarchy[0].still_affected, 1);
  assert.equal(hierarchy[0].recovered, 1);
  assert.equal(hierarchy[0].repeated, 1);

  const group = hierarchy[0].groups[0];
  assert.equal(group.group_id, 'SP_JDU');
  assert.equal(group.total, 2);
  assert.deepEqual(group.types.map((type) => [type.type, type.total]).sort(), [
    ['lantern_fault', 1],
    ['voltage', 1],
  ]);

  const totals = summarizeIncidentNightRecords(records);
  assert.equal(totals.still_affected, 2);
  assert.equal(totals.recovered, 1);
  assert.equal(totals.groups.size, 2);
  assert.equal(totals.new + totals.continuous + totals.reoccurring, totals.total);
  assert.deepEqual([totals.new, totals.continuous, totals.reoccurring], [1, 1, 1]);
});

test('each record becomes one unclustered status light with its glyph', () => {
  const { records } = normalizeIncidentNightResponse(RESPONSE);
  const geoJson = incidentNightGeoJson(records, 'A2');

  assert.equal(geoJson.features.length, records.length);
  const [reoccurringMarker, recoveredMarker, affectedMarker] = geoJson.features;

  // The light's colour is how the night ended (`status`); the history is a
  // ring on a layer of its own; zoomed in, the glyph is the incident type, or
  // a check once recovered.
  assert.equal(reoccurringMarker.properties.glyph, 'incident-night-glyph-lantern_fault');
  assert.equal(reoccurringMarker.properties.history, 'reoccurring');
  assert.equal(recoveredMarker.properties.status, 'recovered');
  assert.equal(recoveredMarker.properties.glyph, 'incident-night-glyph-recovered');
  assert.equal(affectedMarker.properties.glyph, 'incident-night-glyph-other');
  assert.equal('pin' in affectedMarker.properties, false);

  assert.equal(recoveredMarker.properties.selected, true);
  assert.equal(affectedMarker.properties.selected, false);
  // The shared map tooltip keys off this marker kind.
  assert.equal(affectedMarker.properties.marker_kind, 'incident_lantern');
});

test('New and Reoccurring labels carry when the fault began, in Malaysia time', () => {
  // 11:09 UTC is 19:09 in Kuala Lumpur.
  assert.equal(incidentNightClock('2026-12-03T11:09:12.000Z'), '19:09');
  assert.equal(incidentNightClock('2026-12-03T17:23:00.000Z'), '01:23');
  assert.equal(incidentNightClock(null), '');
  assert.equal(incidentNightClock('not a time'), '');
  const night = normalizeIncidentNightResponse({
    data: {
      features: [
        feature({
          id: 'N1',
          lantern_id: 'RAMAH-1',
          group_id: 'SP_RAMAH',
          status: 'affected',
          incident_type: 'lantern_fault',
          history: 'new',
          detected_at: '2026-12-03T11:09:12.000Z',
          lat: 3.0785,
          lon: 101.6852,
        }),
      ],
    },
  });
  assert.equal(incidentNightGeoJson(night.records).features[0].properties.clock, '19:09');
});

test('markers without coordinates are dropped instead of landing on null island', () => {
  const night = normalizeIncidentNightResponse({
    data: {
      features: [
        feature(
          { id: 'X', status: 'affected', incident_type: 'lantern_fault', lat: null, lon: null },
          [],
        ),
      ],
    },
  });
  assert.equal(night.records.length, 1);
  assert.equal(incidentNightGeoJson(night.records).features.length, 0);
});

/*
 * Two of 4,470 features in a live night carried (0, 0). Number(null) is 0
 * rather than NaN, so a plain isFinite check let them through: they plotted off
 * the west coast of Africa, and a fitBounds over the record set ran from null
 * island to Kuala Lumpur and pulled the camera back to the whole globe.
 */
test('null-island coordinates are excluded from the incident bounds', () => {
  const records = [
    { lon: 101.6869, lat: 3.139 },
    { lon: 101.7602, lat: 3.2406 },
    { lon: 0, lat: 0 },
  ];
  const bounds = incidentNightBounds(records);

  assert.equal(bounds.west, 101.6869, 'a 0 longitude must not widen the bounds');
  assert.equal(bounds.south, 3.139, 'a 0 latitude must not widen the bounds');
  assert.equal(bounds.east, 101.7602);
  assert.equal(bounds.north, 3.2406);
});

test('a record set with no usable coordinates has no bounds', () => {
  assert.equal(incidentNightBounds([{ lon: 0, lat: 0 }]), null);
  assert.equal(incidentNightBounds([{ lon: null, lat: null }]), null);
  assert.equal(incidentNightBounds([]), null);
});

test('the night strip and its words follow the API pattern (user, 3 Dec 2026)', async () => {
  const { incidentNightPatternCells, incidentNightHistoryWords } = await import(
    '../src/features/incidents/incidentNightMap.js'
  );
  const cells = incidentNightPatternCells('FF??..F', '2026-12-01');
  assert.deepEqual(
    cells.map((cell) => [cell.label, cell.state]),
    [
      ['25 Nov', 'fault'],
      ['26 Nov', 'fault'],
      ['27 Nov', 'unknown'],
      ['28 Nov', 'unknown'],
      ['29 Nov', 'clean'],
      ['30 Nov', 'clean'],
      ['1 Dec', 'fault'],
    ],
  );
  assert.equal(cells[6].selected, true);
  assert.equal(
    incidentNightHistoryWords(
      { history: 'reoccurring', fault_runs: 2, night_pattern: 'FF??..F' },
      '2026-12-01',
    ),
    'Faulty 25 Nov to 26 Nov, clean 29 Nov to 30 Nov, faulty again 1 Dec. Came back 1 time after a clean night.',
  );
  assert.equal(
    incidentNightHistoryWords({ history: 'continuous', night_pattern: 'FF??FFF' }, '2026-12-01'),
    'Faulty on every night with data since 25 Nov, with no clean night in between.',
  );
  assert.equal(
    incidentNightHistoryWords({ history: 'new', night_pattern: '..??..F' }, '2026-12-01'),
    'First fault in this window. Clean on 25 Nov, 26 Nov, 29 Nov, 30 Nov.',
  );
});
