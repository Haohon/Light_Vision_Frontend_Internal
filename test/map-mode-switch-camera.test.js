import test from 'node:test';
import assert from 'node:assert/strict';

import { KL_CENTER } from '../src/features/map/mapConstants.js';
import { readFileSync } from 'node:fs';

import { FULL_MAP_CAMERA_OPTIONS, KL_CITY_OUTLINE } from '../src/features/map/mapViewSettings.js';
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

test('the default camera is the one fitted camera first load and reset use', () => {
  const start = source.indexOf('const resetToDefaultCamera =');
  assert.ok(start > -1, 'resetToDefaultCamera should be declared');
  const end = start + source.slice(start).search(/\}\s*,\s*\[/);
  const body = source.slice(start, end);

  // Fitted to the KL outline against the open panels, with the same padding
  // ref every caller passes, so each one frames the city identically.
  const fitted = 'getFullMapCameraOptions(map, cameraPaddingRef.current)';
  assert.ok(body.includes(`...${fitted}`), 'reset must apply the fitted city camera');
  assert.ok(
    /const camera =[\s\S]{0,120}\? getFullMapCameraOptions\(map, cameraPaddingRef\.current\)/.test(
      source,
    ) && source.includes('map.jumpTo(camera, { initialCameraFit: true });'),
    'first load must jump to the same fitted camera',
  );
  assert.ok(
    !body.includes('padding:'),
    'padding comes with the fitted camera, never a second value beside it',
  );
  assert.ok(
    !source.includes('...FULL_MAP_CAMERA_OPTIONS'),
    'the fixed camera is only a fallback inside getFullMapCameraOptions',
  );
});

test('the first camera is fitted when the map is created, not at load', () => {
  // Fitting at \`load\` drew the whole city at KL_CENTER first and then jumped:
  // two cities on every refresh (2026-11-02).
  assert.ok(source.includes('ref={handleMapRef}'), 'the map ref callback applies the camera');
  assert.ok(
    /const handleMapRef = useCallback\([\s\S]{0,200}applyInitialCamera\(/.test(source),
    'handleMapRef should fit the city as soon as the instance exists',
  );
  // The tagged jump is the starting view, not a move the handlers react to.
  const guards = source.match(/if \(event\?\.initialCameraFit\) return;/g) || [];
  assert.equal(guards.length, 2, 'moveStart and moveEnd both ignore it');
});

test('a new map never waits on the globe, and only a real move skips the fit', () => {
  // A new map has no size when its instance appears, so it could not be fitted
  // there; a `move` from a resize or a padding change before load then counted
  // as "the operator moved it", the fit was skipped and the map stayed on
  // Mapbox's own (0, 0) globe (2026-11-03).
  const start = source.indexOf('const applyInitialCamera = useCallback(');
  const body = source.slice(start, source.indexOf('}, []);', start));
  assert.ok(
    body.includes('map.jumpTo(FULL_MAP_CAMERA_OPTIONS, { initialCameraFit: true });'),
    'a map that cannot be fitted yet stands on the fixed city view',
  );
  assert.ok(body.includes('startCameraRef.current = {'), 'and records it as the starting view');
  assert.match(body, /if \(moved\) \{\s+initialCameraAppliedRef\.current = true;\s+return;/);
  assert.ok(
    /window\.requestAnimationFrame\(fitOnNextFrame\)/.test(source),
    'it is fitted a frame or two later, not only at load',
  );
  assert.doesNotMatch(source, /cameraMovedBeforeLoadRef/);
});

test('the KL outline holds every vertex of the parliament boundaries', () => {
  const boundaries = JSON.parse(
    readFileSync(new URL('../public/data/kuala-lumpur-parlimen.geojson', import.meta.url)),
  );
  const vertices = [];
  const walk = (coords) =>
    typeof coords[0] === 'number' ? vertices.push(coords) : coords.forEach(walk);
  boundaries.features.forEach((feature) => walk(feature.geometry.coordinates));

  // A convex hull in counter-clockwise order: every vertex is on the left of
  // (or within rounding of) every edge.
  const outline = KL_CITY_OUTLINE;
  for (const [x, y] of vertices) {
    for (let i = 0; i < outline.length; i += 1) {
      const [ax, ay] = outline[i];
      const [bx, by] = outline[(i + 1) % outline.length];
      const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      const edge = Math.hypot(bx - ax, by - ay);
      assert.ok(cross / edge > -0.0002, `vertex ${x},${y} lies outside the outline`);
    }
  }
});

test('FULL_MAP_CAMERA_OPTIONS still derives from KL_CENTER', () => {
  assert.deepEqual(FULL_MAP_CAMERA_OPTIONS, {
    center: [KL_CENTER.longitude, KL_CENTER.latitude],
    zoom: KL_CENTER.zoom,
    pitch: KL_CENTER.pitch,
    bearing: KL_CENTER.bearing,
  });
});

test('returning to the Live Map is not pinned to a fixed initial view', () => {
  // react-map-gl 8.1's reuse() installs initialViewState as a controlled view
  // state on the recycled map until the next prop update, overwriting the
  // fitted camera jumped to in its synthetic load: every return from another
  // module landed on KL_CENTER instead of the default view (2026-11-03).
  const mapElement = source.slice(
    source.indexOf('<Map\n'),
    source.indexOf('onLoad=', source.indexOf('<Map\n')),
  );
  assert.ok(mapElement.includes('reuseMaps'), 'the Live Map recycles its map instance');
  assert.ok(
    !mapElement.includes('initialViewState'),
    'a recycled map must not be handed an initialViewState',
  );
});
