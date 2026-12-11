import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  QUICK_RIGHT_CLICK,
  analyticLeftClick,
  analyticStepBack,
  isQuickRightClick,
} from '../src/features/statmap/statMapSteps.js';

// 8 Dec 2026, user: "for the analytic map, i want the flow left and right
// click same with the live map module".
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = read('src/components/StatisticMapPage.jsx');

test('analytic clicks: left picks an area, then goes down to the spot, then stops', () => {
  assert.equal(
    analyticLeftClick({ area: null, clickedArea: 'SEPUTEH', atNearZoom: false }),
    'area',
  );
  assert.equal(analyticLeftClick({ area: null, clickedArea: null, atNearZoom: false }), 'none');
  assert.equal(
    analyticLeftClick({ area: 'SEPUTEH', clickedArea: null, atNearZoom: false }),
    'near',
  );
  // Anywhere in the area's view, as on the Live map.
  assert.equal(
    analyticLeftClick({ area: 'SEPUTEH', clickedArea: 'CHERAS', atNearZoom: false }),
    'near',
  );
  assert.equal(analyticLeftClick({ area: 'SEPUTEH', clickedArea: null, atNearZoom: true }), 'none');
  // A road or group on show keeps its own clicks.
  assert.equal(analyticLeftClick({ area: null, clickedArea: 'SEPUTEH', picking: true }), 'none');
});

test('analytic clicks: right steps back near -> area -> city', () => {
  assert.equal(analyticStepBack({ area: 'SEPUTEH', deeper: true, stillFlying: false }), 'area');
  assert.equal(analyticStepBack({ area: 'SEPUTEH', deeper: false, stillFlying: false }), 'city');
  // A second right click while flying back goes on to the city.
  assert.equal(analyticStepBack({ area: 'SEPUTEH', deeper: true, stillFlying: true }), 'city');
  assert.equal(analyticStepBack({ area: null, deeper: true, stillFlying: false }), 'city');
});

test('analytic clicks: only a quick right click counts, not a right-drag', () => {
  assert.equal(QUICK_RIGHT_CLICK.maxMovePx, 8);
  assert.equal(QUICK_RIGHT_CLICK.maxPressMs, 420);
  assert.equal(isQuickRightClick({ startedAt: 1000, moved: false }, 1300), true);
  assert.equal(isQuickRightClick({ startedAt: 1000, moved: true }, 1100), false);
  assert.equal(isQuickRightClick({ startedAt: 1000, moved: false }, 1500), false);
  assert.equal(isQuickRightClick(null, 1000), false);
  // The Live map uses the same numbers.
  const live = read('src/features/map/hooks/useMapPointer.js');
  assert.match(live, /pressDuration <= 420/);
  assert.match(live, /distance > 8/);
});

test('analytic clicks: the page wires the steps the Live map way', () => {
  // Left: the steps, and the Live map's near view (zoom, tilt, turn, timing).
  assert.match(page, /analyticLeftClick\(\{/);
  assert.match(page, /atNearZoom: isAtLanternPoleZoom\(event\.target\)/);
  assert.match(
    page,
    /zoom: AREA_FOCUS_ZOOM,\s*\.\.\.getLevelOrientation\(MAP_LEVEL\.AREA\),\s*duration: 900/,
  );
  assert.match(page, /maxZoom=\{20\}/, 'the near view (19.25) is within reach');
  // Right: on the map's box, quick clicks only; deeper = a pick or lantern zoom.
  assert.match(page, /onContextMenu=\{rightClick\.onContextMenu\}/);
  assert.match(page, /onPointerDown=\{rightClick\.onPointerDown\}/);
  assert.match(
    page,
    /deeper: picking \|\| \(Number\.isFinite\(zoom\) && zoom >= FULL_MAP_LANTERN_ZOOM\)/,
  );
  assert.match(page, /PARLIAMENT_STEP_SETTLE_MS/);
  // Back to the same area frames it again, square.
  assert.match(page, /mapReady, viewRequest\]\);/);
  assert.match(page, /bearing: 0,\s*duration: 900,/);
});
