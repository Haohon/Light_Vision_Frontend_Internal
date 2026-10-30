import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LANTERN_ARM_HEAD_REACH_M,
  LANTERN_STACK_RADIUS_M,
  buildLanternMarkPositions,
  getLanternPosition,
} from '../src/features/map/geometry/lanternPosition.js';
import {
  distanceMeters,
  metersToLngLat,
  metersToLngLatByBearing,
} from '../src/features/map/geometry/coordinates.js';
import {
  MAX_ARM_REACH_M,
  buildLanternMarkLayout,
  buildLanternStructureParts,
  buildLanternStructures,
  planLanternPoles,
} from '../src/features/map/lanternStructures.js';

/*
| A lantern's mark stays where the lantern is recorded, at every zoom.
|
| Reported 2026-10-12: the shadow spots moved when the 3D lantern level came
| up, and stayed moved on the way out. Marks used to be pushed out under the
| 3D lamp heads -- two lanterns within 8 m became one pole at their midpoint
| and each mark went 1.75 m from it -- 2,021 of Seputeh's 4,770 lanterns, a
| median 2.9 m and up to 8.7 m, and only once the 3D structures existed. The
| marks now come from the coordinates alone and the poles are built around
| them, so each lamp head sits over its own mark.
*/

const at = (origin, dx, dy, extra = {}) => {
  const [lng, lat] = metersToLngLat(origin, dx, dy);
  return { lng, lat, ...extra };
};
const ORIGIN = [101.692569, 3.070955]; // a real shared coordinate from the fleet

test('a lantern with the spot to itself is drawn at its recorded coordinate', () => {
  const pair = [
    at(ORIGIN, 0, 0, { lantern_id: 'A', group_id: 'SP_X' }),
    at(ORIGIN, 3.2, 0, { lantern_id: 'B', group_id: 'SP_X' }),
  ];
  const marks = buildLanternMarkPositions(pair);
  assert.equal(marks.get(pair[0]), undefined);
  assert.equal(marks.get(pair[1]), undefined);
});

test('records on the same spot are fanned apart the same way whatever order they arrive in', () => {
  // The real pair from Jalan Radin Bagus 3, filed under two group names.
  const spot = [101.693747, 3.069952];
  const selmos = { lantern_id: '8E99', lng: spot[0], lat: spot[1], group_id: 'SP_SJRB' };
  const canonical = {
    lantern_id: '404CCAFFFE56C174',
    lng: spot[0],
    lat: spot[1],
    group_id: 'Jalan Radin Bagus 3',
  };
  const stacked = new WeakSet();
  const first = buildLanternMarkPositions([selmos, canonical], { stacked });
  const second = buildLanternMarkPositions([canonical, selmos]);

  const a = first.get(selmos);
  const b = first.get(canonical);
  assert.ok(a && b, 'both records get a mark');
  assert.ok(
    Math.abs(distanceMeters(a, b) - 2 * LANTERN_ARM_HEAD_REACH_M) < 0.05,
    'opposed across the spot',
  );
  assert.ok(Math.abs(distanceMeters(spot, a) - LANTERN_ARM_HEAD_REACH_M) < 0.05);
  assert.deepEqual(second.get(selmos), a, 'input order does not move a mark');
  assert.deepEqual(second.get(canonical), b);
  assert.ok(
    stacked.has(selmos) && stacked.has(canonical),
    'both are drawn at the shared-pole size',
  );
});

test('records a few centimetres apart count as one spot; a pole length apart do not', () => {
  const near = [
    at(ORIGIN, 0, 0, { lantern_id: 'N1' }),
    at(ORIGIN, LANTERN_STACK_RADIUS_M * 0.5, 0, { lantern_id: 'N2' }),
  ];
  assert.ok(buildLanternMarkPositions(near).get(near[0]), 'within the stack radius: fanned');
  const apart = [
    at(ORIGIN, 0, 0, { lantern_id: 'F1' }),
    at(ORIGIN, LANTERN_STACK_RADIUS_M * 2, 0, { lantern_id: 'F2' }),
  ];
  assert.equal(
    buildLanternMarkPositions(apart).get(apart[0]),
    undefined,
    'further apart: left where they are',
  );
});

test('three records on one spot each get a mark of their own, well apart', () => {
  const spot = [101.627139, 3.195944];
  const stack = ['1514', '1515', '1516'].map((id) => ({
    lantern_id: id,
    lng: spot[0],
    lat: spot[1],
  }));
  const marks = stack.map((record) => buildLanternMarkPositions(stack).get(record));
  for (let i = 0; i < marks.length; i += 1) {
    for (let j = i + 1; j < marks.length; j += 1) {
      assert.ok(distanceMeters(marks[i], marks[j]) > 2, `${i} vs ${j}`);
    }
  }
});

test('an unusable input is skipped rather than throwing', () => {
  assert.doesNotThrow(() => buildLanternMarkPositions([null, undefined, {}, { lantern_id: 'x' }]));
  assert.doesNotThrow(() => buildLanternMarkPositions());
});

const headOf = (structure, entry) =>
  metersToLngLatByBearing(structure.position, entry.reach, entry.bearing);

test('two lanterns near each other share a pole between them, each head over its own mark', () => {
  const pair = [
    at(ORIGIN, 0, 0, { lantern_id: 'L1', group_id: 'SP_JPCG' }),
    at(ORIGIN, 4.5, 1, { lantern_id: 'L2', group_id: 'SP_JPCG' }),
  ];
  const [pole] = buildLanternStructures(pair, []);
  assert.equal(pole.type, 'multi-arm');
  pole.devices.forEach((entry) => {
    assert.ok(
      distanceMeters(headOf(pole, entry), getLanternPosition(entry.device)) < 0.01,
      'head over mark',
    );
  });
  // ...and the 3D parts draw the head exactly there.
  const parts = buildLanternStructureParts(pole, {}, () => ({}));
  const heads = parts.filter((part) => part.properties.part === 'lamp-head');
  assert.equal(heads.length, 2);
});

test('lanterns further from their centre than an arm can reach stand on poles of their own', () => {
  const pair = [
    at(ORIGIN, 0, 0, { lantern_id: 'W1', group_id: 'SP_W' }),
    at(ORIGIN, 2 * MAX_ARM_REACH_M + 0.5, 0, { lantern_id: 'W2', group_id: 'SP_W' }),
  ];
  const plan = planLanternPoles(pair);
  assert.equal(plan.multi.length, 0);
  assert.equal(plan.singles.length, 2);
  buildLanternStructures(pair, []).forEach((structure) => {
    assert.equal(structure.type, 'single-arm');
    assert.ok(
      distanceMeters(structure.position, getLanternPosition(structure.devices[0].device)) < 0.01,
      'pole on its mark',
    );
  });
});

test('a fanned stack becomes one pole with each arm reaching its record', () => {
  const spot = [101.693122, 3.06996];
  const stack = ['S1', 'S2'].map((id) => ({
    lantern_id: id,
    lng: spot[0],
    lat: spot[1],
    group_id: 'SP_S',
  }));
  const marks = buildLanternMarkPositions(stack);
  const positionOf = (device) => marks.get(device) || getLanternPosition(device);
  const [pole] = buildLanternStructures(stack, [], {}, { positionOf });
  assert.equal(pole.type, 'multi-arm');
  assert.ok(distanceMeters(pole.position, spot) < 0.01, 'the pole stands on the recorded spot');
  pole.devices.forEach((entry) => {
    assert.ok(Math.abs(entry.reach - LANTERN_ARM_HEAD_REACH_M) < 0.01);
    assert.ok(distanceMeters(headOf(pole, entry), positionOf(entry.device)) < 0.01);
  });
});

test('the plan is decided from coordinates only, so every zoom gets the same answer', () => {
  const street = [0, 3, 30, 33, 60].map((dx, i) =>
    at(ORIGIN, dx, 0, { lantern_id: `R${i}`, group_id: 'SP_R' }),
  );
  const once = planLanternPoles(street);
  const again = planLanternPoles([...street].reverse());
  const pairs = (plan) =>
    plan.multi
      .map(({ items }) =>
        items
          .map(({ device }) => device.lantern_id)
          .sort()
          .join('+'),
      )
      .sort();
  assert.deepEqual(pairs(once), ['R0+R1', 'R2+R3']);
  assert.deepEqual(pairs(again), pairs(once));
});

/*
| A live refresh replaces the records of lanterns that reported, not where
| they stand, so the layout is carried over rather than rebuilt -- and must be
| exactly what a rebuild would give.
*/
const street = () => [
  at(ORIGIN, 0, 0, { lantern_id: 'S1', group_id: 'SP_X' }),
  at(ORIGIN, 0.2, 0, { lantern_id: 'S2', group_id: 'SP_X' }), // stacked on S1
  at(ORIGIN, 4, 0, { lantern_id: 'P1', group_id: 'SP_X' }), // a pole with S1/S2
  at(ORIGIN, 60, 0, { lantern_id: 'L1', group_id: 'SP_X' }), // on its own
];
const layoutOf = (layout, devices) =>
  devices.map((device) => [layout.marks.get(device) || null, layout.shared.has(device)]);

test('a refresh with fresh records in the same places reuses the layout, with the same answer', () => {
  const before = street();
  const first = buildLanternMarkLayout(before);
  // Two lanterns reported: new objects, new readings, same places.
  const after = before.map((device, index) => (index % 2 ? { ...device, power: 42 } : device));
  const reused = buildLanternMarkLayout(after, first);
  assert.equal(reused.marks, first.marks, 'carried over, not rebuilt');
  assert.deepEqual(layoutOf(reused, after), layoutOf(buildLanternMarkLayout(after), after));
  assert.deepEqual(
    layoutOf(reused, before),
    layoutOf(first, before),
    'the old records still answer',
  );
  assert.ok(
    reused.shared.has(after[1]) && reused.marks.get(after[1]),
    'a replaced stacked record keeps its mark',
  );
});

test('a lantern that moved, changed pole or changed street gets a rebuilt layout', () => {
  const before = street();
  const first = buildLanternMarkLayout(before);
  const changes = [
    (device) => ({ ...device, ...at(ORIGIN, 30, 0) }),
    (device) => ({ ...device, pole_id: 'POLE-9' }),
    (device) => ({ ...device, group_id: 'SP_Y' }),
  ];
  for (const change of changes) {
    const after = before.map((device, index) => (index === 2 ? change(device) : device));
    const next = buildLanternMarkLayout(after, first);
    assert.notEqual(next.marks, first.marks);
    assert.deepEqual(layoutOf(next, after), layoutOf(buildLanternMarkLayout(after), after));
  }
  // Same records, one fewer: rebuilt too.
  assert.notEqual(buildLanternMarkLayout(before.slice(1), first).marks, first.marks);
});
