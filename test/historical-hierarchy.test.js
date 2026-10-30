import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistoricalGroupHierarchy,
  historicalFeatureGroupId,
  historicalFeatureState,
  isHistoricalFaultState,
  isWithinHistoricalGeometryBounds,
  padHistoricalGeometryBounds,
} from '../src/features/map/historicalHierarchy.js';

const feature = (props, lon = 101.7, lat = 3.08) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { parlimen: 'Parlimen Batu', ...props },
});

test('only groups with a fault in the hour are listed, worst first', () => {
  const { groups, totalIssues } = buildHistoricalGroupHierarchy(
    [
      feature({ group_id: 'BT_A', status: 'LANTERN_FAULT' }),
      feature({ group_id: 'BT_A', status: 'LANTERN_FAULT' }),
      feature({ group_id: 'BT_A', status: 'SUPPLY_FAULT' }),
      feature({ group_id: 'BT_B', status: 'SENSOR_FAULT' }),
      // healthy lanterns must not create a group
      feature({ group_id: 'BT_C', status: 'ON' }),
      feature({ group_id: 'BT_D', status: 'OFF' }),
      feature({ group_id: 'BT_E', status: 'OFFLINE' }),
    ],
    { parliamentName: 'Parlimen Batu' },
  );

  assert.deepEqual(
    groups.map((g) => g.groupId),
    ['BT_A', 'BT_B'],
  );
  assert.equal(groups[0].issues, 3);
  assert.equal(totalIssues, 4);
  assert.deepEqual(
    groups[0].states.map((s) => [s.state, s.count]),
    [
      ['LANTERN_FAULT', 2],
      ['SUPPLY_FAULT', 1],
    ],
    'fault types are ordered worst-first within a group',
  );
});

test('groups from other areas are excluded', () => {
  const { groups } = buildHistoricalGroupHierarchy(
    [
      feature({ group_id: 'BT_A', status: 'LANTERN_FAULT' }),
      {
        ...feature({ group_id: 'CH_A', status: 'LANTERN_FAULT' }),
        properties: { parlimen: 'Parlimen Cheras', group_id: 'CH_A', status: 'LANTERN_FAULT' },
      },
    ],
    { parliamentName: 'Parlimen Batu' },
  );

  assert.deepEqual(
    groups.map((g) => g.groupId),
    ['BT_A'],
  );
});

test('the fault-type filter narrows both the groups and their counts', () => {
  const rows = [
    feature({ group_id: 'BT_A', status: 'LANTERN_FAULT' }),
    feature({ group_id: 'BT_A', status: 'SUPPLY_FAULT' }),
    feature({ group_id: 'BT_B', status: 'SUPPLY_FAULT' }),
  ];

  const all = buildHistoricalGroupHierarchy(rows, {
    parliamentName: 'Parlimen Batu',
    faultType: 'ALL_FAULTS',
  });
  assert.equal(all.groups.length, 2);
  assert.equal(all.totalIssues, 3);

  const lanternOnly = buildHistoricalGroupHierarchy(rows, {
    parliamentName: 'Parlimen Batu',
    faultType: 'LANTERN_FAULT',
  });
  assert.deepEqual(
    lanternOnly.groups.map((g) => g.groupId),
    ['BT_A'],
  );
  assert.equal(lanternOnly.groups[0].issues, 1);
});

test('a group carries bounds that cover its faulty lanterns', () => {
  const { groups, bounds } = buildHistoricalGroupHierarchy(
    [
      feature({ group_id: 'BT_A', status: 'LANTERN_FAULT' }, 101.7, 3.08),
      feature({ group_id: 'BT_A', status: 'LANTERN_FAULT' }, 101.72, 3.1),
    ],
    { parliamentName: 'Parlimen Batu' },
  );

  assert.deepEqual(groups[0].bounds, [
    [101.7, 3.08],
    [101.72, 3.1],
  ]);
  assert.deepEqual(bounds, [
    [101.7, 3.08],
    [101.72, 3.1],
  ]);
});

test('aggregate bins and unlocatable rows do not break the tree', () => {
  const { groups, totalIssues } = buildHistoricalGroupHierarchy(
    [
      feature({ group_id: 'BT_A', status: 'LANTERN_FAULT', kind: 'aggregate' }),
      {
        type: 'Feature',
        geometry: null,
        properties: { parlimen: 'Parlimen Batu', group_id: 'BT_B', status: 'LANTERN_FAULT' },
      },
    ],
    { parliamentName: 'Parlimen Batu' },
  );

  assert.deepEqual(
    groups.map((g) => g.groupId),
    ['BT_B'],
    'aggregate bins are skipped',
  );
  assert.equal(groups[0].bounds, null, 'a row with no coordinates still counts');
  assert.equal(totalIssues, 1);
});

test('lanterns with no group land in one labelled bucket', () => {
  const { groups } = buildHistoricalGroupHierarchy(
    [feature({ status: 'LANTERN_FAULT' }), feature({ group_id: '   ', status: 'SUPPLY_FAULT' })],
    { parliamentName: 'Parlimen Batu' },
  );

  assert.deepEqual(
    groups.map((g) => g.groupId),
    ['Unassigned group'],
  );
  assert.equal(groups[0].issues, 2);
});

test('empty and malformed input yields an empty tree', () => {
  for (const input of [undefined, null, [], 'nope', {}]) {
    const result = buildHistoricalGroupHierarchy(input, { parliamentName: 'Parlimen Batu' });
    assert.deepEqual(result.groups, []);
    assert.equal(result.totalIssues, 0);
    assert.equal(result.bounds, null);
  }
});

test('state and group helpers agree with the map layers', () => {
  assert.equal(historicalFeatureState({ status: 'POWER_LOSS' }), 'CRITICAL');
  assert.equal(historicalFeatureState({ state: 'DAY_BURNER' }), 'DAY_BURNER');
  assert.equal(historicalFeatureState({ status: 'DIM' }), 'ON');
  assert.ok(isHistoricalFaultState('LANTERN_FAULT'));
  assert.ok(!isHistoricalFaultState('ON'));
  assert.ok(!isHistoricalFaultState('OFFLINE'), 'offline is not a fault on this surface');
  assert.equal(historicalFeatureGroupId({ zone_name: 'BT_Z' }), 'BT_Z');
  assert.equal(historicalFeatureGroupId({}), '');
});

/*
 * The reviewed hour's dataset is scoped to the selection, never to the camera.
 * Before that, the same hour returned 2,056 features across KL, 320 zoomed to a
 * district and 7 zoomed to a street, so the hex-bar totals changed just from
 * moving the camera. Pole geometry is the deliberate exception: it follows the
 * camera, because a city-wide dataset must not mean city-wide 3D models.
 */

const viewport = { north: 3.2, south: 3.1, east: 101.75, west: 101.65 };

test('geometry bounds pad the viewport so poles are built before they pan in', () => {
  const bounds = padHistoricalGeometryBounds(viewport);
  // A quarter of a 0.10 deg span on each side.
  assert.ok(Math.abs(bounds.north - 3.225) < 1e-9);
  assert.ok(Math.abs(bounds.south - 3.075) < 1e-9);
  assert.ok(Math.abs(bounds.east - 101.775) < 1e-9);
  assert.ok(Math.abs(bounds.west - 101.625) < 1e-9);
});

test('a tiny viewport still gets a usable pad', () => {
  const bounds = padHistoricalGeometryBounds({ north: 3.1, south: 3.1, east: 101.7, west: 101.7 });
  assert.ok(bounds.north > 3.1 && bounds.south < 3.1);
  assert.ok(bounds.east > 101.7 && bounds.west < 101.7);
});

test('an unusable viewport disables the filter rather than hiding everything', () => {
  for (const bad of [null, undefined, {}, { north: 'x', south: 1, east: 2, west: 3 }]) {
    assert.equal(padHistoricalGeometryBounds(bad), null);
  }
  // A null box must let every lantern through, never block them all.
  assert.equal(isWithinHistoricalGeometryBounds(null, 101.7, 3.1), true);
});

test('lanterns inside the padded box are modelled and those outside are not', () => {
  const bounds = padHistoricalGeometryBounds(viewport);
  assert.equal(isWithinHistoricalGeometryBounds(bounds, 101.7, 3.15), true, 'centre');
  assert.equal(isWithinHistoricalGeometryBounds(bounds, 101.77, 3.22), true, 'inside the pad');
  assert.equal(isWithinHistoricalGeometryBounds(bounds, 101.9, 3.15), false, 'far east');
  assert.equal(isWithinHistoricalGeometryBounds(bounds, 101.7, 3.4), false, 'far north');
  assert.equal(isWithinHistoricalGeometryBounds(bounds, null, 3.15), false, 'unlocatable');
});

test('the same hour yields the same tree whatever the camera is doing', () => {
  // The tree is built from the response, and the response no longer varies with
  // the camera; this pins that the builder itself adds no camera dependency.
  const rows = [
    feature({ group_id: 'BT_A', status: 'LANTERN_FAULT' }, 101.7, 3.15),
    feature({ group_id: 'BT_B', status: 'SUPPLY_FAULT' }, 101.9, 3.4),
  ];
  const wide = buildHistoricalGroupHierarchy(rows, { parliamentName: 'Parlimen Batu' });
  const narrow = buildHistoricalGroupHierarchy(rows, { parliamentName: 'Parlimen Batu' });
  assert.equal(wide.totalIssues, 2);
  assert.deepEqual(
    wide.groups.map((g) => g.issues),
    narrow.groups.map((g) => g.issues),
  );
});
