import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { expression } from 'mapbox-gl/dist/style-spec/index.es.js';

import {
  LANTERN_3D_GLASS_COLOR,
  LANTERN_3D_HEAD_COLOR,
  LANTERN_3D_POLE_COLOR,
} from '../src/features/map/lanternPaint.js';
import { readMapViewSource } from './helpers/mapViewSource.js';

/*
 * The 3D lamp-head and lamp-glass colours pick a muted variant for stale
 * lanterns by reading ["get", "stale"]. That property is set per feature by
 * buildLanternPointsGeoJson -- but the 3D layers are fed by a *different*
 * builder (buildLanternStructureParts, driven from MapView), which did not set
 * it. ["get"] returns null for an absent property and a bare ["case"] condition
 * rejects null as "expected type boolean", so every feature threw inside
 * Mapbox's tile worker the moment the source was added (i.e. on first click of
 * a lantern), taking the whole layer's paint pass with it.
 *
 * Guarded from both ends: the expressions must survive a feature with no
 * `stale`, and the builder must actually set it.
 */

const COLOR_SPEC = {
  type: 'color',
  'property-type': 'data-driven',
  expression: { interpolated: true, parameters: ['zoom', 'feature'] },
};

const compile = (expr) => {
  const compiled = expression.createExpression(expr, COLOR_SPEC);
  assert.equal(
    compiled.result,
    'success',
    `expression should compile: ${JSON.stringify(compiled.value)}`,
  );
  return compiled.value;
};

/** Evaluate the way the tile worker does -- surfacing errors instead of
 *  swallowing them into the property default. */
const paint = (expr, properties) => {
  const color = compile(expr).evaluateWithoutErrorHandling({ zoom: 18 }, { properties });
  return [color.r, color.g, color.b].map((channel) => Math.round(channel * 255)).join(',');
};

const STATUSES = ['FAULT', 'ON', 'OFF'];
const STALE_AWARE = {
  LANTERN_3D_HEAD_COLOR,
  LANTERN_3D_GLASS_COLOR,
};

test('stale-aware 3D colours never throw on a feature that omits `stale`', () => {
  for (const [name, expr] of Object.entries(STALE_AWARE)) {
    for (const status of STATUSES) {
      assert.doesNotThrow(
        () => paint(expr, { status }),
        `${name} threw for status=${status} with no \`stale\` property`,
      );
    }
  }
});

test('an omitted `stale` reads as fresh, not as stale', () => {
  // Falling back the other way would mute the entire map, since most of the
  // fleet is stale-by-default only when it genuinely is.
  for (const [name, expr] of Object.entries(STALE_AWARE)) {
    for (const status of STATUSES) {
      assert.equal(
        paint(expr, { status }),
        paint(expr, { status, stale: false }),
        `${name} should treat a missing \`stale\` exactly like stale:false (status=${status})`,
      );
    }
  }
});

test('stale still selects a different colour from fresh', () => {
  // If this ever collapses, the muted variant has been lost and the fallback
  // above would be hiding it rather than fixing anything.
  for (const [name, expr] of Object.entries(STALE_AWARE)) {
    for (const status of STATUSES) {
      assert.notEqual(
        paint(expr, { status, stale: true }),
        paint(expr, { status, stale: false }),
        `${name} should render stale differently from fresh (status=${status})`,
      );
    }
  }
});

test('the pole is structure, not status, so it ignores staleness', () => {
  assert.doesNotThrow(() => paint(LANTERN_3D_POLE_COLOR, { status: 'FAULT' }));
  assert.equal(
    paint(LANTERN_3D_POLE_COLOR, { status: 'OFF', stale: true }),
    paint(LANTERN_3D_POLE_COLOR, { status: 'OFF', stale: false }),
  );
});

test('no stale-aware paint reads `stale` without a fallback', () => {
  // The raw source, not the exported value: ['case', ['get','stale'], ...] is
  // what throws, and it is easy to reintroduce by hand.
  const source = readFileSync('src/features/map/lanternPaint.js', 'utf8');
  const unguarded = /\[\s*'case'\s*,\s*\[\s*'get'\s*,\s*'stale'\s*\]/;
  assert.ok(
    !unguarded.test(source),
    "['case', ['get','stale'], ...] throws on features without the property; use ['boolean', ['get','stale'], false]",
  );
});

test('the 3D structure-parts builder sets `stale` on pole and arm properties', () => {
  const source = readMapViewSource();
  const builder = source.slice(
    source.indexOf('const builtLantern3dPartsGeoJson'),
    source.indexOf('const retainedLantern3dPartsGeoJsonRef'),
  );
  assert.ok(builder.length > 0, 'builtLantern3dPartsGeoJson should be present');
  assert.match(builder, /stale:\s*primaryStale/, 'pole properties must carry `stale`');
  assert.match(
    builder,
    /stale:\s*device\?\.__mapStale === true/,
    'arm properties must carry `stale` -- lamp-head and lamp-glass are built from them',
  );
  // Staleness changes the rendered colour, so a memo keyed only on state would
  // pin a lantern to its fresh colours for as long as it stays silent.
  assert.match(
    builder,
    /cached\.primaryStale === primaryStale/,
    '`stale` must be part of the cache key',
  );
  assert.match(
    builder,
    /__mapStale === true \? 1 : 0/,
    'arm cache key must include per-device staleness',
  );
});
