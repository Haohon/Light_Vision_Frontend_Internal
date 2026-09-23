import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  hasUsableIncidentCoordinates,
  incidentNightBounds,
} from '../src/features/incidents/incidentNightMap.js';

/*
| Leaving an area in Incidents drops the city to a speck.
|
| Two separate ways to end up far from KL, and the Incidents navigator had
| both -- one on the way in, one on the way out:
|
|   * Deselect ran fitToAllLanterns, which fits KL_DEFAULT_BOUNDS (~z11.35)
|     rather than easing to FULL_MAP_CAMERA_OPTIONS (z12.18) the way every
|     mode switch and the live map's own deselect do. It also fits against the
|     live padding, so with both side panels open it pulled back further
|     still.
|   * Select ran the camera's own coordinate test -- finite lon/lat -- which
|     is weaker than the one the markers use. The night of 2026-09-14 carries
|     three (0, 0) rows (DEFAULT, NULL, RND TESTING 01), all filed under the
|     "Unknown" area the navigator lists like any other, so selecting it built
|     bounds from null island to Kuala Lumpur.
*/

const mapView = readFileSync(new URL('../src/components/MapView.jsx', import.meta.url), 'utf8');

// The three rows as the live night actually returns them.
const unknownAreaRecords = [
  { lantern_id: 'DEFAULT', parliament: 'Unknown', lon: 0, lat: 0 },
  { lantern_id: 'NULL', parliament: 'Unknown', lon: 0, lat: 0 },
  { lantern_id: 'RND TESTING 01', parliament: 'Unknown', lon: 0, lat: 0 },
];

test('the shared coordinate test rejects null island, not just non-numbers', () => {
  assert.equal(hasUsableIncidentCoordinates({ lon: 101.68, lat: 3.14 }), true);
  for (const record of unknownAreaRecords) {
    assert.equal(hasUsableIncidentCoordinates(record), false, record.lantern_id);
  }
  // Number(null) is 0, which is precisely how these get in.
  assert.equal(hasUsableIncidentCoordinates({ lon: null, lat: null }), false);
  assert.equal(hasUsableIncidentCoordinates({ lon: 101.68, lat: 0 }), false);
  assert.equal(hasUsableIncidentCoordinates(undefined), false);
});

test('an area with no mapped position yields no bounds, so the camera stays put', () => {
  assert.equal(incidentNightBounds(unknownAreaRecords), null);
});

test('a real area still frames its own incidents', () => {
  const bounds = incidentNightBounds([
    ...unknownAreaRecords,
    { lon: 101.70, lat: 3.16 },
    { lon: 101.74, lat: 3.20 },
  ]);
  assert.deepEqual(bounds, { west: 101.70, east: 101.74, south: 3.16, north: 3.20 });
});

test('the incident camera asks the shared test rather than its own', () => {
  const focus = mapView.slice(
    mapView.indexOf('const focusIncidentNight ='),
    mapView.indexOf('const focusIncidentNight =') + 1400,
  );
  assert.match(focus, /\.filter\(hasUsableIncidentCoordinates\)/);
  // The weaker test is what let null island through.
  assert.doesNotMatch(focus, /Number\.isFinite\(record\?\.lon\)/);
});

test('leaving an area returns to the default camera, not the wider bounds fit', () => {
  const handler = mapView.slice(
    mapView.indexOf('onSelectParliament={(parliament) => {'),
    mapView.indexOf('onSelectGroup={(groupId) => {'),
  );
  assert.ok(handler.length, 'the incident navigator handler should be found');
  assert.match(handler, /resetToDefaultCamera\(/);
  assert.doesNotMatch(handler, /fitToAllLanterns\(/);
});
