import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  evaluateZoomCurve,
  sharedAwareRadius,
  sharedMarkRadiusAt,
  SHARED_MARK_RAMP_END_ZOOM,
  SHARED_MARK_RAMP_START_ZOOM,
} from '../src/features/map/lanternMarkRadius.js';
import { LIVE_3D_LANTERN_MIN_ZOOM } from '../src/features/map/mapConstants.js';

/*
| Two lanterns on one pole are drawn at a ground-locked size so their marks
| stay separable. The size is ~8x smaller than the disc a lone lantern gets,
| and it used to be applied the instant `shared_pole` appeared in the data --
| the same instant the 3D model appears, because both came from the structures
| that are only built at close zoom. What the operator saw was an evenly
| spread glow collapsing into a small dot between one zoom level and the next.
|
| The size change is now ramped across the zoom levels just below the one the
| marks separate at. These tests walk the built expression the way Mapbox
| would: a step in it is invisible in the constants and obvious on screen.
*/

const source = readFileSync('src/features/map/components/LanternLayers.jsx', 'utf8');

const readArrayConstant = (name) => {
  const start = source.indexOf(`const ${name} = [`);
  assert.ok(start > -1, `${name} should be declared`);
  const open = source.indexOf('[', start);
  let depth = 0;
  let end = open;
  for (; end < source.length; end += 1) {
    if (source[end] === '[') depth += 1;
    else if (source[end] === ']') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return Function(`return ${source.slice(open, end + 1)}`)();
};

/** The anchor each layer passes, read from the call site rather than guessed. */
const readAnchor = (curveName) => {
  const match = source.match(new RegExp(`sharedAwareRadius\\(\\s*${curveName}\\s*,\\s*([\\d.]+)`));
  assert.ok(match, `${curveName} should be passed to sharedAwareRadius`);
  return Number(match[1]);
};

/** Resolve one stop value for a feature, then interpolate as Mapbox does. */
const radiusAt = (expression, zoom, { sharedPole = false, status = 'OFF' } = {}) => {
  const resolve = (value) => {
    if (typeof value === 'number') return value;
    if (value[0] === 'case') return resolve(sharedPole ? value[2] : value[3]);
    if (value[0] === 'match') {
      // ['match', input, label, value, label, value, …, fallback]
      for (let index = 2; index < value.length - 1; index += 2) {
        if (value[index] === status) return resolve(value[index + 1]);
      }
      return resolve(value[value.length - 1]);
    }
    throw new Error(`unexpected stop value: ${JSON.stringify(value)}`);
  };
  const curve = [expression[0], expression[1], expression[2]];
  for (let index = 3; index < expression.length; index += 2) {
    curve.push(expression[index], resolve(expression[index + 1]));
  }
  return evaluateZoomCurve(curve, zoom);
};

const LAYERS = [
  { name: 'SHADOW_RADIUS', curve: readArrayConstant('SHADOW_RADIUS') },
  { name: 'POOL_RADIUS', curve: readArrayConstant('POOL_RADIUS') },
  { name: 'CORE_RADIUS', curve: readArrayConstant('CORE_RADIUS') },
].map((layer) => ({
  ...layer,
  anchor: readAnchor(layer.name),
  expression: sharedAwareRadius(layer.curve, readAnchor(layer.name), null),
}));

test('the ramp starts where the marks move apart, not before', () => {
  /*
   * MapView separates the ground marks at LIVE_3D_LANTERN_MIN_ZOOM - 0.35
   * (its own hysteresis), and the ramp begins exactly there. Anything earlier
   * shrinks a shared pole while it is still one coincident blob, which is how
   * a handful of lanterns came to be pinpricks among full discs on the street
   * views -- "some shadows is super small, like just a dot, but others is
   * evenly equal". Below this zoom every lantern is drawn the same size.
   */
  assert.equal(SHARED_MARK_RAMP_START_ZOOM, LIVE_3D_LANTERN_MIN_ZOOM - 0.35);
  assert.ok(SHARED_MARK_RAMP_END_ZOOM > SHARED_MARK_RAMP_START_ZOOM);
  // 19.6 is where the arm gap was measured at 14.8px. The ramp has to be done
  // by then: that is the zoom the marks have to be separate at.
  assert.equal(SHARED_MARK_RAMP_END_ZOOM, 19.6);
});

LAYERS.forEach(({ name, curve, anchor, expression }) => {
  test(`${name}: every lantern is the same size until the marks move apart`, () => {
    // 17 to 18.15 is the band the report came from: street views, where one
    // pole being a dot among discs reads as missing coverage.
    for (const zoom of [8, 12, 16, 17, 17.5, 18, SHARED_MARK_RAMP_START_ZOOM]) {
      const shared = radiusAt(expression, zoom, { sharedPole: true });
      const lone = radiusAt(expression, zoom, { sharedPole: false });
      assert.ok(
        Math.abs(shared - lone) < 1e-9,
        `${name} at z${zoom}: shared ${shared} should equal lone ${lone}`,
      );
      assert.ok(Math.abs(lone - evaluateZoomCurve(curve, zoom)) < 1e-9);
    }
  });

  test(`${name}: the ground-locked size is reached before the arms must separate`, () => {
    for (const zoom of [SHARED_MARK_RAMP_END_ZOOM, 20, 21, 22]) {
      assert.ok(
        Math.abs(
          radiusAt(expression, zoom, { sharedPole: true }) - sharedMarkRadiusAt(anchor, zoom),
        ) < 1e-9,
        `${name} at z${zoom} should be exactly ground-locked`,
      );
    }
  });

  test(`${name}: no step anywhere a shared mark is drawn`, () => {
    // 0.05 of a zoom level is finer than any gesture can move between frames,
    // so a jump this misses is a jump nobody can see.
    let previous = radiusAt(expression, 8, { sharedPole: true });
    let worst = { ratio: 1, zoom: null };
    for (let zoom = 8.05; zoom <= 22.0001; zoom += 0.05) {
      const current = radiusAt(expression, zoom, { sharedPole: true });
      const ratio = Math.max(current, previous) / Math.max(1e-6, Math.min(current, previous));
      if (ratio > worst.ratio) worst = { ratio, zoom: Number(zoom.toFixed(2)) };
      previous = current;
    }
    // The collapse this replaces was ~8x in a single frame. Anything under a
    // few percent per 0.05 zoom is a curve, not a cut.
    assert.ok(worst.ratio < 1.15, `${name}: ${worst.ratio.toFixed(2)}x step at z${worst.zoom}`);
  });

  test(`${name}: the step the ramp removes really was large`, () => {
    // Guards the premise: if these two ever converge on their own, the ramp is
    // no longer buying anything and this file should be revisited.
    const lone = radiusAt(expression, SHARED_MARK_RAMP_END_ZOOM, { sharedPole: false });
    const grounded = sharedMarkRadiusAt(anchor, SHARED_MARK_RAMP_END_ZOOM);
    assert.ok(lone / grounded > 3, `${name}: only ${(lone / grounded).toFixed(1)}x apart`);
  });
});

test('the ON glow fades out with the ramp instead of switching off', () => {
  const curve = readArrayConstant('SHADOW_RADIUS');
  const anchor = readAnchor('SHADOW_RADIUS');
  const expression = sharedAwareRadius(curve, anchor, { on: 1.1, off: 0.88 });

  // Below the ramp a shared lit mark is a normal mark, glow factor included.
  const litLow = radiusAt(expression, SHARED_MARK_RAMP_START_ZOOM, {
    sharedPole: true,
    status: 'ON',
  });
  const offLow = radiusAt(expression, SHARED_MARK_RAMP_START_ZOOM, {
    sharedPole: true,
    status: 'OFF',
  });
  assert.ok(litLow > offLow, 'a lit shared mark should still read as lit below the ramp');
  assert.equal(
    litLow,
    radiusAt(expression, SHARED_MARK_RAMP_START_ZOOM, { sharedPole: false, status: 'ON' }),
  );

  // Past it the radius is status-neutral -- the glow's extra reach is exactly
  // what makes neighbouring marks on one pole merge.
  const litHigh = radiusAt(expression, 20, { sharedPole: true, status: 'ON' });
  const offHigh = radiusAt(expression, 20, { sharedPole: true, status: 'OFF' });
  assert.equal(litHigh, offHigh);
  assert.equal(litHigh, sharedMarkRadiusAt(anchor, 20));

  // And a lone mark is untouched by any of it.
  assert.ok(
    radiusAt(expression, 20, { sharedPole: false, status: 'ON' }) >
      radiusAt(expression, 20, { sharedPole: false, status: 'OFF' }),
  );
});

test('one zoom expression, and it stays outermost', () => {
  // Mapbox drops a layer SILENTLY when ['zoom'] is nested, so every stop value
  // must be a number or a data-driven expression -- never another interpolate.
  LAYERS.forEach(({ name, expression }) => {
    assert.equal(expression[0], 'interpolate');
    assert.deepEqual(expression[2], ['zoom']);
    for (let index = 4; index < expression.length; index += 2) {
      const json = JSON.stringify(expression[index]);
      assert.ok(!json.includes('"zoom"'), `${name} stop ${index} nests a zoom expression`);
      assert.ok(!json.includes('interpolate'), `${name} stop ${index} nests an interpolate`);
    }
  });
});
