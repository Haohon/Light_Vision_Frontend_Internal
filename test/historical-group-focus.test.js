import test from 'node:test';
import assert from 'node:assert/strict';
import {
  groupMemberPositions,
  groupRingGeoJson,
  robustGroupBounds,
} from '../src/features/map/historicalGroupFocus.js';

const positionOf = (record) => [Number(record.lng), Number(record.lat)];

test('every lantern of the picked group is framed, matched whatever the case', () => {
  const records = [
    { group_id: 'S_JKL', lng: 101.67, lat: 3.093 },
    { group_id: 's_jkl ', lng: 101.672, lat: 3.095 },
    { group_id: 'OTHER', lng: 101.9, lat: 3.2 },
    { group_id: 'S_JKL', lng: 0, lat: 0 },
  ];
  const positions = groupMemberPositions(records, 'S_JKL', positionOf);
  assert.equal(positions.length, 2);
  assert.deepEqual(robustGroupBounds(positions), [
    [101.67, 3.093],
    [101.672, 3.095],
  ]);
});

test('a lantern recorded kilometres from its group does not drag the camera away', () => {
  const positions = [
    [101.67, 3.093],
    [101.671, 3.094],
    [101.672, 3.095],
    [101.75, 3.2], // ~14 km off: a wrong coordinate
  ];
  const [[west, south], [east, north]] = robustGroupBounds(positions);
  assert.ok(east <= 101.672 && north <= 3.095, 'the stray lantern is left out of the framing');
  assert.ok(west === 101.67 && south === 3.093);
});

test('a long group along a road is framed end to end, not at its empty middle', () => {
  // 1.2 km of road: every lantern stays in the frame.
  const positions = Array.from({ length: 13 }, (_, i) => [101.66 + i * 0.0009, 3.09]);
  const [[west], [east]] = robustGroupBounds(positions);
  assert.equal(west, 101.66);
  assert.ok(Math.abs(east - (101.66 + 12 * 0.0009)) < 1e-9);
});

test('no position gives no bounds; the rings are one point per lantern', () => {
  assert.equal(robustGroupBounds([]), null);
  const rings = groupRingGeoJson([
    [101.67, 3.09],
    [101.68, 3.1],
  ]);
  assert.equal(rings.features.length, 2);
  assert.deepEqual(rings.features[1].geometry.coordinates, [101.68, 3.1]);
});
