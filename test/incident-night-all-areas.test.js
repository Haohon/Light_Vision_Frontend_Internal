import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildIncidentNightHierarchy,
  incidentNightAreaList,
} from '../src/features/incidents/incidentNightMap.js';

/*
 * User, 1 Dec 2026: the Incidents navigator lists every parliament, at 0 when
 * it had no incident, and has no "Unknown" row.
 */

const record = (parliament, status = 'affected', extra = {}) => ({
  id: `${parliament}-${Math.random()}`,
  parliament,
  group_id: 'G1',
  incident_type: 'lantern_fault',
  status,
  repeated: false,
  ...extra,
});

test('all eleven parliaments are listed, the empty ones at 0 after the rest', () => {
  const hierarchy = buildIncidentNightHierarchy([
    record('Seputeh'),
    record('Seputeh', 'recovered'),
    record('Cheras'),
  ]);
  const areas = incidentNightAreaList(hierarchy);

  assert.equal(areas.length, 11);
  assert.deepEqual(
    areas.slice(0, 2).map((area) => area.parliament),
    ['Seputeh', 'Cheras'],
  );
  const empty = areas.slice(2);
  assert.ok(empty.every((area) => area.total === 0 && area.still_affected === 0));
  assert.ok(empty.every((area) => Array.isArray(area.groups) && area.groups.length === 0));
  const names = empty.map((area) => area.parliament);
  assert.deepEqual(
    names,
    [...names].sort((a, b) => a.localeCompare(b)),
  );
  assert.ok(names.includes('Kepong') && names.includes('Wangsa Maju'));
});

test('records with no real parliament get no "Unknown" row', () => {
  const hierarchy = buildIncidentNightHierarchy([
    record(null),
    record('Kuala Lumpur'),
    record('Batu'),
  ]);
  const areas = incidentNightAreaList(hierarchy);

  assert.equal(areas.length, 11);
  assert.ok(!areas.some((area) => ['Unknown', 'Kuala Lumpur'].includes(area.parliament)));
  assert.equal(areas[0].parliament, 'Batu');
});

test('a "Parlimen X" record counts as X, not as a second X row', () => {
  const areas = incidentNightAreaList(buildIncidentNightHierarchy([record('Parlimen Seputeh')]));
  assert.equal(areas.length, 11);
  assert.equal(areas.filter((area) => /seputeh/i.test(area.parliament)).length, 1);
});

test('while searching, only the empty areas whose name matches are added', () => {
  assert.deepEqual(
    incidentNightAreaList([], 'kep').map((area) => area.parliament),
    ['Kepong'],
  );
  assert.equal(incidentNightAreaList([], 'SP_JDU').length, 0);
});
