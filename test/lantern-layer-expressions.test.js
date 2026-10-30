import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
 * Mapbox permits ["zoom"] only as the direct input of a TOP-LEVEL "step" or
 * "interpolate". Break that and the property fails validation, which drops the
 * whole layer -- silently. No error on the map, nothing drawn, and the numbers
 * underneath look fine while you tune them.
 *
 * That is precisely what
 *     ["*", ["interpolate", ..., ["zoom"], ...], ["match", ...]]
 * did to lantern-shadow, lantern-shadow-close and lantern-shadow-pool: the
 * multiply became the top-level expression, so the interpolate was one level
 * down. The fix folds the per-status scaling into each stop instead.
 */

const source = readFileSync('src/features/map/components/LanternLayers.jsx', 'utf8');

/** Pull a `const NAME = [...]` array literal out of the source as real data. */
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
  const literal = source
    .slice(open, end + 1)
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'/g, '"')
    .replace(/,(\s*[\]}])/g, '$1');
  return JSON.parse(literal);
};

const numericConstant = (name) => {
  const match = source.match(new RegExp(`const ${name} = ([0-9.]+);`));
  assert.ok(match, `${name} should be declared`);
  return Number(match[1]);
};

// Mirrors statusShadowScale in LanternLayers.jsx.
const scaleStatusValue = (value, on, off) => [
  'match',
  ['get', 'status'],
  'ON',
  value * on,
  'OFF',
  value * off,
  value,
];
const statusShadowScale = (base, { on = 1, off = 1 } = {}) => {
  if (on === 1 && off === 1) return base;
  if (typeof base === 'number') return scaleStatusValue(base, on, off);
  if (Array.isArray(base) && base[0] === 'interpolate') {
    const scaled = base.slice(0, 3);
    for (let index = 3; index < base.length; index += 2) {
      scaled.push(base[index], scaleStatusValue(base[index + 1], on, off));
    }
    return scaled;
  }
  return base;
};

/**
 * Every path at which ["zoom"] appears illegally.
 * Legal: index 2 of the outermost step/interpolate. Everywhere else is not.
 */
const illegalZoomPaths = (expression) => {
  const bad = [];
  const walk = (node, path, isTopLevel) => {
    if (!Array.isArray(node)) return;
    if (node[0] === 'zoom') {
      if (!isTopLevel) bad.push(path.join('.') || '<root>');
      return;
    }
    const zoomInput = (node[0] === 'interpolate' || node[0] === 'step') && isTopLevel;
    node.forEach((child, index) => {
      // Only the direct input slot of a top-level curve may carry ["zoom"].
      walk(child, [...path, index], zoomInput && index === 2);
    });
  };
  walk(expression, [], true);
  return bad;
};

test('the validator itself rejects the shape that broke the layers', () => {
  const curve = ['interpolate', ['linear'], ['zoom'], 10, 1, 14, 2];
  assert.deepEqual(illegalZoomPaths(curve), [], 'a bare zoom curve is legal');

  const multiplied = ['*', curve, ['match', ['get', 'status'], 'ON', 1.1, 1]];
  assert.notDeepEqual(illegalZoomPaths(multiplied), [], 'zoom under "*" must be flagged');
});

test('every scaled shadow paint expression keeps zoom at the top level', () => {
  const onRadius = numericConstant('ON_GLOW_RADIUS_FACTOR');
  const onOpacity = numericConstant('ON_GLOW_OPACITY_FACTOR');
  const onBlur = numericConstant('ON_GLOW_BLUR_FACTOR');
  const offRadius = numericConstant('OFF_SHADOW_RADIUS_FACTOR');
  const offOpacity = numericConstant('OFF_SHADOW_OPACITY_FACTOR');

  const cases = [
    [
      'SHADOW_RADIUS',
      statusShadowScale(readArrayConstant('SHADOW_RADIUS'), { on: onRadius, off: offRadius }),
    ],
    [
      'SHADOW_OPACITY',
      statusShadowScale(readArrayConstant('SHADOW_OPACITY'), { on: onOpacity, off: offOpacity }),
    ],
    ['SHADOW_BLUR', statusShadowScale(readArrayConstant('SHADOW_BLUR'), { on: onBlur })],
    ['POOL_RADIUS', statusShadowScale(readArrayConstant('POOL_RADIUS'), { on: onRadius })],
    [
      'POOL_OPACITY',
      statusShadowScale(readArrayConstant('POOL_OPACITY'), { on: onOpacity, off: offOpacity }),
    ],
    ['pool blur scalar', statusShadowScale(0.55, { on: onBlur })],
  ];

  for (const [name, expression] of cases) {
    assert.deepEqual(illegalZoomPaths(expression), [], `${name} places zoom illegally`);
  }
});

test('scaling is folded into stops, never wrapped around the curve', () => {
  const scaled = statusShadowScale(readArrayConstant('SHADOW_RADIUS'), { on: 1.1, off: 0.88 });
  assert.equal(scaled[0], 'interpolate', 'the curve must stay the outermost expression');
  assert.deepEqual(scaled[2], ['zoom']);

  // Odd indices from 4 upward are the stop values; each is a status match.
  for (let index = 4; index < scaled.length; index += 2) {
    assert.equal(scaled[index][0], 'match', `stop at ${index} should be a match`);
    assert.deepEqual(scaled[index][1], ['get', 'status']);
  }
});

test('the zoom curve is preserved exactly, only the values scale', () => {
  const base = readArrayConstant('SHADOW_RADIUS');
  const scaled = statusShadowScale(base, { on: 1.1, off: 0.88 });

  for (let index = 3; index < base.length; index += 2) {
    assert.equal(scaled[index], base[index], 'stop positions must not move');
    const match = scaled[index + 1];
    const fallback = match[match.length - 1];
    assert.equal(fallback, base[index + 1], 'FAULT keeps the unscaled value');
    assert.ok(Math.abs(match[3] - base[index + 1] * 1.1) < 1e-9, 'ON scales up');
    assert.ok(Math.abs(match[5] - base[index + 1] * 0.88) < 1e-9, 'OFF scales down');
  }
});

test('the multiply-wrapped form is gone from the source', () => {
  assert.ok(
    !/'\*',\s*base/.test(source),
    'statusShadowScale must not wrap the curve in a multiply',
  );
  assert.ok(!source.includes('offShadowScale'), 'the old helper is fully replaced');
});
