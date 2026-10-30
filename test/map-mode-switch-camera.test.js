import test from 'node:test';
import assert from 'node:assert/strict';

import { KL_CENTER } from '../src/features/map/mapConstants.js';
import { FULL_MAP_CAMERA_OPTIONS } from '../src/features/map/mapViewSettings.js';
import { readMapViewSource } from './helpers/mapViewSource.js';

/*
 * Live, Historical and Incidents are three views of one city, so switching
 * between them must not move the ground. This took three attempts:
 *
 *   1. Historical/Incidents borrowed fitToAllLanterns, which fits the
 *      KL_DEFAULT_BOUNDS box -- ~z11.35 against the z12.18 of the default
 *      camera -- so those modes opened visibly wider than Live.
 *   2. Incidents fitted its own records instead. Two of 4,470 features carry
 *      (0, 0), so the bounds ran from null island to Kuala Lumpur and the
 *      camera pulled back to the whole globe.
 *   3. Live kept fitToAllLanterns while the other two used the default camera,
 *      which just moved the inconsistency onto Live.
 *
 * The invariant: one camera, taken by every mode.
 */

const source = readMapViewSource();

/** The body of the mode-switch button's onClick. */
const modeSwitchHandler = () => {
  const marker = 'if (mapTimelineMode !== key) {';
  const start = source.indexOf(marker);
  assert.ok(start > -1, 'the mode-switch handler should be findable');
  // Far enough to cover the whole branch, short of the className that follows.
  const end = source.indexOf('className=', start);
  return source.slice(start, end);
};

test('every mode switch applies the one default camera', () => {
  const handler = modeSwitchHandler();
  assert.ok(
    handler.includes('resetToDefaultCamera('),
    'the handler should reset to the default camera',
  );
});

test('no mode is special-cased into a different camera', () => {
  const handler = modeSwitchHandler();

  assert.ok(
    !handler.includes('fitToAllLanterns('),
    'fitToAllLanterns fits KL_DEFAULT_BOUNDS, which is wider than the default camera',
  );
  // A per-mode branch around the camera call is how attempts 1 and 3 regressed.
  assert.ok(
    !/if \(key ===[^)]*\)\s*(resetToDefaultCamera|fitToAllLanterns)/.test(handler),
    'the camera must not be chosen per mode',
  );
});

test('the default camera is the same object first load and reset use', () => {
  const start = source.indexOf('const resetToDefaultCamera =');
  assert.ok(start > -1, 'resetToDefaultCamera should be declared');
  const end = start + source.slice(start).search(/\}\s*,\s*\[/);
  const body = source.slice(start, end);

  assert.ok(
    body.includes('...FULL_MAP_CAMERA_OPTIONS'),
    'it must apply FULL_MAP_CAMERA_OPTIONS, not its own numbers',
  );
  // Padding is deliberately omitted: the initial jumpTo omits it too, and
  // Mapbox only falls back to transform.padding when a call passes none.
  assert.ok(
    !body.includes('padding:'),
    'passing padding here would frame differently from the initial jumpTo',
  );
});

test('FULL_MAP_CAMERA_OPTIONS still derives from KL_CENTER', () => {
  assert.deepEqual(FULL_MAP_CAMERA_OPTIONS, {
    center: [KL_CENTER.longitude, KL_CENTER.latitude],
    zoom: KL_CENTER.zoom,
    pitch: KL_CENTER.pitch,
    bearing: KL_CENTER.bearing,
  });
});
