import assert from 'node:assert/strict';
import test from 'node:test';

import { buildMapCellZones } from '../src/features/map/blackoutZones.js';
import { getHexBin, mapHexCell } from '../src/features/map/mapGeoJson.js';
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
    lastClock: null,
    lateMinutes: 81,
    lateMinutesMax: null,
    gateways: [],
    parlimen: 'Parlimen Seputeh',
    center: null,
  });
  assert.equal(positions.get(BORDER.id).length, 3, 'a position the map cannot place is left out');

  const built = buildMapCellZones(zones, positions, { radiusM: 45 });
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

// User, 5 Nov ("group as a whole group"): a group's first and last power-up,
// its delay range and gateways reach the pin.
test('a whole group carries its power-up span, delay range and gateways', () => {
  const { zones } = latePowerOnZoneInputs([
    {
      ...SP_JPCG,
      power_up_at: '2026-11-04T17:09:05.000Z',
      last_power_up_at: '2026-11-04T18:49:00.000Z',
      late_minutes: 369,
      late_minutes_max: 469,
      gateways: ['s3-gw-108'],
    },
  ]);
  assert.equal(zones[0].clock, '01:09');
  assert.equal(zones[0].lastClock, '02:49');
  assert.equal(zones[0].lateMinutesMax, 469);
  assert.deepEqual(zones[0].gateways, ['s3-gw-108']);
});

// The centre of cell (q, r), as [lng, lat].
const cellCentre = (q, r) => {
  const ring = mapHexCell(q, r, 45).ring.slice(0, 6);
  return [
    ring.reduce((sum, point) => sum + point[0], 0) / 6,
    ring.reduce((sum, point) => sum + point[1], 0) / 6,
  ];
};

test("one group's patches up to bridgeCells apart are drawn as one, the cells between filled but not drawn", () => {
  const { key } = getHexBin(101.70725, 3.11456, 45);
  const [q0, r0] = key.split(',').map(Number);
  // Two lanterns in one cell, a third three cells east: two empty cells between.
  const near = [cellCentre(q0, r0), cellCentre(q0, r0), cellCentre(q0 + 3, r0)];
  const group = { id: 'g', name: 'G', count: 3 };
  const positions = new Map([['g', near]]);
  const plain = buildMapCellZones([group], positions, { radiusM: 45 });
  assert.equal(plain.zones.features.length, 2, 'without bridging: two lines');
  const bridged = buildMapCellZones([group], positions, { radiusM: 45, bridgeCells: 4 });
  assert.equal(bridged.zones.features.length, 1, 'bridged: one line');
  assert.equal(bridged.hexes.features.length, 2, 'only the cells holding lanterns are drawn');
  assert.equal(bridged.members.features.length, 3);

  // Six cells apart -- linked only by a gateway: each patch keeps its line.
  const far = new Map([['g', [cellCentre(q0, r0), cellCentre(q0, r0), cellCentre(q0 + 6, r0)]]]);
  assert.equal(
    buildMapCellZones([group], far, { radiusM: 45, bridgeCells: 4 }).zones.features.length,
    2,
  );

  // Two groups' patches are not bridged to each other.
  const two = new Map([
    ['a', [cellCentre(q0, r0)]],
    ['b', [cellCentre(q0 + 3, r0)]],
  ]);
  assert.equal(
    buildMapCellZones(
      [
        { id: 'a', name: 'A', count: 1 },
        { id: 'b', name: 'B', count: 1 },
      ],
      two,
      { radiusM: 45, bridgeCells: 4 },
    ).zones.features.length,
    2,
  );
});

test('no groups, nothing drawn', () => {
  const { zones, positions } = latePowerOnZoneInputs([]);
  const built = buildMapCellZones(zones, positions, { radiusM: 45 });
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

/*
| 4 Nov (user): a late power ON outline is the map's own 45 m cells --
| getHexBin's grid, the 3D issue columns' cells, the ones the API finds a
| lantern's peers in -- that hold a late lantern, every group in one layer:
| "those inside and covered by the outside need no overlapping circle or
| area, just show one layer", and each lantern only a small ring.
*/
const cellOf = (q, r) => mapHexCell(q, r, 45).center;
const cellKeys = (built) => built.hexes.features.map((cell) => cell.properties.cell).sort();
const lineOf = (zone) => zone.geometry.coordinates[0];

// Flat metres round KL, enough for distances of a few hundred metres.
const toMetres = ([lng, lat]) => [lng * 111320 * Math.cos((3.14 * Math.PI) / 180), lat * 111320];
const insideRing = (ring, point) => {
  const [x, y] = toMetres(point);
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [xi, yi] = toMetres(ring[index]);
    const [xj, yj] = toMetres(ring[previous]);
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const distanceToLine = (ring, point) => {
  const [x, y] = toMetres(point);
  let best = Infinity;
  for (let index = 1; index < ring.length; index += 1) {
    const [ax, ay] = toMetres(ring[index - 1]);
    const [bx, by] = toMetres(ring[index]);
    const along = Math.max(
      0,
      Math.min(
        1,
        ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2),
      ),
    );
    best = Math.min(best, Math.hypot(x - (ax + along * (bx - ax)), y - (ay + along * (by - ay))));
  }
  return best;
};
// Every corner of the cells inside the line, and clear of it.
const assertCellsInside = (line, keys, clearM = 5) => {
  for (const key of keys) {
    const [q, r] = key.split(',').map(Number);
    for (const corner of mapHexCell(q, r, 45).ring) {
      assert.ok(insideRing(line, corner), `${key} corner outside the line`);
      const clear = distanceToLine(line, corner);
      assert.ok(clear >= clearM, `${key} corner ${clear.toFixed(1)} m from the line`);
    }
  }
};

test('groups sharing or touching cells are one patch inside one line, each cell drawn once', () => {
  const zones = [
    { id: 'late:a', name: 'A', count: 3 },
    { id: 'late:b', name: 'B', count: 2 },
    { id: 'late:far', name: 'Far', count: 1 },
  ];
  const positions = new Map([
    // A in two touching cells; B inside A's second cell and the next one along.
    ['late:a', [cellOf(234, 305), cellOf(235, 305), cellOf(235, 305)]],
    ['late:b', [cellOf(235, 305), cellOf(236, 305)]],
    ['late:far', [cellOf(240, 300)]],
  ]);
  const built = buildMapCellZones(zones, positions, { radiusM: 45 });
  assert.deepEqual(cellKeys(built), ['234,305', '235,305', '236,305', '240,300']);
  assert.equal(built.zones.features.length, 2, 'A and B make one line; Far its own');
  const [row, far] = built.zones.features
    .map((zone) => zone.geometry.coordinates)
    .sort((a, b) => b[0].length - a[0].length);
  // One rounded line round each patch, clear of its cells, no hole.
  assert.equal(row.length, 1);
  assertCellsInside(row[0], ['234,305', '235,305', '236,305']);
  assertCellsInside(far[0], ['240,300']);
  assert.ok(far[0].length > 7, 'rounded, not the cell itself');
  // Every lantern keeps its ring; every group its card, on its own cells.
  assert.equal(built.members.features.length, 6);
  assert.deepEqual(
    built.labels.map((label) => label.id),
    ['late:a', 'late:b', 'late:far'],
  );
  const ownTops = [mapHexCell(235, 305, 45).ring[1], mapHexCell(236, 305, 45).ring[1]];
  assert.ok(
    ownTops.some((top) => top.every((value, index) => value === built.labels[1].top[index])),
    "B's card stands on the top of one of B's own cells",
  );
});

test('the 137C group, members 96 m apart in touching cells, is one line (3 Nov)', () => {
  const group = {
    id: 'late:2026-11-03:C8AB',
    name: 'SP_S2/137C + SP_JMME + SP_2/138B',
    member_count: 10,
    power_up_at: '2026-11-03T13:40:02.000Z',
    late_minutes: 160,
    positions: [
      [101.671713, 3.085737],
      [101.67091, 3.084862],
      [101.672125, 3.084688],
      [101.672385, 3.084278],
      [101.672862, 3.08432],
      [101.671045, 3.084589],
      [101.670883, 3.084842],
      [101.670545, 3.085415],
      [101.670695, 3.085162],
      [101.671697, 3.08522],
    ],
  };
  const { zones, positions } = latePowerOnZoneInputs([group]);
  const built = buildMapCellZones(zones, positions, { radiusM: 45 });
  assert.equal(built.zones.features.length, 1);
  assert.equal(built.labels.length, 1);
  assert.equal(built.members.features.length, 10);
  const memberKeys = new Set(group.positions.map(([lng, lat]) => getHexBin(lng, lat, 45).key));
  assert.deepEqual(cellKeys(built), [...memberKeys].sort());
  assertCellsInside(lineOf(built.zones.features[0]), memberKeys);
  for (const position of group.positions)
    assert.ok(insideRing(lineOf(built.zones.features[0]), position));
});

test('an empty cell ringed by late cells is inside the line but not drawn as a cell', () => {
  const ring = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ].map(([dq, dr]) => cellOf(100 + dq, 100 + dr));
  const built = buildMapCellZones(
    [{ id: 'late:ring', name: 'Ring', count: 6 }],
    new Map([['late:ring', ring]]),
    { radiusM: 45 },
  );
  assert.equal(built.zones.features.length, 1);
  assert.equal(built.zones.features[0].geometry.coordinates.length, 1);
  assert.ok(insideRing(lineOf(built.zones.features[0]), cellOf(100, 100)));
  assert.ok(!cellKeys(built).includes('100,100'));
});

test('patches that do not touch get lines that do not cross, the closest 45 m apart', () => {
  for (const [other, gap] of [
    [[201, 201], 'corner to corner'],
    [[202, 200], 'side by side'],
  ]) {
    const built = buildMapCellZones(
      [
        { id: 'late:one', name: 'One', count: 1 },
        { id: 'late:two', name: 'Two', count: 1 },
      ],
      new Map([
        ['late:one', [cellOf(200, 200)]],
        ['late:two', [cellOf(...other)]],
      ]),
      { radiusM: 45 },
    );
    assert.equal(built.zones.features.length, 2, gap);
    const [a, b] = built.zones.features.map(lineOf);
    assert.ok(
      a.every((point) => !insideRing(b, point)),
      gap,
    );
    assert.ok(
      b.every((point) => !insideRing(a, point)),
      gap,
    );
  }
});

test('no positions, nothing drawn', () => {
  const built = buildMapCellZones([{ id: 'late:x', name: 'X', count: 2 }], new Map(), {
    radiusM: 45,
  });
  assert.equal(built.labels.length, 0);
  assert.equal(built.zones.features.length, 0);
});
