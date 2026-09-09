import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  MAP_LEVEL,
  getLevelOrientation,
  getMapViewportPadding,
  isFlatLevel,
} from '../src/features/map/mapCameraFraming.js';

/*
 * Two rules, from the requirement:
 *
 *   centering applies to every level and every mode;
 *   the 2D default applies only to Parliament.
 *
 * The first is a framing question -- the canvas is wider than the map you can
 * see, so a selection centred on the canvas sits under the side panels. The
 * second is a single value that must not leak to any other level.
 */

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('framing follows the panels that are actually open', () => {
  const both = getMapViewportPadding({ leftPanelOpen: true, rightPanelOpen: true });
  const neither = getMapViewportPadding({ leftPanelOpen: false, rightPanelOpen: false });
  const leftOnly = getMapViewportPadding({ leftPanelOpen: true, rightPanelOpen: false });

  // A closed panel gives the map its width back, or a selection stays framed
  // for chrome that is no longer there.
  assert.ok(neither.left < both.left);
  assert.ok(neither.right < both.right);
  // Asymmetric layouts must produce asymmetric framing -- this is exactly the
  // case a single static padding got wrong, pushing the selection off centre.
  assert.equal(leftOnly.left, both.left);
  assert.equal(leftOnly.right, neither.right);
  assert.notEqual(leftOnly.left, leftOnly.right);
});

test('the historical rail and date bar are framed around, not covered', () => {
  const plain = getMapViewportPadding({});
  const historical = getMapViewportPadding({ hasTimelineRail: true, hasDateBar: true });
  assert.ok(historical.bottom > plain.bottom, 'rail needs bottom clearance');
  assert.ok(historical.top > plain.top, 'date bar needs top clearance');
});

test('every padding value is a usable pixel measurement', () => {
  [
    getMapViewportPadding({}),
    getMapViewportPadding({ leftPanelOpen: false, rightPanelOpen: false }),
    getMapViewportPadding({ hasTimelineRail: true, hasDateBar: true }),
  ].forEach((padding) => {
    assert.deepEqual(Object.keys(padding).sort(), ['bottom', 'left', 'right', 'top']);
    Object.entries(padding).forEach(([side, value]) => {
      assert.ok(Number.isFinite(value) && value >= 0, `${side} = ${value}`);
    });
  });
});

test('only Parliament defaults to 2D', () => {
  assert.equal(getLevelOrientation(MAP_LEVEL.PARLIAMENT).pitch, 0);
  assert.ok(isFlatLevel(MAP_LEVEL.PARLIAMENT));

  // Every other level is a working view of physical hardware and keeps a tilt.
  [MAP_LEVEL.CITY, MAP_LEVEL.AREA, MAP_LEVEL.GROUP].forEach((level) => {
    assert.ok(getLevelOrientation(level).pitch > 0, `${level} should stay 3D`);
    assert.ok(!isFlatLevel(level), `${level} should not be flat`);
  });

  // An unknown level falls back to the city view rather than to flat, so a new
  // level cannot silently inherit the one 2D exception.
  assert.ok(!isFlatLevel('something-new'));
  assert.deepEqual(getLevelOrientation('something-new'), getLevelOrientation(MAP_LEVEL.CITY));
});

test('bearing goes flat with the pitch at Parliament', () => {
  // A rotated top-down polygon is harder to read against the panel edges than
  // a square one, and there is no 3D geometry left for a bearing to reveal.
  assert.equal(getLevelOrientation(MAP_LEVEL.PARLIAMENT).bearing, 0);
  [MAP_LEVEL.CITY, MAP_LEVEL.AREA, MAP_LEVEL.GROUP].forEach((level) => {
    assert.notEqual(getLevelOrientation(level).bearing, 0);
  });
});

test('no camera call frames against a hard-coded panel inset', () => {
  // The old failure mode was a literal { left: 360, right: 360 } baked into
  // each call, which assumed both panels were open and silently mis-centred
  // every other layout.
  const mapView = read('src/components/MapView.jsx');
  const code = mapView.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/left:\s*360/.test(code), 'hard-coded left panel inset remains');
  assert.ok(!/right:\s*360/.test(code), 'hard-coded right panel inset remains');
  // And the pitch the 2D rule replaced must not be re-hardcoded at a fit.
  assert.ok(!/padding:\s*PARLIAMENT_CAMERA_PADDING/.test(code));
});
