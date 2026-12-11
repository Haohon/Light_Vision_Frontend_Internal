import test from 'node:test';
import assert from 'node:assert/strict';
import { smoothCameraEasing } from '../src/features/map/mapViewSettings.js';

// The Live Map's camera curve is Mapbox's default, cubic-bezier(0.25, 0.1,
// 0.25, 1), as the Test map's flights use (user, 19 Nov 2026). It must move
// off at once: the smoothstep it replaced had covered 2.8% of the way at 10%
// of the time, which read as a pause after the click.
test('camera easing: Mapbox default curve, moving from the first frame', () => {
  assert.equal(smoothCameraEasing(0), 0);
  assert.equal(smoothCameraEasing(1), 1);
  assert.ok(Math.abs(smoothCameraEasing(0.5) - 0.8024) < 0.001, String(smoothCameraEasing(0.5)));
  assert.ok(smoothCameraEasing(0.1) > 0.09, String(smoothCameraEasing(0.1)));
  let previous = 0;
  for (let step = 1; step <= 200; step += 1) {
    const value = smoothCameraEasing(step / 200);
    assert.ok(value >= previous - 1e-9, `not monotonic at ${step / 200}`);
    assert.ok(value <= 1 + 1e-9);
    previous = value;
  }
});
