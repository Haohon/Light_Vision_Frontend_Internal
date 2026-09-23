import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { LANTERN_ON_COLORS, LANTERN_OFF_COLORS } from '../src/features/map/lanternPaint.js';

/*
 * A lit lantern reads as emitting rather than as a warm dark patch. The effect
 * is applied to the disc a lantern ALREADY draws, because the glow layer stack
 * this replaced was removed for fill-rate reasons: extra wide blurred layers
 * multiply by the lanterns on screen, and a parliament is 6-7k of them.
 *
 * These are source assertions in the style of operational-map-status.test.js,
 * since the layers live in JSX that cannot be imported here.
 */

const layers = readFileSync('src/features/map/components/LanternLayers.jsx', 'utf8');

const numeric = (name) => {
  const match = layers.match(new RegExp(`const ${name} = ([0-9.]+);`));
  assert.ok(match, `${name} should be declared`);
  return Number(match[1]);
};

const listOf = (name) => {
  const start = layers.indexOf(`const ${name} = [`);
  assert.ok(start > -1, `${name} should be declared`);
  const body = layers.slice(start, layers.indexOf('];', start));
  return body.match(/[-0-9.]+/g).map(Number);
};

test('ON is scaled up on every axis that makes a disc read as light', () => {
  assert.ok(numeric('ON_GLOW_RADIUS_FACTOR') > 1, 'glow must be wider than the base disc');
  assert.ok(numeric('ON_GLOW_OPACITY_FACTOR') > 1, 'glow must be stronger than the base disc');
  assert.ok(numeric('ON_GLOW_BLUR_FACTOR') > 1, 'glow must bleed further than the base disc');
});

test('the glow stays slight enough that lanterns remain individual', () => {
  // Past ~1.2x the discs on a dense street merge into the blanket the base
  // numbers were tuned to avoid.
  assert.ok(numeric('ON_GLOW_RADIUS_FACTOR') <= 1.2, 'radius factor is too large');
  // Enough blur to soften the edge, not enough to lose the centre.
  assert.ok(numeric('ON_GLOW_BLUR_FACTOR') <= 1.3, 'blur factor is too large');
});

test('scaled ON opacity never exceeds a valid circle-opacity', () => {
  const factor = numeric('ON_GLOW_OPACITY_FACTOR');
  // Interpolate stops alternate zoom/value; the values are the odd indices.
  const valuesOf = (stops) => stops.filter((_, index) => index % 2 === 1);

  for (const name of ['SHADOW_OPACITY', 'POOL_OPACITY']) {
    for (const value of valuesOf(listOf(name))) {
      const scaled = value * factor;
      assert.ok(scaled <= 1, `${name} stop ${value} scales to ${scaled}, above 1`);
    }
  }
});

test('OFF and FAULT keep the shadow they had', () => {
  // The glow is an ON-only exception; nothing else changes.
  assert.equal(numeric('OFF_SHADOW_RADIUS_FACTOR'), 0.88);
  assert.equal(numeric('OFF_SHADOW_OPACITY_FACTOR'), 0.8);
  assert.match(
    layers,
    /statusShadowScale = \(base, \{ on = 1, off = 1 \} = \{\} \) =>|statusShadowScale = \(base, \{ on = 1, off = 1 \} = \{\}\) =>/,
    'the scale helper should default both statuses to unscaled',
  );
});

test('the glow adds no extra lantern layer', () => {
  // The invariant the removed bloom stack violated: one disc per lantern,
  // plus the close-zoom pool that predates this change.
  const circleLayerIds = [...layers.matchAll(/id="(lantern-[a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    circleLayerIds.filter((id) => id.includes('shadow')).sort(),
    ['lantern-shadow', 'lantern-shadow-close', 'lantern-shadow-pool'],
    'no bloom/glow layer may be added on top of the shadow layers',
  );
  assert.ok(!/lantern-glow|lantern-bloom/.test(layers), 'no dedicated glow layer');
});

test('all three shadow layers route through the status-aware helpers', () => {
  assert.ok(!layers.includes('offShadowScale'), 'the OFF-only helper is fully replaced');
  assert.equal((layers.match(/shadowOpacity\(/g) || []).length, 3, 'three shadow layers');
  assert.equal((layers.match(/shadowBlur\(/g) || []).length, 3, 'three shadow layers');
});

test('the ON shadow is lifted toward the core but stays below it', () => {
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const shadow = luminance(LANTERN_ON_COLORS.shadow);
  const core = luminance(LANTERN_ON_COLORS.ui);

  assert.ok(shadow < core, 'the core must stay the brightest part of a lit lantern');
  assert.ok(shadow > luminance('#9a7412'), 'the ON shadow should be brighter than it was');
  // OFF stays the quietest of the three.
  assert.ok(luminance(LANTERN_OFF_COLORS.shadow) < shadow, 'OFF must stay quieter than ON');
});
