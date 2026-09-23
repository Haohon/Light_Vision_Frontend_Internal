import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LANTERN_ARM_HEAD_REACH_M,
  buildLanternGroundPositions,
  findCoincidentLanterns,
  getLanternPosition,
} from '../src/features/map/geometry/lanternPosition.js';
import { distanceMeters } from '../src/features/map/geometry/coordinates.js';

/*
| Two lanterns on one pole, two marks on the ground.
|
| A multi-arm pole gives every lantern on it the same coordinate -- the
| pole's -- so their marks landed exactly on top of one another. One shadow
| for two lanterns, and because `lantern-core` is the hit-test target
| (LANTERN_INTERACTION_LAYER_IDS), one click target: the lantern underneath
| could not be selected at all. 28 poles in the city carry 75 lanterns
| between them this way.
|
| The 3D model already draws the arms apart, at LANTERN_ARM_HEAD_REACH_M on
| each lantern's own bearing. The ground mark now uses the same reach and the
| same bearing, so it sits under the head it belongs to.
*/

const POLE = [101.692569, 3.070955]; // a real shared coordinate from the fleet

const structure = (bearings, position = POLE) => ({
  type: bearings.length > 1 ? 'multi-arm' : 'single-arm',
  position,
  devices: bearings.map((bearing, index) => ({
    device: { node_id: `ARM-${index}` },
    index,
    side: 1,
    bearing,
  })),
});

test('each arm on a shared pole gets its own mark, under its own head', () => {
  const pole = structure([0, 180]); // a two-arm pole, arms opposed
  const positions = buildLanternGroundPositions([pole]);

  const [north, south] = pole.devices.map((entry) => positions.get(entry.device));
  assert.ok(north, 'the first arm should be given a mark');
  assert.ok(south, 'the second arm should be given a mark');
  assert.notDeepEqual(north, south, 'two arms must not share one mark');

  // Each mark sits at the arm's own reach from the pole...
  assert.ok(Math.abs(distanceMeters(POLE, north) - LANTERN_ARM_HEAD_REACH_M) < 0.05);
  assert.ok(Math.abs(distanceMeters(POLE, south) - LANTERN_ARM_HEAD_REACH_M) < 0.05);
  // ...so the pair is exactly the arm span apart, the same as the heads above.
  assert.ok(Math.abs(distanceMeters(north, south) - 2 * LANTERN_ARM_HEAD_REACH_M) < 0.1);

  // And in the direction the arm points: bearing 0 is north of the pole.
  assert.ok(north[1] > POLE[1], 'the arm bearing 0 should land north of the pole');
  assert.ok(south[1] < POLE[1], 'the arm bearing 180 should land south of the pole');
});

test('a single-arm pole is left alone -- its mark is the pole', () => {
  const pole = structure([90]);
  const positions = buildLanternGroundPositions([pole]);
  assert.equal(positions.get(pole.devices[0].device), undefined);
});

test('three and four arm poles each get a mark apiece', () => {
  for (const bearings of [[0, 120, 240], [-45, 45, 135, 225]]) {
    const pole = structure(bearings);
    const positions = buildLanternGroundPositions([pole]);
    const marks = pole.devices.map((entry) => positions.get(entry.device));
    assert.equal(marks.filter(Boolean).length, bearings.length);
    // No two arms may resolve to the same spot.
    const keys = new Set(marks.map((mark) => mark.join(',')));
    assert.equal(keys.size, bearings.length, `${bearings.length}-arm pole`);
  }
});

test('an unusable structure is skipped rather than throwing or inventing a spot', () => {
  const noPosition = { ...structure([0, 180]), position: null };
  assert.equal(buildLanternGroundPositions([noPosition]).get(noPosition.devices[0].device), undefined);

  const noBearing = structure([0, 180]);
  noBearing.devices[1].bearing = Number.NaN;
  const positions = buildLanternGroundPositions([noBearing]);
  assert.ok(positions.get(noBearing.devices[0].device), 'the usable arm still gets its mark');
  assert.equal(positions.get(noBearing.devices[1].device), undefined);

  assert.doesNotThrow(() => buildLanternGroundPositions([null, undefined, {}, { devices: [] }]));
  assert.doesNotThrow(() => buildLanternGroundPositions());
});

test('the reach is the one the 3D head is drawn at', () => {
  // If these ever diverge the mark slides out from under its own lamp head.
  assert.equal(LANTERN_ARM_HEAD_REACH_M, 1.75);
});

/*
| The stacks the grouper does not catch.
|
| buildLanternStructures clusters by pole id, or by proximity within ONE group
| name. The fleet has 28 coordinates carrying more than one lantern, and 15 of
| them hold two records filed under different group names -- SELMOS "SP_SJRB"
| beside canonical "Jalan Radin Bagus 3" -- so they never cluster, stay two
| single-arm structures on the exact same coordinate, and leave one mark and
| one click target between them. That is the pole in the report.
*/

const singleArm = (bearing, position, nodeId) => ({
  type: 'single-arm',
  position,
  devices: [{ device: { node_id: nodeId }, index: 0, side: 1, bearing }],
});

test('two records standing in the same place are fanned apart', () => {
  // The real pair from Jalan Radin Bagus 3.
  const spot = [101.693747, 3.069952];
  const selmos = singleArm(90, spot, '8E99');
  const canonical = singleArm(90, spot, '404CCAFFFE56C174');
  const positions = buildLanternGroundPositions([selmos, canonical]);

  const a = positions.get(selmos.devices[0].device);
  const b = positions.get(canonical.devices[0].device);
  assert.ok(a && b, 'both records should get a mark');
  assert.notDeepEqual(a, b, 'they must not land on the same spot');
  // Opposed, since two records split the circle between them.
  assert.ok(Math.abs(distanceMeters(a, b) - 2 * LANTERN_ARM_HEAD_REACH_M) < 0.1);
  assert.ok(Math.abs(distanceMeters(spot, a) - LANTERN_ARM_HEAD_REACH_M) < 0.05);
});

test('a lantern standing on its own is never moved', () => {
  const alone = singleArm(90, [101.6900, 3.0700], 'SOLO');
  const elsewhere = singleArm(90, [101.6910, 3.0710], 'OTHER');
  const positions = buildLanternGroundPositions([alone, elsewhere]);
  assert.equal(positions.get(alone.devices[0].device), undefined);
  assert.equal(positions.get(elsewhere.devices[0].device), undefined);
});

test('three records on one spot each get their own mark', () => {
  const spot = [101.627139, 3.195944];
  const stack = ['1514', '1515', '1516'].map((id) => singleArm(90, spot, id));
  const positions = buildLanternGroundPositions(stack);
  const marks = stack.map((structure) => positions.get(structure.devices[0].device));
  assert.equal(marks.filter(Boolean).length, 3);
  assert.equal(new Set(marks.map((mark) => mark.join(','))).size, 3);
  // Evenly spread, so no two crowd each other.
  for (let i = 0; i < marks.length; i += 1) {
    for (let j = i + 1; j < marks.length; j += 1) {
      assert.ok(distanceMeters(marks[i], marks[j]) > 2, `${i} vs ${j} should be well apart`);
    }
  }
});

test('a multi-arm pole still wins over the fan, and keeps its own bearings', () => {
  // A recognised two-arm pole standing at the same spot as a stray record:
  // the pole's own arms are placed by bearing, not by the fan.
  const spot = [101.693122, 3.06996];
  const pole = structure([0, 180], spot);
  const stray = singleArm(45, spot, 'STRAY');
  const positions = buildLanternGroundPositions([pole, stray]);
  const north = positions.get(pole.devices[0].device);
  assert.ok(north[1] > spot[1], 'the arm bearing 0 still lands north of its pole');
  // The stray is alone among the leftovers, so it keeps the pole coordinate.
  assert.equal(positions.get(stray.devices[0].device), undefined);
});

/*
| `shared_pole` used to arrive with the 3D structures, which exist only at
| close zoom -- so the flag, and with it the ground-locked radius, appeared in
| one frame at the same moment the 3D model did. A radius that changes BRANCH
| partway through a zoom gesture cannot be smoothed by any curve, which is why
| the answer is now computed from coincident coordinates at every zoom the
| points are drawn at, and the ground-locked size is ramped in below the zoom
| the marks separate at. See lanternMarkRadius.
*/
test('lanterns standing on one spot are found without the 3D structures', () => {
  const pole = { lantern_id: '8F54', lat: 3.070955, lng: 101.692569 };
  const sameSpot = { lantern_id: '404CCAFFFE56C744', lat: 3.070955, lng: 101.692569 };
  // 6dp is ~11cm: the same precision buildLanternGroundPositions groups its
  // leftovers by, so the two rules agree about what "the same spot" is.
  const withinPrecision = { lantern_id: '8E8E', lat: 3.0709554, lng: 101.6925694 };
  const nextPoleAlong = { lantern_id: '8E99', lat: 3.071102, lng: 101.692701 };
  const noPosition = { lantern_id: 'NOWHERE' };

  const devices = [pole, sameSpot, withinPrecision, nextPoleAlong, noPosition];
  const shared = findCoincidentLanterns(devices, getLanternPosition);

  assert.equal(shared.has(pole), true);
  assert.equal(shared.has(sameSpot), true);
  assert.equal(shared.has(withinPrecision), true);
  // A lantern with the street to itself keeps the full disc.
  assert.equal(shared.has(nextPoleAlong), false);
  assert.equal(shared.has(noPosition), false);
});

test('an empty or unusable input shares nothing', () => {
  assert.equal(findCoincidentLanterns([], getLanternPosition).has({}), false);
  assert.equal(findCoincidentLanterns(undefined, getLanternPosition).has({}), false);
  const nulls = [{ lantern_id: 'a' }, { lantern_id: 'b' }];
  const shared = findCoincidentLanterns(nulls, getLanternPosition);
  assert.equal(shared.has(nulls[0]), false);
});
