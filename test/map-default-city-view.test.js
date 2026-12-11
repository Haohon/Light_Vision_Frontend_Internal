import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { KL_CENTER } from '../src/features/map/mapConstants.js';
import { MAP_LEVEL, getLevelOrientation } from '../src/features/map/mapCameraFraming.js';
import { FULL_MAP_CAMERA_OPTIONS } from '../src/features/map/mapViewSettings.js';

/*
 * User, 1 Dec 2026 ("can we make the default map at this?"): the Live Map
 * opens, and Reset view returns, on the operator's reference view -- KL seen
 * from the east, tilted 54 deg and turned to -82 deg, the city filling the
 * space between the panels a touch left of and above its middle. The camera
 * was fitted from their screenshot's eleven parliament labels (~4 px rms);
 * the same fit on the earlier default's screenshot gave back its 58 / -18.
 */

test('the city view is tilted 54 deg and turned to -82 deg', () => {
  assert.equal(KL_CENTER.pitch, 54);
  assert.equal(KL_CENTER.bearing, -82);
  assert.equal(FULL_MAP_CAMERA_OPTIONS.pitch, 54);
  assert.equal(FULL_MAP_CAMERA_OPTIONS.bearing, -82);
});

test('returning to the city level uses the same tilt and turn', () => {
  assert.deepEqual(getLevelOrientation(MAP_LEVEL.CITY), { pitch: 54, bearing: -82 });
});

test('the fitted city sits a touch left of and above the middle of the frame', () => {
  const source = readFileSync(
    new URL('../src/features/map/mapViewSettings.js', import.meta.url),
    'utf8',
  );
  assert.match(source, /const CITY_FRAME_OFFSET = Object\.freeze\(\{ x: -0\.009, y: -0\.026 \}\);/);
});
