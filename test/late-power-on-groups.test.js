import assert from 'node:assert/strict';
import test from 'node:test';

import { buildBlackoutZones } from '../src/features/map/blackoutZones.js';
import {
  getLatePowerOnGroups,
  latePowerOnGroupsInArea,
  latePowerOnGroupsInGroup,
  latePowerOnZoneInputs,
} from '../src/features/map/latePowerOnGroups.js';

/*
| Late power ON groups (user, 2 Nov): the API groups the late lanterns that
| came on together the way blackout groups are found, and the map outlines
| them while Late power ON is the filter. Groups as the API sent them for
| 1 Nov (positions trimmed).
*/

const SP_JPCG = {
  id: 'late:2026-11-01:D9D6',
  name: 'SP_JPCG',
  streets: [{ group_id: 'SP_JPCG', count: 3 }],
  member_count: 3,
  member_ids: ['D9D6', 'D9D7', 'D9D8'],
  power_up_at: '2026-11-01T12:21:01.000Z',
  late_minutes: 81,
  parlimen: 'Parlimen Seputeh',
  parliaments: ['Parlimen Seputeh'],
  positions: [
    [101.65441, 3.06831],
    [101.65471, 3.06851],
    [101.65501, 3.06871],
  ],
};
// Across the Seputeh / Lembah Pantai line.
const BORDER = {
  id: 'late:2026-11-01:9A01',
  name: 'LP_MAAROF + SP_KLS',
  member_count: 4,
  power_up_at: '2026-11-01T11:46:00.000Z',
  late_minutes: 46,
  parlimen: 'Parlimen Lembah Pantai',
  parliaments: ['Parlimen Lembah Pantai', 'Parlimen Seputeh'],
  positions: [
    [101.67, 3.13],
    [101.6703, 3.1302],
    ['x', 3.1],
    [101.6706, 3.1304],
  ],
};
const CHERAS = {
  id: 'late:2026-11-01:519D',
  name: 'JSBESI',
  member_count: 3,
  power_up_at: '2026-11-01T15:03:20.000Z',
  late_minutes: 243,
  parlimen: 'Parlimen Cheras',
  parliaments: ['Parlimen Cheras'],
  positions: [
    [101.70725, 3.11456],
    [101.706957, 3.115007],
    [101.70701, 3.1153],
  ],
};
const GROUPS = [SP_JPCG, BORDER, CHERAS];

test('the groups ride on the summary; an API without them says so', () => {
  assert.equal(getLatePowerOnGroups({ late_power_on: { ready: true, lanterns: 3 } }), null);
  assert.equal(getLatePowerOnGroups({}), null);
  assert.deepEqual(getLatePowerOnGroups({ late_power_on: { groups: GROUPS } }), GROUPS);
});

test('the city view takes every group; an area the groups any of its lanterns is in', () => {
  assert.deepEqual(latePowerOnGroupsInArea(GROUPS, null), GROUPS);
  assert.deepEqual(
    latePowerOnGroupsInArea(GROUPS, 'SEPUTEH').map((group) => group.id),
    [SP_JPCG.id, BORDER.id],
  );
  assert.deepEqual(
    latePowerOnGroupsInArea(GROUPS, 'Parlimen Lembah Pantai').map((group) => group.id),
    [BORDER.id],
  );
  assert.deepEqual(latePowerOnGroupsInArea(null, 'SEPUTEH'), []);
});

test('each group becomes one outline, named with its clock and how late it was', () => {
  const { zones, positions } = latePowerOnZoneInputs(GROUPS);
  assert.deepEqual(zones[0], {
    id: SP_JPCG.id,
    name: 'SP_JPCG',
    count: 3,
    clock: '20:21',
    lateMinutes: 81,
    parlimen: 'Parlimen Seputeh',
    center: null,
  });
  assert.equal(positions.get(BORDER.id).length, 3, 'a position the map cannot place is left out');

  const built = buildBlackoutZones(zones, positions);
  assert.equal(built.labels.length, 3);
  assert.deepEqual(
    built.labels.map((label) => [label.id, label.count, label.lateMinutes]),
    [
      [SP_JPCG.id, 3, 81],
      [BORDER.id, 4, 46],
      [CHERAS.id, 3, 243],
    ],
  );
  assert.equal(built.members.features.length, 9);
  assert.ok(built.zones.features.length >= 3);
});

test('no groups, nothing drawn', () => {
  const { zones, positions } = latePowerOnZoneInputs([]);
  const built = buildBlackoutZones(zones, positions);
  assert.equal(built.labels.length, 0);
  assert.equal(built.zones.features.length, 0);
});

test('a group picked in the left list keeps only its own late lanterns, placed and counted by them', () => {
  // User, 3 Nov: SP_KLS showed Late power ON 18, but the map lit every late
  // group in Seputeh.
  const groups = [
    {
      id: 'late:2026-11-02:7CFD',
      name: 'SP_KLS + SP_JDBK',
      member_count: 4,
      member_ids: ['7CFD', '7CFE', 'A001', 'A002'],
      positions: [
        [1, 1],
        [2, 2],
        [3, 3],
        [4, 4],
      ],
    },
    {
      id: 'late:2026-11-02:B000',
      name: 'SP_JPCG',
      member_count: 3,
      member_ids: ['B000', 'B001', 'B002'],
    },
  ];
  const groupLanterns = [
    { node_id: '7CFD', lng: 101.7, lat: 3.1 },
    { identity_key: '7cfe', lng: 101.71, lat: 3.11 },
    { node_id: '7CFF', lng: 101.72, lat: 3.12 },
  ];
  const positionOf = (lantern) => [lantern.lng, lantern.lat];
  const narrowed = latePowerOnGroupsInGroup(groups, groupLanterns, positionOf);
  assert.equal(narrowed.length, 1, 'SP_JPCG has none of them');
  assert.equal(narrowed[0].member_count, 2);
  assert.deepEqual(narrowed[0].member_ids, ['7CFD', '7CFE']);
  assert.deepEqual(narrowed[0].positions, [
    [101.7, 3.1],
    [101.71, 3.11],
  ]);
});
