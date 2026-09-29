import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  buildProvisionalLanternGeoJson,
  buildProvisionalPoleLanterns,
  lanternPositionKey,
} from '../src/features/map/lanternPositionCache.js';

/*
| Opening a parliament sometimes left pole zoom as a field of flat discs with
| one pole standing among them.
|
| While an area's scoped snapshot is in flight, the map paints the area from
| the position index -- but only as discs. The 3D poles are built from device
| records, and a placeholder is not one, so the only poles on screen were the
| few faults the city bootstrap carries. Measured on SEGAMBUT with the scoped
| response held for 5s: 4,123 placeholder discs, 3 poles, none of them in view.
| A slow API (or a timed-out request waiting for the next refetch) made that
| the whole close-up.
*/

const placeholders = buildProvisionalLanternGeoJson([
  { lat: 3.1622, lon: 101.6505, state: 'OFF', issueState: 'OFF' },
  { lat: 3.1623, lon: 101.6507, state: 'OFF', issueState: 'LANTERN_FAULT' },
  { lat: 3.2, lon: 101.7, state: 'OFF', issueState: 'OFF' },
]).features;

const realFeature = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [101.6509, 3.1624] },
  properties: { identity: 'ABCD', state: 'OFF', status: 'OFF' },
};

test('every placeholder becomes a pole record, and real features do not', () => {
  const lanterns = buildProvisionalPoleLanterns([...placeholders, realFeature]);
  assert.equal(lanterns.length, 3);
  lanterns.forEach((lantern) => {
    assert.equal(lantern.__provisional, true);
    // Faded exactly like its disc: the reading is from the last visit.
    assert.equal(lantern.__mapStale, true);
    assert.equal(lantern.state, 'OFF');
    assert.equal(lantern.status, 'OFF');
  });
});

test('a pole record carries a position and nothing that could resolve it to a device', () => {
  const [lantern] = buildProvisionalPoleLanterns(placeholders);
  assert.equal(lantern.latitude, 3.1622);
  assert.equal(lantern.longitude, 101.6505);
  ['identity', 'lantern_id', 'node_id', 'eui64', 'pole_id', 'group_id', 'arm_slot'].forEach((field) => {
    assert.equal(lantern[field], undefined, `${field} must not be set on a placeholder`);
  });
});

test('only placeholders inside the pole box are built', () => {
  const lanterns = buildProvisionalPoleLanterns(placeholders, {
    bounds: [101.64, 3.15, 101.66, 3.17],
  });
  assert.equal(lanterns.length, 2);
  assert.ok(lanterns.every((lantern) => lantern.latitude < 3.17));
});

test('a position a real record stands on is left to that record', () => {
  const lanterns = buildProvisionalPoleLanterns(placeholders, {
    skipPositions: new Set([lanternPositionKey(101.6505, 3.1622)]),
  });
  assert.equal(lanterns.length, 2);
  assert.ok(!lanterns.some((lantern) => lantern.longitude === 101.6505));
});

const mapView = readFileSync(new URL('../src/components/MapView.jsx', import.meta.url), 'utf8');

test('MapView builds placeholder poles from the same collection the discs are drawn from', () => {
  const memo = mapView.slice(
    mapView.indexOf('const provisionalLanternPoles = useMemo'),
    mapView.indexOf('// While a parliament\'s scoped snapshot is in flight the map is NOT showing'),
  );
  assert.ok(memo.length > 0, 'provisionalLanternPoles should be present');
  // liveLanternsGeoJson, not the raw index: the hex scope and the filters have
  // to apply to the poles exactly as they do to the discs.
  assert.match(memo, /buildProvisionalPoleLanterns\(liveLanternsGeoJson\.features/);
  assert.match(memo, /bounds:\s*detailedViewportBounds/);
  assert.match(memo, /skipPositions:\s*recordPositions/);
  assert.match(memo, /buildLanternStructures\(devices, segments\)/);
  // Declared before the parts builder reads it: a const read before its
  // declaration in a component body is a render-time crash, not a lint error.
  assert.ok(
    mapView.indexOf('const provisionalLanternPoles = useMemo')
      < mapView.indexOf('const builtLantern3dPartsGeoJson = useMemo'),
  );
});

test('the 3D parts builder draws placeholder poles, unselectable, even with no real pole in view', () => {
  const builder = mapView.slice(
    mapView.indexOf('const builtLantern3dPartsGeoJson'),
    mapView.indexOf('const retainedLantern3dPartsGeoJsonRef'),
  );
  // The early return used to be `!lanternStructures.length`, which dropped the
  // placeholder poles whenever no fault stood in the box -- the common case.
  assert.match(builder, /!lanternStructures\.length && !provisionalLanternPoles\.structures\.length/);
  assert.match(builder, /provisionalLanternPoles\.structures\.forEach/);
  assert.match(builder, /array_index:\s*-1/);
  assert.match(builder, /provisional:\s*true/);
});
