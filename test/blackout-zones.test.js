import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ZONE_PADDING_M,
  blackoutZoneSignature,
  buildBlackoutZones,
  collectMemberPositions,
  convexHull,
} from '../src/features/map/blackoutZones.js';
import { distanceMeters, metersToLngLat } from '../src/features/map/geometry/coordinates.js';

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

// Ray casting, so the test does not lean on the module's own convex check.
const inside = ([x, y], ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const distanceToRing = (point, ring) =>
  Math.min(...ring.map((corner) => distanceMeters(point, corner)));

test('one outline encloses every member, clear of its lantern mark', () => {
  const { zones, members, labels } = buildBlackoutZones([GROUP], positions);
  assert.equal(zones.features.length, 1, 'the 20 lanterns stand together, so one outline');
  const ring = zones.features[0].geometry.coordinates[0];
  assert.deepEqual(ring[0], ring[ring.length - 1], 'a closed ring');
  for (const [id, lng, lat] of MEMBERS) {
    assert.ok(inside([lng, lat], ring), `${id} inside the outline`);
    // Padding is to the hull's sides, so a member is at least that far from
    // the nearest corner minus the polygon's chord sag.
    assert.ok(distanceToRing([lng, lat], ring) > ZONE_PADDING_M * 0.9, `${id} clear of the line`);
  }
  assert.equal(members.features.length, 20, 'a ring round every member');
  assert.equal(labels.length, 1);
  assert.equal(labels[0].count, 20);
});

test("the card stands on the outline's north-most point, and bounds frame it", () => {
  const { zones, labels } = buildBlackoutZones([GROUP], positions);
  const ring = zones.features[0].geometry.coordinates[0];
  const [label] = labels;
  const north = Math.max(...ring.map(([, lat]) => lat));
  assert.ok(Math.abs(label.top[1] - north) < 1e-9);
  const [[west, south], [east, northBound]] = label.bounds;
  for (const [lng, lat] of ring) {
    assert.ok(
      lng >= west - 1e-9 && lng <= east + 1e-9 && lat >= south - 1e-9 && lat <= northBound + 1e-9,
    );
  }
});

test('the hex texture stays inside the outline', () => {
  const { zones, hexes } = buildBlackoutZones([GROUP], positions);
  const ring = zones.features[0].geometry.coordinates[0];
  assert.ok(hexes.features.length > 50, `textured (${hexes.features.length} hexes)`);
  for (const hex of hexes.features) {
    for (const corner of hex.geometry.coordinates[0]) {
      assert.ok(inside(corner, ring) || distanceToRing(corner, ring) < 0.5, 'hex corner inside');
    }
  }
});

test('members in two places get two outlines, not one hull across the gap', () => {
  const origin = [101.6869, 3.0985];
  const near = [origin, metersToLngLat(origin, 30, 0), metersToLngLat(origin, 60, 0)];
  const far = [metersToLngLat(origin, 400, 0), metersToLngLat(origin, 430, 0)];
  const { zones, labels } = buildBlackoutZones(
    [{ id: 'G', name: 'G', count: 5 }],
    new Map([['G', [...near, ...far]]]),
  );
  assert.equal(zones.features.length, 2);
  const gap = metersToLngLat(origin, 230, 0);
  assert.ok(
    !zones.features.some((zone) => inside(gap, zone.geometry.coordinates[0])),
    'the street between is not inside',
  );
  // The card goes on the larger run.
  assert.ok(labels[0].top[0] < metersToLngLat(origin, 200, 0)[0]);
});

test('a group none of whose lanterns can be placed is drawn round its centre; with neither, not at all', () => {
  const centred = buildBlackoutZones(
    [{ id: 'C', name: 'C', count: 9, center: { lat: 3.0686, lng: 101.6927 } }],
    new Map(),
  );
  assert.equal(centred.zones.features.length, 1);
  assert.equal(centred.members.features.length, 0);
  assert.ok(inside([101.6927, 3.0686], centred.zones.features[0].geometry.coordinates[0]));

  const nowhere = buildBlackoutZones([{ id: 'N', name: 'N', count: 3 }], new Map());
  assert.equal(nowhere.zones.features.length, 0);
  assert.equal(nowhere.labels.length, 0);
});

test('the picked group is marked selected; the others are not', () => {
  const other = { id: 'OTHER', name: 'Other', count: 3 };
  const { zones, labels } = buildBlackoutZones(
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
  const selectedOf = (id) =>
    zones.features.find((zone) => zone.properties.group_id === id).properties.selected;
  assert.equal(selectedOf(GROUP.id), true);
  assert.equal(selectedOf('OTHER'), false);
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

test('the hull of a square is its four corners', () => {
  const hull = convexHull([
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0.5, 0.5],
  ]);
  assert.equal(hull.length, 4);
});
