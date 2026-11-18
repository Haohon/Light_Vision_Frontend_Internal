import assert from 'node:assert/strict';
import test from 'node:test';

import {
  blackoutZoneSignature,
  buildMapCellZones,
  collectMemberPositions,
} from '../src/features/map/blackoutZones.js';
import { distanceMeters, metersToLngLat } from '../src/features/map/geometry/coordinates.js';
import { getHexBin, mapHexCell } from '../src/features/map/mapGeoJson.js';

// The 8 Oct 06:53 group on SP_4/109F + SP_1/109F + SP_2/109F, as the 06:00
// historical hour placed its 20 lanterns.
const MEMBERS = [
  ['B5ED', 101.6869167, 3.098018333],
  ['B5F4', 101.6873067, 3.098178333],
  ['B603', 101.6862467, 3.099713333],
  ['B604', 101.6863767, 3.099366667],
  ['B609', 101.686405, 3.098561667],
  ['B60D', 101.6871817, 3.098236667],
  ['B60F', 101.6875317, 3.098531667],
  ['B612', 101.686645, 3.098806667],
  ['B613', 101.6870233, 3.098818333],
  ['B615', 101.68754, 3.098833333],
  ['B619', 101.6870733, 3.099721667],
  ['B61E', 101.6864083, 3.098896667],
  ['B620', 101.6864133, 3.099425],
  ['B621', 101.68644, 3.099715],
  ['B62A', 101.68705, 3.099418333],
  ['B62B', 101.6869417, 3.099035],
  ['B62C', 101.6872817, 3.099096667],
  ['B62D', 101.687305, 3.099446667],
  ['B62E', 101.68672, 3.099478333],
  ['B62F', 101.6866983, 3.099115],
];
const GROUP = {
  id: 'BG-20261009-0653-B60D',
  name: 'SP_4/109F + SP_1/109F + SP_2/109F',
  count: 20,
  clock: '06:53',
};
const positions = new Map([[GROUP.id, MEMBERS.map(([, lng, lat]) => [lng, lat])]]);

// Ray casting, so the test does not lean on the module's own geometry.
const inside = ([x, y], ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
// The line is densely sampled (its rounding), so its points stand for it.
const distanceToRing = (point, ring) =>
  Math.min(...ring.map((corner) => distanceMeters(point, corner)));

// The map's 45 m grid (CITY_ISSUE_HEX_RADIUS_M), as useMapPanelStats draws it.
const build = (groups, byGroup, options = {}) =>
  buildMapCellZones(groups, byGroup, { radiusM: 45, ...options });
const cellOf = ([lng, lat]) => getHexBin(lng, lat, 45).key;

/*
| 4 Nov (user): blackout follows late power ON -- "design and use the same
| hexa tiles for it". The ground is the map's cells its lanterns stand in,
| inside one rounded line, each lantern a small ring.
*/
test("the group is the map's cells its lanterns stand in, inside one line", () => {
  const { zones, hexes, members, labels } = build([GROUP], positions);
  assert.equal(zones.features.length, 1, 'the 20 lanterns stand in touching cells, so one line');
  const ring = zones.features[0].geometry.coordinates[0];
  assert.deepEqual(ring[0], ring[ring.length - 1], 'a closed ring');
  const keys = new Set(MEMBERS.map(([, lng, lat]) => cellOf([lng, lat])));
  assert.deepEqual(new Set(hexes.features.map((cell) => cell.properties.cell)), keys);
  for (const cell of hexes.features) {
    const [q, r] = cell.properties.cell.split(',').map(Number);
    assert.deepEqual(cell.geometry.coordinates[0], mapHexCell(q, r, 45).ring, 'the whole cell');
    for (const corner of cell.geometry.coordinates[0]) {
      assert.ok(inside(corner, ring), `${cell.properties.cell} inside the line`);
      assert.ok(distanceToRing(corner, ring) > 5, `${cell.properties.cell} clear of the line`);
    }
  }
  for (const [id, lng, lat] of MEMBERS) assert.ok(inside([lng, lat], ring), `${id} inside`);
  assert.equal(members.features.length, 20, 'a ring round every member');
  assert.equal(labels.length, 1);
  assert.equal(labels[0].count, 20);
});

test("the card stands on the north-most corner of the group's cells, and bounds frame them", () => {
  const { hexes, labels } = build([GROUP], positions);
  const corners = hexes.features.flatMap((cell) => cell.geometry.coordinates[0]);
  const [label] = labels;
  assert.ok(Math.abs(label.top[1] - Math.max(...corners.map(([, lat]) => lat))) < 1e-9);
  const [[west, south], [east, north]] = label.bounds;
  for (const [lng, lat] of corners) {
    assert.ok(
      lng >= west - 1e-9 && lng <= east + 1e-9 && lat >= south - 1e-9 && lat <= north + 1e-9,
    );
  }
});

test('members in two places get two lines, not one across the gap', () => {
  const origin = [101.6869, 3.0985];
  const near = [origin, metersToLngLat(origin, 30, 0), metersToLngLat(origin, 60, 0)];
  const far = [metersToLngLat(origin, 400, 0), metersToLngLat(origin, 430, 0)];
  const { zones } = build([{ id: 'G', name: 'G', count: 5 }], new Map([['G', [...near, ...far]]]));
  assert.equal(zones.features.length, 2);
  const gap = metersToLngLat(origin, 230, 0);
  assert.ok(
    !zones.features.some((zone) => inside(gap, zone.geometry.coordinates[0])),
    'the street between is not inside',
  );
});

test("a group none of whose lanterns can be placed is its centre's cell; with neither, not at all", () => {
  const centre = [101.6927, 3.0686];
  const centred = build(
    [{ id: 'C', name: 'C', count: 9, center: { lat: centre[1], lng: centre[0] } }],
    new Map(),
  );
  assert.equal(centred.zones.features.length, 1);
  assert.deepEqual(
    centred.hexes.features.map((cell) => cell.properties.cell),
    [cellOf(centre)],
  );
  assert.equal(centred.members.features.length, 0, 'no ring where no lantern is placed');
  assert.ok(inside(centre, centred.zones.features[0].geometry.coordinates[0]));

  const nowhere = build([{ id: 'N', name: 'N', count: 3 }], new Map());
  assert.equal(nowhere.zones.features.length, 0);
  assert.equal(nowhere.labels.length, 0);
});

test('the picked group is marked selected; the others are not', () => {
  const other = { id: 'OTHER', name: 'Other', count: 3 };
  const { zones, hexes, labels } = build(
    [GROUP, other],
    new Map([
      ...positions,
      [
        'OTHER',
        [
          [101.7, 3.1],
          [101.7002, 3.1],
          [101.7004, 3.1],
        ],
      ],
    ]),
    { selectedId: GROUP.id },
  );
  const lineAround = (position) =>
    zones.features.find((zone) => inside(position, zone.geometry.coordinates[0]));
  assert.equal(lineAround(positions.get(GROUP.id)[0]).properties.selected, true);
  assert.equal(lineAround([101.7, 3.1]).properties.selected, false);
  const groupCells = new Set(MEMBERS.map(([, lng, lat]) => cellOf([lng, lat])));
  for (const cell of hexes.features)
    assert.equal(cell.properties.selected, groupCells.has(cell.properties.cell));
  assert.deepEqual(
    labels.map((label) => label.selected),
    [true, false],
  );
});

test('members are collected by group, once each, ignoring other groups and unplaced records', () => {
  const scoped = [
    { identity_key: 'A', blackout_cluster_id: 'G1', lat: 3.1, lng: 101.7 },
    { identity_key: 'B', blackout_cluster_id: 'G2', lat: 3.2, lng: 101.8 },
    { identity_key: 'C', blackout_cluster_id: 'G1' },
    { identity_key: 'D', lat: 3.3, lng: 101.9 },
  ];
  const bootstrap = [{ identity_key: 'A', blackout_cluster_id: 'G1', lat: 3.1, lng: 101.7 }];
  const byGroup = collectMemberPositions(['G1'], [scoped, bootstrap, null], {
    groupOf: (point) => point.blackout_cluster_id,
    positionOf: (point) => (point.lat ? [point.lng, point.lat] : null),
    keyOf: (point) => point.identity_key,
  });
  assert.deepEqual([...byGroup.keys()], ['G1']);
  assert.deepEqual(byGroup.get('G1'), [[101.7, 3.1]]);
});

test('the signature ignores member order and changes when a member moves or the pick changes', () => {
  const shuffled = new Map([[GROUP.id, [...positions.get(GROUP.id)].reverse()]]);
  const base = blackoutZoneSignature([GROUP], positions, null);
  assert.equal(blackoutZoneSignature([GROUP], shuffled, null), base);
  assert.notEqual(blackoutZoneSignature([GROUP], positions, GROUP.id), base);
  const moved = new Map([[GROUP.id, [[101.69, 3.1], ...positions.get(GROUP.id).slice(1)]]]);
  assert.notEqual(blackoutZoneSignature([GROUP], moved, null), base);
});

test('groups standing on the same spot get their cards and pins stacked, not hidden (SP_KLS, 3 Nov)', () => {
  // Two groups over the same lanterns' cells: the same north-most corner, the same middle.
  const spot = positions.get(GROUP.id);
  const { labels } = build(
    [
      { id: 'KLS-2310', name: 'SP_KLS', count: 13 },
      { id: 'KLS-2308', name: 'SP_KLS', count: 3 },
    ],
    new Map([
      ['KLS-2310', spot],
      ['KLS-2308', [...spot].reverse()],
    ]),
  );
  assert.deepEqual(
    labels.map((label) => [label.cardStack, label.pinStack]),
    [
      [0, 0],
      [1, 1],
    ],
  );
  assert.deepEqual(
    build([GROUP], positions).labels.map((label) => [label.cardStack, label.pinStack]),
    [[0, 0]],
  );
});
